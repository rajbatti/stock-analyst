"""SmartAPI WebSocket v2 -> Apache Kafka tick producer."""

from datetime import datetime, timezone
import json
import logging
import threading
import time
from typing import Callable, Iterable, List, Optional, Set

from confluent_kafka import Producer

from config import Settings
from smartapi_auth import SmartAPIAuthenticator, SmartAPISession

logger = logging.getLogger("data_loader.ws_producer")

EXCHANGE_LABELS = {
    1: "nse",
    2: "nfo",
    3: "bse",
    4: "bfo",
    5: "mcx",
    7: "ncdex",
}


def _paise_to_rupees(value: object) -> Optional[float]:
    if value is None:
        return None
    try:
        return round(float(value) / 100.0, 2)
    except (TypeError, ValueError):
        return None


def normalize_tick(raw: dict) -> Optional[dict]:
    """Normalize a SmartAPI WebSocket v2 tick payload into a JSON-serializable dict."""
    if not isinstance(raw, dict):
        return None
    token = raw.get("token")
    if not token:
        return None

    exchange_type = int(raw.get("exchange_type", 1))
    payload = {
        "token": str(token),
        "exchange_type": exchange_type,
        "exchange": EXCHANGE_LABELS.get(exchange_type, f"exch_{exchange_type}"),
        "subscription_mode": raw.get("subscription_mode"),
        "ltp": _paise_to_rupees(raw.get("last_traded_price")),
        "last_traded_qty": raw.get("last_traded_quantity"),
        "volume": raw.get("volume_trade_for_the_day"),
        "open": _paise_to_rupees(raw.get("open_price_of_the_day")),
        "high": _paise_to_rupees(raw.get("high_price_of_the_day")),
        "low": _paise_to_rupees(raw.get("low_price_of_the_day")),
        "close": _paise_to_rupees(raw.get("closed_price")),
        "avg_traded_price": _paise_to_rupees(raw.get("average_traded_price")),
        "exchange_timestamp": raw.get("exchange_timestamp"),
        "ingested_at": datetime.now(timezone.utc).isoformat(),
    }
    return {k: v for k, v in payload.items() if v is not None}


class SmartAPIKafkaProducer:
    """Streams live ticks from Angel One SmartWebSocketV2 into an Apache Kafka topic."""

    def __init__(
        self,
        settings: Settings,
        authenticator: Optional[SmartAPIAuthenticator] = None,
        kafka_producer_factory: Optional[Callable[[dict], object]] = None,
    ) -> None:
        self._settings = settings
        self._authenticator = authenticator or SmartAPIAuthenticator(settings)
        self._kafka_producer_factory = kafka_producer_factory or (lambda cfg: Producer(cfg))

        self._lock = threading.RLock()
        self._stop_event = threading.Event()
        self._thread: Optional[threading.Thread] = None
        self._ws = None
        self._producer = None

        self._tokens: Set[str] = set()
        self._exchange_type: int = 1
        self._mode: int = 2
        self._correlation_id: str = "dataloader"

        self.state: str = "stopped"
        self.ticks_produced: int = 0
        self.last_tick_at: Optional[str] = None
        self.last_error: Optional[str] = None

    @property
    def subscribed_tokens(self) -> List[str]:
        with self._lock:
            return sorted(self._tokens)

    def _create_kafka_producer(self):
        cfg = self._settings.build_kafka_common_config()
        cfg.update(
            {
                "acks": "1",
                "linger.ms": 5,
                "compression.type": "lz4",
                "retries": 5,
            }
        )
        return self._kafka_producer_factory(cfg)

    def _on_delivery(self, err, msg) -> None:
        if err is not None:
            self.last_error = f"Kafka delivery error: {err}"
            logger.error("Kafka delivery failed: %s", err)

    def handle_tick(self, raw_message: dict) -> bool:
        """Normalize and publish a single raw SmartAPI tick to Kafka."""
        normalized = normalize_tick(raw_message)
        if not normalized or self._producer is None:
            return False

        key = normalized["token"].encode("utf-8")
        value = json.dumps(normalized).encode("utf-8")
        self._producer.produce(
            topic=self._settings.kafka_topic,
            key=key,
            value=value,
            on_delivery=self._on_delivery,
        )
        self._producer.poll(0)

        with self._lock:
            self.ticks_produced += 1
            self.last_tick_at = normalized["ingested_at"]
        return True

    def start(self, tokens: Iterable[str], exchange_type: int = 1, mode: int = 2) -> None:
        """Start streaming the provided token list in a background worker thread."""
        clean_tokens = {str(t).strip() for t in tokens if str(t).strip()}
        if not clean_tokens:
            raise ValueError("At least one token is required to start SmartAPI streaming")

        with self._lock:
            if self._thread and self._thread.is_alive():
                self.subscribe(clean_tokens, exchange_type=exchange_type, mode=mode)
                return

            self._tokens = clean_tokens
            self._exchange_type = exchange_type
            self._mode = mode
            self._stop_event.clear()
            self.last_error = None
            self.state = "starting"

            if self._producer is None:
                self._producer = self._create_kafka_producer()

            self._thread = threading.Thread(
                target=self._run_loop,
                name="smartapi-ws-producer",
                daemon=True,
            )
            self._thread.start()

    def subscribe(
        self,
        tokens: Iterable[str],
        exchange_type: Optional[int] = None,
        mode: Optional[int] = None,
    ) -> List[str]:
        """Add tokens dynamically to the active SmartAPI WebSocket subscription."""
        clean_tokens = {str(t).strip() for t in tokens if str(t).strip()}
        if not clean_tokens:
            return self.subscribed_tokens

        with self._lock:
            exch = exchange_type if exchange_type is not None else self._exchange_type
            sub_mode = mode if mode is not None else self._mode
            new_tokens = sorted(clean_tokens - self._tokens)
            self._tokens.update(clean_tokens)
            ws = self._ws

        if ws is not None and new_tokens and self.state == "running":
            ws.subscribe(
                self._correlation_id,
                sub_mode,
                [{"exchangeType": exch, "tokens": new_tokens}],
            )
            logger.info("Subscribed %d additional tokens", len(new_tokens))

        return self.subscribed_tokens

    def unsubscribe(
        self,
        tokens: Iterable[str],
        exchange_type: Optional[int] = None,
        mode: Optional[int] = None,
    ) -> List[str]:
        """Remove tokens dynamically from the active SmartAPI WebSocket subscription."""
        clean_tokens = {str(t).strip() for t in tokens if str(t).strip()}
        if not clean_tokens:
            return self.subscribed_tokens

        with self._lock:
            exch = exchange_type if exchange_type is not None else self._exchange_type
            sub_mode = mode if mode is not None else self._mode
            existing = sorted(clean_tokens & self._tokens)
            self._tokens.difference_update(clean_tokens)
            ws = self._ws

        if ws is not None and existing and self.state == "running":
            ws.unsubscribe(
                self._correlation_id,
                sub_mode,
                [{"exchangeType": exch, "tokens": existing}],
            )
            logger.info("Unsubscribed %d tokens", len(existing))

        return self.subscribed_tokens

    def _run_loop(self) -> None:
        backoff = 2
        while not self._stop_event.is_set():
            try:
                session = self._authenticator.login()
                self._connect_and_stream(session)
                backoff = 2
            except Exception as exc:
                self.last_error = str(exc)
                logger.exception("SmartAPI WebSocket loop error: %s", exc)
                if self._stop_event.is_set():
                    break
                self.state = "reconnecting"
                self._stop_event.wait(backoff)
                backoff = min(backoff * 2, 30)

        self.state = "stopped"

    def _connect_and_stream(self, session: SmartAPISession) -> None:
        from SmartApi.smartWebSocketV2 import SmartWebSocketV2

        sws = SmartWebSocketV2(
            session.jwt_token,
            session.api_key,
            session.client_code,
            session.feed_token,
            max_retry_attempt=0,
        )

        def on_open(wsapp):
            with self._lock:
                tokens = sorted(self._tokens)
                exch = self._exchange_type
                mode = self._mode
            self.state = "running"
            if tokens:
                sws.subscribe(
                    self._correlation_id,
                    mode,
                    [{"exchangeType": exch, "tokens": tokens}],
                )
                logger.info("SmartWebSocketV2 opened and subscribed to %d tokens", len(tokens))

        def on_data(wsapp, message):
            try:
                self.handle_tick(message)
            except Exception as exc:
                self.last_error = f"Tick handling error: {exc}"
                logger.exception("Failed handling incoming tick: %s", exc)

        def on_error(wsapp, error):
            self.last_error = str(error)
            logger.error("SmartWebSocketV2 error: %s", error)

        def on_close(wsapp, *args):
            logger.info("SmartWebSocketV2 connection closed")

        sws.on_open = on_open
        sws.on_data = on_data
        sws.on_error = on_error
        sws.on_close = on_close

        with self._lock:
            self._ws = sws

        try:
            sws.connect()
        finally:
            with self._lock:
                self._ws = None

    def stop(self, timeout: float = 5.0) -> None:
        """Close the SmartAPI WebSocket and flush pending Kafka messages."""
        self._stop_event.set()
        with self._lock:
            ws = self._ws
            tokens = sorted(self._tokens)
            exch = self._exchange_type
            mode = self._mode

        if ws is not None:
            try:
                if tokens:
                    ws.unsubscribe(
                        self._correlation_id,
                        mode,
                        [{"exchangeType": exch, "tokens": tokens}],
                    )
            except Exception:
                pass
            try:
                ws.close_connection()
            except Exception:
                pass

        if self._thread and self._thread.is_alive():
            self._thread.join(timeout=timeout)
        self._thread = None

        if self._producer is not None:
            try:
                self._producer.flush(timeout)
            except Exception as exc:
                logger.warning("Kafka producer flush error: %s", exc)

        self.state = "stopped"
