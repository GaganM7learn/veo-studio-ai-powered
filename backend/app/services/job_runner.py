from __future__ import annotations

from typing import Any

from flask import current_app, has_app_context

from .job_coordinator import JobCoordinator

_FALLBACK_COORDINATOR = JobCoordinator(max_workers=4, redis_client=None, embedded_worker=True)


def launch_generation_job(
    app_config: dict[str, Any],
    rate_limiter: Any,
    rate_limit_keys: list[str],
    job: dict[str, Any],
    custom_executor: Any = None,
) -> None:
    coordinator: JobCoordinator | None = None
    if has_app_context():
        coordinator = current_app.extensions.get("job_coordinator")
    if coordinator is None:
        coordinator = _FALLBACK_COORDINATOR

    coordinator.submit(
        app_config=app_config,
        rate_limiter=rate_limiter,
        rate_limit_keys=rate_limit_keys,
        job=job,
        custom_executor=custom_executor,
    )
