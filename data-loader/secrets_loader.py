"""AWS Secrets Manager loader for config.json."""

import base64
import json
import logging
from typing import Any, Callable, Dict, Optional

logger = logging.getLogger("data_loader.secrets")


def extract_settings_dict(secret_data: Dict[str, Any]) -> Dict[str, Any]:
    """Map nested config.json secret structure (or flat keys) to Settings field names."""
    smartapi = secret_data.get("smartapi") or {}
    kafka = secret_data.get("kafka") or {}
    redis_cfg = secret_data.get("redis") or {}
    postgres = secret_data.get("postgres") or {}
    data_loader = secret_data.get("data_loader") or {}
    backend = secret_data.get("backend") or {}

    mapped = {
        # SmartAPI
        "api_key": smartapi.get("api_key", secret_data.get("API_KEY")),
        "client_code": smartapi.get("client_code", secret_data.get("CLIENT_CODE")),
        "password": smartapi.get("password", secret_data.get("PASSWORD")),
        "totp_secret": smartapi.get("totp_secret", secret_data.get("TOTP_SECRET")),
        # Kafka
        "kafka_bootstrap_servers": kafka.get(
            "bootstrap_servers", secret_data.get("KAFKA_BOOTSTRAP_SERVERS")
        ),
        "kafka_topic": kafka.get("topic", secret_data.get("KAFKA_TOPIC")),
        "kafka_group_id": kafka.get("group_id", secret_data.get("KAFKA_GROUP_ID")),
        "kafka_security_protocol": kafka.get(
            "security_protocol", secret_data.get("KAFKA_SECURITY_PROTOCOL")
        ),
        "kafka_sasl_mechanism": kafka.get(
            "sasl_mechanism", secret_data.get("KAFKA_SASL_MECHANISM")
        ),
        "kafka_sasl_username": kafka.get(
            "sasl_username", secret_data.get("KAFKA_SASL_USERNAME")
        ),
        "kafka_sasl_password": kafka.get(
            "sasl_password", secret_data.get("KAFKA_SASL_PASSWORD")
        ),
        # Redis
        "redis_url": redis_cfg.get("url", secret_data.get("REDIS_URL")),
        "redis_tick_ttl_seconds": redis_cfg.get(
            "tick_ttl_seconds", secret_data.get("REDIS_TICK_TTL_SECONDS")
        ),
        # Postgres
        "postgres_dsn": postgres.get("dsn", secret_data.get("POSTGRES_DSN")),
        # Control server
        "data_loader_host": data_loader.get("host", secret_data.get("DATA_LOADER_HOST")),
        "data_loader_port": data_loader.get("port", secret_data.get("DATA_LOADER_PORT")),
        "control_secret": (
            data_loader.get("control_secret")
            or backend.get("data_loader_secret")
            or secret_data.get("CONTROL_SECRET")
        ),
    }
    return {k: v for k, v in mapped.items() if v is not None}


def fetch_secret_json(
    secret_name: str,
    region_name: str,
    boto_client_factory: Optional[Callable[..., Any]] = None,
) -> Dict[str, Any]:
    """Fetch and parse JSON secret from AWS Secrets Manager."""
    if not secret_name:
        raise ValueError("AWS_SECRET_NAME is required")
    if not region_name:
        raise ValueError("AWS_REGION is required")

    if boto_client_factory is None:
        import boto3

        client = boto3.client("secretsmanager", region_name=region_name)
    else:
        client = boto_client_factory("secretsmanager", region_name=region_name)

    response = client.get_secret_value(SecretId=secret_name)
    if "SecretString" in response and response["SecretString"] is not None:
        raw_secret = response["SecretString"]
    elif "SecretBinary" in response and response["SecretBinary"] is not None:
        raw_secret = base64.b64decode(response["SecretBinary"]).decode("utf-8")
    else:
        raise RuntimeError(f"Secret '{secret_name}' has no SecretString or SecretBinary")

    parsed = json.loads(raw_secret)
    if not isinstance(parsed, dict):
        raise ValueError(f"Secret '{secret_name}' must contain a JSON object")

    logger.info("Loaded configuration from AWS Secrets Manager (%s in %s)", secret_name, region_name)
    return parsed
