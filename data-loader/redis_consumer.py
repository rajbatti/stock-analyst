"""Apache Kafka -> Redis tick consumer."""

from datetime import datetime, timezone
import json
import logging
import threading
import time
from typing import Callable, Optional

from confluent_kafka import Consumer, KafkaError
import redis

from config import Settings

logger = logging.getLogger("data_loader.redis_consumer")


class KafkaToRedisConsumer:
    """Consumes normalized market ticks from Kafka and updates Redis snapshots & Pub/Sub."""

    def __init__(
        self,
        settings: Settings,
        kafka_consumer_factory: Optional[Callable[[dict], object]] = None,
        redis_client_factory: Optional[Callable[[str], object]] = None,
    ) -> None:
        self._settings = settings
        self._kafka_consumer_factory = kafka_consumer_factory or (lambda cfg: Consumer(cfg))
        self._redis_client_factory = redis_client_factory or (
            lambda url: redis.Redis.from_url(url, decode_responses=True)
        )

        self._lock = threading.RLock()
        self._stop_event = threading.Event()
        self._thread: Optional[threading.Thread] = None
        self._consumer = None
        self._redis = None

        self.state: str = "stopped"
        self.ticks_consumed: int = 0
        self.last_consumed_at: Optional[str] = None
        self.last_error: Optional[str] = None

    def _create_kafka_consumer(self):
        cfg = self._settings.build_kafka_common_config()
        cfg.update(
            {
                "group.id": self._settings.kafka_group_id,
                "auto.offset.reset": "latest",
                "enable.auto.commit": False,
            }
        )
        return self._kafka_consumer_factory(cfg)

    def _ensure_redis(self):
        if self._redis is None:
            self._redis = self._redis_client_factory(self._settings.redis_url)
        return self._redis

    def process_tick_payload(self, raw_json: str) -> dict:
        """Write a single JSON tick payload into Redis hash, active ZSET, and Pub/Sub."""
        tick = json.loads(raw_json)
        token = str(tick["token"])
        exchange = str(tick.get("exchange", "nse"))
        redis_key = f"tick:{exchange}:{token}"
        now_iso = datetime.now(timezone.utc).isoformat()

        hash_mapping = {
            k: str(v)
            for k, v in tick.items()
            if v is not None
        }
        hash_mapping["updated_at"] = now_iso

        score = float(tick.get("exchange_timestamp") or int(time.time() * 1000))

        client = self._ensure_redis()
        pipe = client.pipeline()
        pipe.hset(redis_key, mapping=hash_mapping)
        if self._settings.redis_tick_ttl_seconds > 0:
            pipe.expire(redis_key, self._settings.redis_tick_ttl_seconds)
        pipe.zadd("ticks:active_tokens", {token: score})
        pipe.publish("ticks:live", raw_json)
        pipe.publish(f"ticks:{token}", raw_json)
        pipe.execute()

        with self._lock:
            self.ticks_consumed += 1
            self.last_consumed_at = now_iso

        return tick

    def start(self) -> None:
        """Start the background Kafka consumer thread if not already running."""
        with self._lock:
            if self._thread and self._thread.is_alive():
                return
            self._stop_event.clear()
            self.last_error = None
            self.state = "starting"
            self._ensure_redis()
            if self._consumer is None:
                self._consumer = self._create_kafka_consumer()
                self._consumer.subscribe([self._settings.kafka_topic])
            self._thread = threading.Thread(
                target=self._run_loop,
                name="kafka-redis-consumer",
                daemon=True,
            )
            self._thread.start()

    def _run_loop(self) -> None:
        self.state = "running"
        logger.info(
            "Kafka->Redis consumer listening on topic '%s' (group '%s')",
            self._settings.kafka_topic,
            self._settings.kafka_group_id,
        )
        while not self._stop_event.is_set():
            try:
                msg = self._consumer.poll(timeout=0.5)
                if msg is None:
                    continue
                if msg.error():
                    if msg.error().code() != KafkaError._PARTITION_EOF:
                        self.last_error = str(msg.error())
                        logger.error("Kafka consumer error: %s", msg.error())
                    continue

                raw_value = msg.value()
                if isinstance(raw_value, bytes):
                    raw_value = raw_value.decode("utf-8")

                self.process_tick_payload(raw_value)
                self._consumer.commit(message=msg, asynchronous=True)
            except Exception as exc:
                self.last_error = str(exc)
                logger.exception("Error processing Kafka message for Redis: %s", exc)
                self._stop_event.wait(1.0)

        self.state = "stopped"

    def check_redis_connection(self) -> bool:
        """Ping Redis and return True if reachable."""
        try:
            return bool(self._ensure_redis().ping())
        except Exception as exc:
            self.last_error = f"Redis ping failed: {exc}"
            return False

    def stop(self, timeout: float = 5.0) -> None:
        """Stop the consumer loop and close Kafka/Redis connections."""
        self._stop_event.set()
        if self._thread and self._thread.is_alive():
            self._thread.join(timeout=timeout)
        self._thread = None

        if self._consumer is not None:
            try:
                self._consumer.close()
            except Exception as exc:
                logger.warning("Kafka consumer close error: %s", exc)
            self._consumer = None

        if self._redis is not None:
            try:
                self._redis.close()
            except Exception:
                pass
            self._redis = None

        self.state = "stopped"
