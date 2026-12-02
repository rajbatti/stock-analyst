"""Angel One SmartAPI session authentication helper."""

from dataclasses import dataclass
import logging
import pyotp

from config import Settings

logger = logging.getLogger("data_loader.auth")


@dataclass
class SmartAPISession:
    """Holds tokens required to open SmartWebSocketV2."""

    api_key: str
    client_code: str
    jwt_token: str
    feed_token: str
    refresh_token: str = ""


class SmartAPIAuthenticator:
    """Generates SmartAPI jwtToken and feedToken using env credentials and TOTP."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings

    def login(self) -> SmartAPISession:
        """Authenticate against Angel One SmartAPI and return session tokens."""
        self._settings.validate_smartapi_credentials()

        from SmartApi import SmartConnect  # Imported lazily so tests work cleanly

        smart_api = SmartConnect(api_key=self._settings.api_key)
        totp = pyotp.TOTP(self._settings.totp_secret).now()

        response = smart_api.generateSession(
            self._settings.client_code,
            self._settings.password,
            totp,
        )
        if not response or not response.get("status"):
            message = (response or {}).get("message", "Unknown SmartAPI login error")
            raise RuntimeError(f"Angel One login failed: {message}")

        data = response.get("data") or {}
        jwt_token = data.get("jwtToken")
        refresh_token = data.get("refreshToken", "")
        feed_token = smart_api.getfeedToken()

        if not jwt_token or not feed_token:
            raise RuntimeError("SmartAPI login succeeded but jwtToken or feedToken is missing")

        logger.info("Authenticated SmartAPI session for client %s", self._settings.client_code)
        return SmartAPISession(
            api_key=self._settings.api_key,
            client_code=self._settings.client_code,
            jwt_token=jwt_token,
            feed_token=feed_token,
            refresh_token=refresh_token,
        )
