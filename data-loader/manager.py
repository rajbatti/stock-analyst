"""Thread-safe lifecycle coordinator for the WebSocket->Kafka->Redis pipeline."""

import logging
import threading
from typing import Iterable, List, Optional

from config import Settings
from postgres_store import check_postgres_connection, fetch_shortlisted_tokens
from redis_consumer import KafkaToRedisConsumer
from ws_producer import SmartAPIKafkaProducer

logger = logging.getLogger("data_loader.manager")


class StreamManager:
    """Coordinates producer and consumer lifecycle transitions from backend triggers."""

    def __init__(
        self,
        settings: Settings,
        producer: Optional[SmartAPIKafkaProducer] = None,
        consumer: Optional[KafkaToRedisConsumer] = None,
    ) -> None:
        self._settings = settings
        self._lock = threading.RLock()
        self.producer = producer or SmartAPIKafkaProducer(settings)
        self.consumer = consumer or KafkaToRedisConsumer(settings)

    def start(
        self,
        tokens: Optional[Iterable[str]] = None,
        exchange_type: int = 1,
        mode: int = 2,
    ) -> dict:
        """Validate credentials and start consumer + WebSocket producer."""
        self._settings.validate_smartapi_credentials()
        token_list = [str(t).strip() for t in (tokens or []) if str(t).strip()]
        if not token_list and self._settings.postgres_dsn:
            token_list = fetch_shortlisted_tokens(self._settings.postgres_dsn)
        if not token_list:
            raise ValueError(
                "No tokens provided and none found in Postgres shortlisted_stocks for today"
            )

        with self._lock:
            self._ensure_kafka_topic()
            self.consumer.start()
            self.producer.start(token_list, exchange_type=exchange_type, mode=mode)
            logger.info("Stream pipeline started for %d tokens", len(token_list))
            return self.status()

    def stop(self) -> dict:
        """Stop WebSocket producer first, then stop Kafka->Redis consumer."""
        with self._lock:
            self.producer.stop()
            self.consumer.stop()
            logger.info("Stream pipeline stopped")
            return self.status()

    def subscribe(
        self,
        tokens: Iterable[str],
        exchange_type: Optional[int] = None,
        mode: Optional[int] = None,
    ) -> dict:
        """Add tokens to the active stream."""
        with self._lock:
            self.producer.subscribe(tokens, exchange_type=exchange_type, mode=mode)
            return self.status()

    def unsubscribe(
        self,
        tokens: Iterable[str],
        exchange_type: Optional[int] = None,
        mode: Optional[int] = None,
    ) -> dict:
        """Remove tokens from the active stream."""
        with self._lock:
            self.producer.unsubscribe(tokens, exchange_type=exchange_type, mode=mode)
            return self.status()

    def status(self, check_connections: bool = False) -> dict:
        """Return current pipeline state, counters, and optional connectivity checks."""
        producer_state = self.producer.state
        consumer_state = self.consumer.state

        if producer_state == "running" and consumer_state == "running":
            overall = "running"
        elif producer_state == "stopped" and consumer_state == "stopped":
            overall = "stopped"
        elif producer_state == "reconnecting":
            overall = "reconnecting"
        else:
            overall = "starting"

        result = {
            "state": overall,
            "producer_state": producer_state,
            "consumer_state": consumer_state,
            "subscribed_tokens": self.producer.subscribed_tokens,
            "ticks_produced": self.producer.ticks_produced,
            "ticks_consumed": self.consumer.ticks_consumed,
            "last_tick_at": self.producer.last_tick_at,
            "last_consumed_at": self.consumer.last_consumed_at,
            "last_error": self.producer.last_error or self.consumer.last_error,
            "kafka_topic": self._settings.kafka_topic,
        }

        if check_connections:
            result["redis_connected"] = self.consumer.check_redis_connection()
            result["kafka_connected"] = self._check_kafka_connection()
            result["postgres_connected"] = check_postgres_connection(self._settings.postgres_dsn)

        return result

    def _ensure_kafka_topic(self) -> None:
        """Create the configured Kafka topic if it does not already exist."""
        try:
            from confluent_kafka import KafkaError, KafkaException
            from confluent_kafka.admin import AdminClient, NewTopic

            admin = AdminClient(self._settings.build_kafka_common_config())
            topic = self._settings.kafka_topic
            futures = admin.create_topics([NewTopic(topic, num_partitions=3, replication_factor=1)])
            for _, future in futures.items():
                try:
                    future.result(timeout=5.0)
                    logger.info("Created Kafka topic '%s'", topic)
                except KafkaException as exc:
                    err = exc.args[0] if exc.args else None
                    if err is not None and err.code() == KafkaError.TOPIC_ALREADY_EXISTS:
                        continue
                    logger.warning("Kafka topic creation warning for '%s': %s", topic, exc)
        except Exception as exc:
            logger.warning("Unable to ensure Kafka topic '%s': %s", self._settings.kafka_topic, exc)

    def _check_kafka_connection(self) -> bool:
        try:
            from confluent_kafka.admin import AdminClient

            admin = AdminClient(self._settings.build_kafka_common_config())
            metadata = admin.list_topics(timeout=2.0)
            return bool(metadata.brokers)
        except Exception as exc:
            logger.warning("Kafka metadata check failed: %s", exc)
            return False
