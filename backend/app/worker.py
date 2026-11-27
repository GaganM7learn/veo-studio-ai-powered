from __future__ import annotations

import json
import logging
import signal
import sys

from . import create_app
from .services.job_coordinator import REDIS_QUEUE_KEY

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s [%(name)s] %(message)s")
logger = logging.getLogger("veostudio.worker")


def main() -> int:
    """Standalone Redis queue consumer for asynchronous Vertex AI video generation jobs."""
    app = create_app({"EMBEDDED_JOB_WORKER": False})
    coordinator = app.extensions["job_coordinator"]
    rate_limiter = app.extensions["rate_limiter"]
    redis_client = coordinator.redis

    if redis_client is None:
        logger.error("REDIS_URL is required to run standalone background worker.")
        return 1

    running = True

    def _stop(_sig, _frame):
        nonlocal running
        running = False

    signal.signal(signal.SIGINT, _stop)
    signal.signal(signal.SIGTERM, _stop)

    logger.info("VeoStudio AI standalone worker %s listening on %s", coordinator.worker_id, REDIS_QUEUE_KEY)
    while running:
        try:
            item = redis_client.blpop(REDIS_QUEUE_KEY, timeout=2)
            if not item:
                continue
            _, raw = item
            text = raw.decode() if isinstance(raw, bytes) else str(raw)
            envelope = json.loads(text)
            job = envelope["job"]
            keys = envelope.get("rate_limit_keys") or [job["owner_key"]]
            coordinator.execute_job(app.config, rate_limiter, keys, job)
        except Exception:
            logger.exception("Error processing queued job in worker loop")

    return 0


if __name__ == "__main__":
    sys.exit(main())

