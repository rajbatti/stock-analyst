"""Configuration for data-loader, sourced from AWS Secrets Manager via .env pointer."""

from pathlib import Path
from typing import Any, Callable, Optional

from pydantic_settings import BaseSettings, SettingsConfigDict

from secrets_loader import extract_settings_dict, fetch_secret_json

ENV_FILE = Path(__file__).resolve().parent / ".env"


class Settings(BaseSettings):
    """Application settings. .env only provides AWS_SECRET_NAME and AWS_REGION."""

    model_config = SettingsConfigDict(
        env_file=str(ENV_FILE),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # AWS Secrets Manager pointer (the only fields expected in .env)
    aws_secret_name: str = ""
    aws_region: str = ""

    # Angel One SmartAPI credentials (loaded from Secrets Manager config.json)
    api_key: str = ""
    client_code: str = ""
    password: str = ""
    totp_secret: str = ""

    # EC2 Kafka settings
    kafka_bootstrap_servers: str = "localhost:9092"
    kafka_topic: str = "smartapi.ticks"
    kafka_group_id: str = "redis-updater-group"
    kafka_security_protocol: Optional[str] = None
    kafka_sasl_mechanism: Optional[str] = None
    kafka_sasl_username: Optional[str] = None
    kafka_sasl_password: Optional[str] = None

    # EC2 Redis settings
    redis_url: str = "redis://localhost:6379/0"
    redis_tick_ttl_seconds: int = 86400

    # Optional EC2 Postgres DSN
    postgres_dsn: Optional[str] = None

    # FastAPI control server settings
    data_loader_host: str = "0.0.0.0"
    data_loader_port: int = 8001
    control_secret: Optional[str] = None

    def validate_smartapi_credentials(self) -> None:
        """Ensure all required Angel One credentials are present before streaming."""
        missing = [
            name
            for name, val in (
                ("API_KEY", self.api_key),
                ("CLIENT_CODE", self.client_code),
                ("PASSWORD", self.password),
                ("TOTP_SECRET", self.totp_secret),
            )
            if not val
        ]
        if missing:
            raise ValueError(
                f"Missing required SmartAPI credentials in config secret: {', '.join(missing)}"
            )

    def build_kafka_common_config(self) -> dict:
        """Build common librdkafka config dict for producer and consumer."""
        cfg = {"bootstrap.servers": self.kafka_bootstrap_servers}
        if self.kafka_security_protocol:
            cfg["security.protocol"] = self.kafka_security_protocol
        if self.kafka_sasl_mechanism:
            cfg["sasl.mechanism"] = self.kafka_sasl_mechanism
        if self.kafka_sasl_username:
            cfg["sasl.username"] = self.kafka_sasl_username
        if self.kafka_sasl_password:
            cfg["sasl.password"] = self.kafka_sasl_password
        return cfg


def get_settings(boto_client_factory: Optional[Callable[..., Any]] = None) -> Settings:
    """Load AWS_SECRET_NAME + AWS_REGION from .env and hydrate Settings from Secrets Manager."""
    base = Settings()
    if base.aws_secret_name:
        if not base.aws_region:
            raise ValueError("AWS_REGION must be set in .env alongside AWS_SECRET_NAME")
        secret_json = fetch_secret_json(
            secret_name=base.aws_secret_name,
            region_name=base.aws_region,
            boto_client_factory=boto_client_factory,
        )
        mapped = extract_settings_dict(secret_json)
        return Settings(
            aws_secret_name=base.aws_secret_name,
            aws_region=base.aws_region,
            **mapped,
        )
    return base
