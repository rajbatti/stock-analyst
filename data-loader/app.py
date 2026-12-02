"""FastAPI control server for the data-loader streaming service."""

from contextlib import asynccontextmanager
import hmac
import logging
from typing import List, Optional

from fastapi import Depends, FastAPI, Header, HTTPException, status
from pydantic import BaseModel, Field
import uvicorn

from config import Settings, get_settings
from manager import StreamManager

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)


class StartStreamRequest(BaseModel):
    tokens: List[str] = Field(..., min_length=1, description="SmartAPI instrument tokens")
    exchange_type: int = Field(default=1, description="1=nse_cm, 2=nfo, 3=bse_cm")
    mode: int = Field(default=2, ge=1, le=3, description="1=LTP, 2=Quote, 3=Snap Quote")


class TokensUpdateRequest(BaseModel):
    tokens: List[str] = Field(..., min_length=1)
    exchange_type: Optional[int] = Field(default=None)
    mode: Optional[int] = Field(default=None, ge=1, le=3)


def create_app(
    settings: Optional[Settings] = None,
    manager: Optional[StreamManager] = None,
) -> FastAPI:
    """Create and configure the FastAPI control server."""
    cfg = settings or get_settings()
    stream_manager = manager or StreamManager(cfg)

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        try:
            yield
        finally:
            stream_manager.stop()

    app = FastAPI(
        title="data-loader SmartAPI Streaming Service",
        version="1.0.0",
        lifespan=lifespan,
    )
    app.state.settings = cfg
    app.state.manager = stream_manager

    def verify_control_secret(
        x_control_secret: Optional[str] = Header(default=None),
    ) -> None:
        expected = cfg.control_secret
        if expected:
            if not x_control_secret or not hmac.compare_digest(x_control_secret, expected):
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="Invalid or missing X-Control-Secret header",
                )

    @app.get("/health")
    def health() -> dict:
        status_payload = stream_manager.status(check_connections=True)
        return {
            "status": "ok",
            "stream_state": status_payload["state"],
            "redis_connected": status_payload.get("redis_connected", False),
            "kafka_connected": status_payload.get("kafka_connected", False),
        }

    @app.get("/stream/status", dependencies=[Depends(verify_control_secret)])
    def stream_status() -> dict:
        return stream_manager.status(check_connections=True)

    @app.post("/stream/start", dependencies=[Depends(verify_control_secret)])
    def stream_start(payload: StartStreamRequest) -> dict:
        try:
            return stream_manager.start(
                tokens=payload.tokens,
                exchange_type=payload.exchange_type,
                mode=payload.mode,
            )
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    @app.post("/stream/stop", dependencies=[Depends(verify_control_secret)])
    def stream_stop() -> dict:
        return stream_manager.stop()

    @app.post("/stream/subscribe", dependencies=[Depends(verify_control_secret)])
    def stream_subscribe(payload: TokensUpdateRequest) -> dict:
        return stream_manager.subscribe(
            tokens=payload.tokens,
            exchange_type=payload.exchange_type,
            mode=payload.mode,
        )

    @app.post("/stream/unsubscribe", dependencies=[Depends(verify_control_secret)])
    def stream_unsubscribe(payload: TokensUpdateRequest) -> dict:
        return stream_manager.unsubscribe(
            tokens=payload.tokens,
            exchange_type=payload.exchange_type,
            mode=payload.mode,
        )

    return app


app = create_app()

if __name__ == "__main__":
    settings = get_settings()
    uvicorn.run(
        "app:app",
        host=settings.data_loader_host,
        port=settings.data_loader_port,
        reload=False,
    )
