from __future__ import annotations

import json
import logging
import uuid
from concurrent.futures import ThreadPoolExecutor
from typing import Any

from .generation_service import ProviderConfigurationError, submit_and_poll_veo_generation
from .job_status_service import (
    GenerationRejectedError,
    GenerationTimeoutError,
    update_job_status,
)
from .storage_service import StorageConfigurationError, StorageOperationError

logger = logging.getLogger(__name__)

REDIS_QUEUE_KEY = "veostudio:queue:jobs"
REDIS_JOB_STATE_PREFIX = "veostudio:job:state:"
REDIS_JOB_LOCK_PREFIX = "veostudio:lock:job:"


class JobCoordinator:
    """Bounded async job coordinator supporting both Redis distributed coordination and local ThreadPool."""

    def __init__(
        self,
        max_workers: int = 8,
        redis_client: Any = None,
        embedded_worker: bool = True,
        lease_ttl_seconds: int = 1800,
    ) -> None:
        self.max_workers = max(1, max_workers)
        self.redis = redis_client
        self.embedded_worker = embedded_worker
        self.lease_ttl_seconds = max(120, lease_ttl_seconds)
        self.worker_id = uuid.uuid4().hex[:12]
        self._executor = ThreadPoolExecutor(
            max_workers=self.max_workers,
            thread_name_prefix="veo-worker",
        )

    @property
    def backend_name(self) -> str:
        return "redis-coordinated" if self.redis is not None else "local-threadpool"

    def publish_state(
        self,
        job_id: str,
        *,
        status: str,
        progress: int,
        status_message: str,
        operation_name: str | None = None,
    ) -> None:
        if self.redis is None:
            return
        try:
            key = f"{REDIS_JOB_STATE_PREFIX}{job_id}"
            payload = {
                "job_id": job_id,
                "status": status,
                "progress": progress,
                "status_message": status_message,
                "operation_name": operation_name or "",
            }
            self.redis.setex(key, 7200, json.dumps(payload))
        except Exception as exc:
            logger.debug("Redis job state publish skipped for %s: %s", job_id, exc)

    def read_cached_state(self, job_id: str) -> dict[str, Any] | None:
        if self.redis is None:
            return None
        try:
            raw = self.redis.get(f"{REDIS_JOB_STATE_PREFIX}{job_id}")
            if not raw:
                return None
            text = raw.decode() if isinstance(raw, bytes) else str(raw)
            return json.loads(text)
        except Exception:
            return None

    def _acquire_job_lease(self, job_id: str) -> bool:
        if self.redis is None:
            return True
        try:
            lock_key = f"{REDIS_JOB_LOCK_PREFIX}{job_id}"
            acquired = self.redis.set(lock_key, self.worker_id, nx=True, ex=self.lease_ttl_seconds)
            return bool(acquired)
        except Exception as exc:
            logger.warning("Redis job lock check failed for %s: %s", job_id, exc)
            return True

    def _release_job_lease(self, job_id: str) -> None:
        if self.redis is None:
            return
        try:
            lock_key = f"{REDIS_JOB_LOCK_PREFIX}{job_id}"
            owner = self.redis.get(lock_key)
            if owner is not None:
                owner_str = owner.decode() if isinstance(owner, bytes) else str(owner)
                if owner_str == self.worker_id:
                    self.redis.delete(lock_key)
        except Exception:
            pass

    def execute_job(
        self,
        app_config: dict[str, Any],
        rate_limiter: Any,
        rate_limit_keys: list[str],
        job: dict[str, Any],
        custom_executor: Any = None,
    ) -> None:
        db_path = app_config["DB_PATH"]
        job_id = job["id"]

        if not self._acquire_job_lease(job_id):
            logger.info("Skipping job %s: lease already held by another worker.", job_id)
            return

        def _on_progress(status: str, pct: int, msg: str, op_name: str | None) -> None:
            update_job_status(
                db_path,
                job_id,
                status=status,
                progress=pct,
                status_message=msg,
                operation_name=op_name,
            )
            self.publish_state(
                job_id,
                status=status,
                progress=pct,
                status_message=msg,
                operation_name=op_name,
            )

        try:
            executor = custom_executor or submit_and_poll_veo_generation
            outputs = executor(app_config, job, _on_progress)
            update_job_status(
                db_path,
                job_id,
                status="completed",
                progress=100,
                status_message="Video generation complete.",
                outputs=outputs,
                completed=True,
            )
            self.publish_state(
                job_id,
                status="completed",
                progress=100,
                status_message="Video generation complete.",
            )
        except GenerationTimeoutError as exc:
            logger.warning("Generation job %s timed out: %s", job_id, exc)
            update_job_status(
                db_path,
                job_id,
                status="failed",
                progress=0,
                status_message="Generation timed out",
                error_code="TIMED_OUT",
                error_message=str(exc),
                completed=True,
            )
            self.publish_state(job_id, status="failed", progress=0, status_message="Generation timed out")
        except GenerationRejectedError as exc:
            logger.warning("Generation job %s rejected: %s", job_id, exc)
            update_job_status(
                db_path,
                job_id,
                status="failed",
                progress=0,
                status_message="Generation rejected",
                error_code="REJECTED",
                error_message=str(exc),
                completed=True,
            )
            self.publish_state(job_id, status="failed", progress=0, status_message="Generation rejected")
        except (ProviderConfigurationError, StorageConfigurationError, StorageOperationError) as exc:
            logger.error("Generation job %s configuration/storage error: %s", job_id, exc)
            update_job_status(
                db_path,
                job_id,
                status="failed",
                progress=0,
                status_message="Configuration or storage error",
                error_code="CONFIGURATION_ERROR",
                error_message=str(exc),
                completed=True,
            )
            self.publish_state(
                job_id,
                status="failed",
                progress=0,
                status_message="Configuration or storage error",
            )
        except Exception as exc:
            logger.exception("Generation job %s failed", job_id)
            update_job_status(
                db_path,
                job_id,
                status="failed",
                progress=0,
                status_message="Generation failed",
                error_code="FAILED",
                error_message=str(exc),
                completed=True,
            )
            self.publish_state(job_id, status="failed", progress=0, status_message="Generation failed")
        finally:
            self._release_job_lease(job_id)
            try:
                rate_limiter.release_job(rate_limit_keys, job_id)
            except Exception:
                logger.exception("Failed to release active job slot for %s", job_id)

    def submit(
        self,
        app_config: dict[str, Any],
        rate_limiter: Any,
        rate_limit_keys: list[str],
        job: dict[str, Any],
        custom_executor: Any = None,
    ) -> None:
        self.publish_state(
            job["id"],
            status="queued",
            progress=5,
            status_message=job.get("status_message") or "Queued for background worker...",
        )

        # When running external dedicated workers via Redis Queue (`EMBEDDED_JOB_WORKER=false`)
        if self.redis is not None and not self.embedded_worker and custom_executor is None:
            envelope = json.dumps({"job": job, "rate_limit_keys": rate_limit_keys})
            self.redis.rpush(REDIS_QUEUE_KEY, envelope)
            return

        # Non-blocking submission onto bounded worker pool
        self._executor.submit(
            self.execute_job,
            app_config,
            rate_limiter,
            rate_limit_keys,
            job,
            custom_executor,
        )

    def queue_depth(self) -> int:
        if self.redis is None:
            return 0
        try:
            return int(self.redis.llen(REDIS_QUEUE_KEY) or 0)
        except Exception:
            return 0


def build_job_coordinator(app_config: dict[str, Any], rate_limiter: Any) -> JobCoordinator:
    redis_client = getattr(rate_limiter, "redis", None)
    max_workers = int(app_config.get("JOB_WORKER_THREADS", 8))
    embedded = bool(app_config.get("EMBEDDED_JOB_WORKER", True))
    ttl = int(app_config.get("ACTIVE_JOB_TTL_SECONDS", 1800))
    return JobCoordinator(
        max_workers=max_workers,
        redis_client=redis_client,
        embedded_worker=embedded,
        lease_ttl_seconds=ttl,
    )

