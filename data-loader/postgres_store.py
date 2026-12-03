"""PostgreSQL helpers for data-loader (shortlisted token lookup and health checks)."""

from datetime import date, datetime, timezone
import logging
from typing import List, Optional

logger = logging.getLogger("data_loader.postgres")


def fetch_shortlisted_tokens(dsn: str, target_date: Optional[date] = None) -> List[str]:
    """Query distinct shortlisted instrument tokens for the given UTC date from Postgres."""
    if not dsn:
        return []

    import psycopg

    query_date = target_date or datetime.now(timezone.utc).date()
    with psycopg.connect(dsn, connect_timeout=3) as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT DISTINCT token FROM shortlisted_stocks WHERE date = %s ORDER BY token ASC",
                (query_date,),
            )
            return [str(row[0]) for row in cur.fetchall() if row and row[0]]


def check_postgres_connection(dsn: Optional[str]) -> bool:
    """Return True if Postgres is reachable via the configured DSN."""
    if not dsn:
        return False
    try:
        import psycopg

        with psycopg.connect(dsn, connect_timeout=2) as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT 1")
                cur.fetchone()
        return True
    except Exception as exc:
        logger.warning("Postgres connection check failed: %s", exc)
        return False
