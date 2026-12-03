"""Unit and FastAPI integration tests for data-loader (mocking SmartAPI, Kafka, Redis)."""

import json
from pathlib import Path
import sys
from unittest.mock import MagicMock

from fastapi.testclient import TestClient
import pytest

DATA_LOADER_DIR = Path(__file__).resolve().parents[1]
if str(DATA_LOADER_DIR) not in sys.path:
    sys.path.insert(0, str(DATA_LOADER_DIR))

from app import create_app
from config import Settings, get_settings
from manager import StreamManager
from redis_consumer import KafkaToRedisConsumer
from secrets_loader import extract_settings_dict
from ws_producer import SmartAPIKafkaProducer, normalize_tick


def test_normalize_tick_converts_paise_to_rupees():
    raw = {
        "token": "3045",
        "exchange_type": 1,
        "subscription_mode": 2,
        "last_traded_price": 78540,
        "last_traded_quantity": 10,
        "volume_trade_for_the_day": 120000,
        "open_price_of_the_day": 78000,
        "high_price_of_the_day": 79000,
        "low_price_of_the_day": 77550,
        "closed_price": 78125,
        "exchange_timestamp": 1733170000000,
    }
    tick = normalize_tick(raw)
    assert tick is not None
    assert tick["token"] == "3045"
    assert tick["exchange"] == "nse"
    assert tick["ltp"] == 785.40
    assert tick["open"] == 780.00
    assert tick["high"] == 790.00
    assert tick["low"] == 775.50
    assert tick["close"] == 781.25
    assert tick["volume"] == 120000
    assert "ingested_at" in tick


def test_producer_publishes_tick_to_kafka():
    settings = Settings(
        _env_file=None,
        api_key="k",
        client_code="c",
        password="p",
        totp_secret="JBSWY3DPEHPK3PXP",
        kafka_topic="smartapi.ticks",
    )
    fake_kafka_producer = MagicMock()
    producer = SmartAPIKafkaProducer(
        settings=settings,
        kafka_producer_factory=lambda _cfg: fake_kafka_producer,
    )
    producer._producer = fake_kafka_producer

    ok = producer.handle_tick(
        {
            "token": "1594",
            "exchange_type": 1,
            "last_traded_price": 154325,
            "exchange_timestamp": 1733170000000,
        }
    )
    assert ok is True
    assert producer.ticks_produced == 1
    fake_kafka_producer.produce.assert_called_once()
    call_kwargs = fake_kafka_producer.produce.call_args.kwargs
    assert call_kwargs["topic"] == "smartapi.ticks"
    assert call_kwargs["key"] == b"1594"
    payload = json.loads(call_kwargs["value"].decode("utf-8"))
    assert payload["ltp"] == 1543.25


def test_consumer_updates_redis_hash_zset_and_pubsub():
    settings = Settings(_env_file=None, redis_tick_ttl_seconds=3600)
    fake_pipe = MagicMock()
    fake_redis = MagicMock()
    fake_redis.pipeline.return_value = fake_pipe
    fake_redis.ping.return_value = True

    consumer = KafkaToRedisConsumer(
        settings=settings,
        redis_client_factory=lambda _url: fake_redis,
    )

    tick_json = json.dumps(
        {
            "token": "3045",
            "exchange": "nse",
            "ltp": 785.4,
            "volume": 5000,
            "exchange_timestamp": 1733170000000,
        }
    )
    consumer.process_tick_payload(tick_json)

    assert consumer.ticks_consumed == 1
    fake_pipe.hset.assert_called_once()
    args, kwargs = fake_pipe.hset.call_args
    assert args[0] == "tick:nse:3045"
    assert kwargs["mapping"]["ltp"] == "785.4"
    assert "updated_at" in kwargs["mapping"]
    fake_pipe.expire.assert_called_once_with("tick:nse:3045", 3600)
    fake_pipe.zadd.assert_called_once_with("ticks:active_tokens", {"3045": 1733170000000.0})
    assert fake_pipe.publish.call_count == 2
    fake_pipe.execute.assert_called_once()


def test_fastapi_control_endpoints_manage_stream():
    settings = Settings(
        _env_file=None,
        api_key="k",
        client_code="c",
        password="p",
        totp_secret="JBSWY3DPEHPK3PXP",
    )

    fake_producer = MagicMock()
    fake_producer.state = "stopped"
    fake_producer.subscribed_tokens = []
    fake_producer.ticks_produced = 0
    fake_producer.last_tick_at = None
    fake_producer.last_error = None

    def on_start(tokens, exchange_type=1, mode=2):
        fake_producer.state = "running"
        fake_producer.subscribed_tokens = list(tokens)

    def on_stop():
        fake_producer.state = "stopped"

    def on_sub(tokens, exchange_type=None, mode=None):
        fake_producer.subscribed_tokens = sorted(set(fake_producer.subscribed_tokens) | set(tokens))

    def on_unsub(tokens, exchange_type=None, mode=None):
        fake_producer.subscribed_tokens = sorted(set(fake_producer.subscribed_tokens) - set(tokens))

    fake_producer.start.side_effect = on_start
    fake_producer.stop.side_effect = on_stop
    fake_producer.subscribe.side_effect = on_sub
    fake_producer.unsubscribe.side_effect = on_unsub

    fake_consumer = MagicMock()
    fake_consumer.state = "stopped"
    fake_consumer.ticks_consumed = 0
    fake_consumer.last_consumed_at = None
    fake_consumer.last_error = None
    fake_consumer.check_redis_connection.return_value = True

    def on_c_start():
        fake_consumer.state = "running"

    def on_c_stop():
        fake_consumer.state = "stopped"

    fake_consumer.start.side_effect = on_c_start
    fake_consumer.stop.side_effect = on_c_stop

    manager = StreamManager(settings=settings, producer=fake_producer, consumer=fake_consumer)
    manager._check_kafka_connection = lambda: True

    app = create_app(settings=settings, manager=manager)
    client = TestClient(app)

    resp = client.post("/stream/start", json={"tokens": ["3045", "1594"]})
    assert resp.status_code == 200
    assert resp.json()["state"] == "running"
    assert resp.json()["subscribed_tokens"] == ["3045", "1594"]

    resp = client.post("/stream/subscribe", json={"tokens": ["2885"]})
    assert resp.status_code == 200
    assert resp.json()["subscribed_tokens"] == ["1594", "2885", "3045"]

    resp = client.post("/stream/unsubscribe", json={"tokens": ["1594"]})
    assert resp.status_code == 200
    assert resp.json()["subscribed_tokens"] == ["2885", "3045"]

    resp = client.get("/stream/status")
    assert resp.status_code == 200
    assert resp.json()["redis_connected"] is True
    assert resp.json()["kafka_connected"] is True

    resp = client.post("/stream/stop")
    assert resp.status_code == 200
    assert resp.json()["state"] == "stopped"


def test_start_rejects_missing_smartapi_credentials():
    settings = Settings(_env_file=None)
    with pytest.raises(ValueError, match="Missing required SmartAPI"):
        settings.validate_smartapi_credentials()


def test_secrets_manager_hydrates_settings_from_sample_config(monkeypatch):
    sample_path = DATA_LOADER_DIR.parent / "config.sample.json"
    sample_json = sample_path.read_text(encoding="utf-8")

    monkeypatch.setenv("AWS_SECRET_NAME", "stock-market-recommender/config.json")
    monkeypatch.setenv("AWS_REGION", "ap-south-1")

    fake_sm_client = MagicMock()
    fake_sm_client.get_secret_value.return_value = {"SecretString": sample_json}

    hydrated = get_settings(boto_client_factory=lambda _svc, region_name: fake_sm_client)
    fake_sm_client.get_secret_value.assert_called_once_with(
        SecretId="stock-market-recommender/config.json"
    )
    assert hydrated.api_key == "your_angelone_api_key"
    assert hydrated.client_code == "your_angelone_client_code"
    assert hydrated.kafka_bootstrap_servers == "127.0.0.1:9092"
    assert hydrated.redis_url == "redis://:your_redis_password@127.0.0.1:6379/0"
    assert hydrated.redis_tick_ttl_seconds == 600
    assert hydrated.data_loader_port == 8001

    parsed = json.loads(sample_json)
    extracted = extract_settings_dict(parsed)
    assert extracted["postgres_dsn"].startswith("postgresql://")
    assert "mongodb_uri" not in (parsed.get("backend") or {})


def test_default_redis_ttl_is_10_minutes():
    settings = Settings(_env_file=None)
    assert settings.redis_tick_ttl_seconds == 600


def test_start_falls_back_to_postgres_tokens(monkeypatch):
    settings = Settings(
        _env_file=None,
        api_key="k",
        client_code="c",
        password="p",
        totp_secret="JBSWY3DPEHPK3PXP",
        postgres_dsn="postgresql://postgres:pw@127.0.0.1:5432/stock_market",
    )
    fake_producer = MagicMock()
    fake_producer.state = "stopped"
    fake_producer.subscribed_tokens = ["3045", "1594"]
    fake_producer.ticks_produced = 0
    fake_producer.last_tick_at = None
    fake_producer.last_error = None

    fake_consumer = MagicMock()
    fake_consumer.state = "stopped"
    fake_consumer.ticks_consumed = 0
    fake_consumer.last_consumed_at = None
    fake_consumer.last_error = None

    monkeypatch.setattr("manager.fetch_shortlisted_tokens", lambda dsn: ["3045", "1594"])
    manager = StreamManager(settings=settings, producer=fake_producer, consumer=fake_consumer)
    manager._ensure_kafka_topic = lambda: None
    manager.start()

    fake_consumer.start.assert_called_once()
    fake_producer.start.assert_called_once_with(["3045", "1594"], exchange_type=1, mode=2)
