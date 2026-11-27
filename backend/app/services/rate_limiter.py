from __future__ import annotations

import logging
import math
import sqlite3
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from ..db import get_connection

logger = logging.getLogger(__name__)

# Atomic Redis Lua script: checks cooldown, active simultaneous jobs, daily requests,
# and daily video output quotas across all subject keys before reserving slots.
REDIS_ACQUIRE_LUA = """
local now = tonumber(ARGV[1])
local cooldown_sec = tonumber(ARGV[2])
local max_jobs = tonumber(ARGV[3])
local daily_limit = tonumber(ARGV[4])
local daily_video_limit = tonumber(ARGV[5])
local job_id = ARGV[6]
local job_ttl = tonumber(ARGV[7])
local day_ttl = tonumber(ARGV[8])
local day_suffix = ARGV[9]
local out_count = tonumber(ARGV[10])

local num_keys = #KEYS
local max_cooldown_until = 0
local max_active = 0
local max_daily = 0
local max_daily_videos = 0

-- 1. Inspect all subject keys atomically
for i = 1, num_keys do
    local base = KEYS[i]
    local cd_key = base .. ":cooldown"
    local active_key = base .. ":active"
    local daily_key = base .. ":daily:" .. day_suffix
    local daily_vid_key = base .. ":daily_videos:" .. day_suffix

    -- Prune expired active jobs (stored as ZSET with expiry timestamp score)
    redis.call("ZREMRANGEBYSCORE", active_key, "-inf", now)

    local cd_until = tonumber(redis.call("GET", cd_key) or "0")
    if cd_until > max_cooldown_until then
        max_cooldown_until = cd_until
    end

    local active_cnt = redis.call("ZCARD", active_key)
    if active_cnt > max_active then
        max_active = active_cnt
    end

    local daily_cnt = tonumber(redis.call("GET", daily_key) or "0")
    if daily_cnt > max_daily then
        max_daily = daily_cnt
    end

    local daily_vid_cnt = tonumber(redis.call("GET", daily_vid_key) or "0")
    if daily_vid_cnt > max_daily_videos then
        max_daily_videos = daily_vid_cnt
    end
end

if max_cooldown_until > now then
    return {0, "COOLDOWN_ACTIVE", tostring(max_cooldown_until), max_active, max_daily, max_daily_videos}
end

if max_active >= max_jobs then
    return {0, "CONCURRENT_LIMIT_REACHED", "0", max_active, max_daily, max_daily_videos}
end

if max_daily >= daily_limit then
    return {0, "DAILY_LIMIT_EXCEEDED", "0", max_active, max_daily, max_daily_videos}
end

if (max_daily_videos + out_count) > daily_video_limit then
    return {0, "DAILY_VIDEO_QUOTA_EXCEEDED", "0", max_active, max_daily, max_daily_videos}
end

-- 2. All checks passed -> reserve cooldown, active job, and daily counts atomically
local new_cooldown_until = now + cooldown_sec
local job_exp = now + job_ttl

for i = 1, num_keys do
    local base = KEYS[i]
    local cd_key = base .. ":cooldown"
    local active_key = base .. ":active"
    local daily_key = base .. ":daily:" .. day_suffix
    local daily_vid_key = base .. ":daily_videos:" .. day_suffix

    if cooldown_sec > 0 then
        redis.call("SET", cd_key, tostring(new_cooldown_until), "EX", math.ceil(cooldown_sec) + 10)
    end
    redis.call("ZADD", active_key, job_exp, job_id)
    redis.call("EXPIRE", active_key, job_ttl + 60)

    local updated_daily = redis.call("INCR", daily_key)
    if updated_daily == 1 then
        redis.call("EXPIRE", daily_key, day_ttl)
    end
    local updated_vids = redis.call("INCRBY", daily_vid_key, out_count)
    if updated_vids == out_count then
        redis.call("EXPIRE", daily_vid_key, day_ttl)
    end
end

return {1, "OK", tostring(new_cooldown_until), max_active + 1, max_daily + 1, max_daily_videos + out_count}
"""


@dataclass
class RateLimitDecision:
    allowed: bool
    code: str
    http_status: int
    message: str
    cooldown_seconds: int
    remaining_seconds: int
    cooldown_expires_at: str | None
    active_jobs: int
    max_simultaneous_jobs: int
    daily_used: int
    daily_limit: int
    daily_videos_used: int
    daily_videos_limit: int
    store_backend: str

    def to_status_dict(self, max_outputs_per_request: int) -> dict[str, Any]:
        now_dt = datetime.now(timezone.utc)
        server_iso = f"{now_dt.strftime('%Y-%m-%dT%H:%M:%S')}.{now_dt.microsecond // 1000:03d}Z"
        return {
            "cooldown_active": self.remaining_seconds > 0,
            "cooldown_seconds": self.cooldown_seconds,
            "remaining_seconds": self.remaining_seconds,
            "cooldown_expires_at": self.cooldown_expires_at,
            "server_time": server_iso,
            "active_jobs": self.active_jobs,
            "max_simultaneous_jobs": self.max_simultaneous_jobs,
            "max_outputs_per_request": max_outputs_per_request,
            "daily_used": self.daily_used,
            "daily_limit": self.daily_limit,
            "daily_remaining": max(0, self.daily_limit - self.daily_used),
            "daily_videos_used": self.daily_videos_used,
            "daily_videos_limit": self.daily_videos_limit,
            "daily_videos_remaining": max(0, self.daily_videos_limit - self.daily_videos_used),
            "store_backend": self.store_backend,
        }


def _iso_utc(ts: float | None) -> str | None:
    if not ts or ts <= 0:
        return None
    dt = datetime.fromtimestamp(ts, timezone.utc)
    return f"{dt.strftime('%Y-%m-%dT%H:%M:%S')}.{dt.microsecond // 1000:03d}Z"


def _seconds_until_utc_midnight(now: float) -> int:
    dt = datetime.fromtimestamp(now, timezone.utc)
    tomorrow = datetime(dt.year, dt.month, dt.day, tzinfo=timezone.utc).timestamp() + 86400
    return max(60, int(math.ceil(tomorrow - now)))


class SQLiteRateLimitStore:
    backend_name = "sqlite-atomic"

    def __init__(
        self,
        db_path: Path | str,
        cooldown_seconds: int,
        max_simultaneous_jobs: int,
        daily_limit: int,
        daily_video_limit: int = 50,
        active_job_ttl_seconds: int = 1800,
    ) -> None:
        self.db_path = db_path
        self.cooldown_seconds = cooldown_seconds
        self.max_simultaneous_jobs = max_simultaneous_jobs
        self.daily_limit = daily_limit
        self.daily_video_limit = daily_video_limit
        self.active_job_ttl_seconds = active_job_ttl_seconds

    def acquire_slot(self, keys: list[str], job_id: str, output_count: int = 1) -> RateLimitDecision:
        unique_keys = sorted(set(k for k in keys if k))
        deadline = time.monotonic() + 5.0

        while True:
            conn = get_connection(self.db_path, autocommit=True)
            try:
                conn.execute("BEGIN IMMEDIATE;")
                now = time.time()
                day_utc = datetime.fromtimestamp(now, timezone.utc).strftime("%Y-%m-%d")

                conn.execute("DELETE FROM rate_limit_active_jobs WHERE expires_at <= ?", (now,))
                placeholders = ",".join("?" for _ in unique_keys)

                cd_rows = conn.execute(
                    f"SELECT MAX(cooldown_until) AS max_cd FROM rate_limit_cooldowns WHERE subject_key IN ({placeholders})",
                    unique_keys,
                ).fetchone()
                max_cd = float(cd_rows["max_cd"] or 0.0) if cd_rows else 0.0

                active_row = conn.execute(
                    f"""
                    SELECT MAX(cnt) AS max_active FROM (
                        SELECT COUNT(*) AS cnt
                        FROM rate_limit_active_jobs
                        WHERE subject_key IN ({placeholders})
                        GROUP BY subject_key
                    )
                    """,
                    unique_keys,
                ).fetchone()
                max_active = int(active_row["max_active"] or 0) if active_row else 0

                daily_row = conn.execute(
                    f"""
                    SELECT MAX(request_count) AS max_daily, MAX(video_count) AS max_videos
                    FROM rate_limit_daily_usage
                    WHERE day_utc = ? AND subject_key IN ({placeholders})
                    """,
                    [day_utc, *unique_keys],
                ).fetchone()
                max_daily = int(daily_row["max_daily"] or 0) if daily_row else 0
                max_videos = int(daily_row["max_videos"] or 0) if daily_row else 0

                if max_cd > now:
                    conn.execute("ROLLBACK;")
                    rem = max(1, int(math.ceil(max_cd - now)))
                    unit = "second" if rem == 1 else "seconds"
                    return RateLimitDecision(
                        allowed=False,
                        code="COOLDOWN_ACTIVE",
                        http_status=429,
                        message=f"Please wait {rem} {unit} before generating another video.",
                        cooldown_seconds=self.cooldown_seconds,
                        remaining_seconds=rem,
                        cooldown_expires_at=_iso_utc(max_cd),
                        active_jobs=max_active,
                        max_simultaneous_jobs=self.max_simultaneous_jobs,
                        daily_used=max_daily,
                        daily_limit=self.daily_limit,
                        daily_videos_used=max_videos,
                        daily_videos_limit=self.daily_video_limit,
                        store_backend=self.backend_name,
                    )

                if max_active >= self.max_simultaneous_jobs:
                    conn.execute("ROLLBACK;")
                    return RateLimitDecision(
                        allowed=False,
                        code="CONCURRENT_LIMIT_REACHED",
                        http_status=429,
                        message=(
                            f"Maximum {self.max_simultaneous_jobs} simultaneous generation jobs allowed per user. "
                            "Please wait for an active job to complete."
                        ),
                        cooldown_seconds=self.cooldown_seconds,
                        remaining_seconds=0,
                        cooldown_expires_at=None,
                        active_jobs=max_active,
                        max_simultaneous_jobs=self.max_simultaneous_jobs,
                        daily_used=max_daily,
                        daily_limit=self.daily_limit,
                        daily_videos_used=max_videos,
                        daily_videos_limit=self.daily_video_limit,
                        store_backend=self.backend_name,
                    )

                if max_daily >= self.daily_limit:
                    conn.execute("ROLLBACK;")
                    return RateLimitDecision(
                        allowed=False,
                        code="DAILY_LIMIT_EXCEEDED",
                        http_status=429,
                        message=f"Daily generation limit ({self.daily_limit} requests) reached. Limit resets at 00:00 UTC.",
                        cooldown_seconds=self.cooldown_seconds,
                        remaining_seconds=0,
                        cooldown_expires_at=None,
                        active_jobs=max_active,
                        max_simultaneous_jobs=self.max_simultaneous_jobs,
                        daily_used=max_daily,
                        daily_limit=self.daily_limit,
                        daily_videos_used=max_videos,
                        daily_videos_limit=self.daily_video_limit,
                        store_backend=self.backend_name,
                    )

                if (max_videos + output_count) > self.daily_video_limit:
                    conn.execute("ROLLBACK;")
                    return RateLimitDecision(
                        allowed=False,
                        code="DAILY_VIDEO_QUOTA_EXCEEDED",
                        http_status=429,
                        message=(
                            f"Daily video output quota ({self.daily_video_limit} videos/day) reached. "
                            "Reduce outputs per request or wait until 00:00 UTC."
                        ),
                        cooldown_seconds=self.cooldown_seconds,
                        remaining_seconds=0,
                        cooldown_expires_at=None,
                        active_jobs=max_active,
                        max_simultaneous_jobs=self.max_simultaneous_jobs,
                        daily_used=max_daily,
                        daily_limit=self.daily_limit,
                        daily_videos_used=max_videos,
                        daily_videos_limit=self.daily_video_limit,
                        store_backend=self.backend_name,
                    )

                new_cooldown_until = now + self.cooldown_seconds if self.cooldown_seconds > 0 else 0.0
                job_expires = now + self.active_job_ttl_seconds

                for skey in unique_keys:
                    if self.cooldown_seconds > 0:
                        conn.execute(
                            """
                            INSERT INTO rate_limit_cooldowns (subject_key, cooldown_until, updated_at)
                            VALUES (?, ?, ?)
                            ON CONFLICT(subject_key) DO UPDATE SET
                                cooldown_until = excluded.cooldown_until,
                                updated_at = excluded.updated_at
                            """,
                            (skey, new_cooldown_until, now),
                        )
                    conn.execute(
                        """
                        INSERT INTO rate_limit_active_jobs (subject_key, job_id, created_at, expires_at)
                        VALUES (?, ?, ?, ?)
                        """,
                        (skey, job_id, now, job_expires),
                    )
                    conn.execute(
                        """
                        INSERT INTO rate_limit_daily_usage (subject_key, day_utc, request_count, video_count)
                        VALUES (?, ?, 1, ?)
                        ON CONFLICT(subject_key, day_utc) DO UPDATE SET
                            request_count = request_count + 1,
                            video_count = video_count + excluded.video_count
                        """,
                        (skey, day_utc, output_count),
                    )

                conn.execute("COMMIT;")
                return RateLimitDecision(
                    allowed=True,
                    code="OK",
                    http_status=202,
                    message="Generation accepted.",
                    cooldown_seconds=self.cooldown_seconds,
                    remaining_seconds=self.cooldown_seconds,
                    cooldown_expires_at=_iso_utc(new_cooldown_until) if self.cooldown_seconds > 0 else None,
                    active_jobs=max_active + 1,
                    max_simultaneous_jobs=self.max_simultaneous_jobs,
                    daily_used=max_daily + 1,
                    daily_limit=self.daily_limit,
                    daily_videos_used=max_videos + output_count,
                    daily_videos_limit=self.daily_video_limit,
                    store_backend=self.backend_name,
                )
            except sqlite3.OperationalError as exc:
                try:
                    conn.execute("ROLLBACK;")
                except sqlite3.Error:
                    pass
                if "locked" in str(exc).lower() and time.monotonic() < deadline:
                    time.sleep(0.015)
                    continue
                raise
            finally:
                conn.close()

    def release_job(self, keys: list[str], job_id: str) -> None:
        conn = get_connection(self.db_path)
        try:
            conn.execute("DELETE FROM rate_limit_active_jobs WHERE job_id = ?", (job_id,))
            conn.commit()
        finally:
            conn.close()

    def rollback_acceptance(self, keys: list[str], job_id: str, output_count: int = 1) -> None:
        unique_keys = sorted(set(k for k in keys if k))
        if not unique_keys:
            return
        conn = get_connection(self.db_path, autocommit=True)
        try:
            conn.execute("BEGIN IMMEDIATE;")
            now = time.time()
            day_utc = datetime.fromtimestamp(now, timezone.utc).strftime("%Y-%m-%d")
            placeholders = ",".join("?" for _ in unique_keys)
            conn.execute("DELETE FROM rate_limit_active_jobs WHERE job_id = ?", (job_id,))
            conn.execute(
                f"DELETE FROM rate_limit_cooldowns WHERE subject_key IN ({placeholders})",
                unique_keys,
            )
            conn.execute(
                f"""
                UPDATE rate_limit_daily_usage
                SET request_count = MAX(0, request_count - 1),
                    video_count = MAX(0, video_count - ?)
                WHERE day_utc = ? AND subject_key IN ({placeholders})
                """,
                [output_count, day_utc, *unique_keys],
            )
            conn.execute("COMMIT;")
        finally:
            conn.close()

    def get_status(self, keys: list[str]) -> RateLimitDecision:
        unique_keys = sorted(set(k for k in keys if k))
        conn = get_connection(self.db_path)
        try:
            now = time.time()
            day_utc = datetime.fromtimestamp(now, timezone.utc).strftime("%Y-%m-%d")
            placeholders = ",".join("?" for _ in unique_keys)

            cd_row = conn.execute(
                f"SELECT MAX(cooldown_until) AS max_cd FROM rate_limit_cooldowns WHERE subject_key IN ({placeholders})",
                unique_keys,
            ).fetchone()
            max_cd = float(cd_row["max_cd"] or 0.0) if cd_row else 0.0

            active_row = conn.execute(
                f"""
                SELECT MAX(cnt) AS max_active FROM (
                    SELECT COUNT(*) AS cnt
                    FROM rate_limit_active_jobs
                    WHERE expires_at > ? AND subject_key IN ({placeholders})
                    GROUP BY subject_key
                )
                """,
                [now, *unique_keys],
            ).fetchone()
            max_active = int(active_row["max_active"] or 0) if active_row else 0

            daily_row = conn.execute(
                f"""
                SELECT MAX(request_count) AS max_daily, MAX(video_count) AS max_videos
                FROM rate_limit_daily_usage
                WHERE day_utc = ? AND subject_key IN ({placeholders})
                """,
                [day_utc, *unique_keys],
            ).fetchone()
            max_daily = int(daily_row["max_daily"] or 0) if daily_row else 0
            max_videos = int(daily_row["max_videos"] or 0) if daily_row else 0

            rem = max(0, int(math.ceil(max_cd - now))) if max_cd > now else 0
            return RateLimitDecision(
                allowed=(
                    rem == 0
                    and max_active < self.max_simultaneous_jobs
                    and max_daily < self.daily_limit
                    and max_videos < self.daily_video_limit
                ),
                code="COOLDOWN_ACTIVE" if rem > 0 else "OK",
                http_status=200,
                message=(
                    f"Please wait {rem} second{'s' if rem != 1 else ''} before generating another video."
                    if rem > 0
                    else "Ready"
                ),
                cooldown_seconds=self.cooldown_seconds,
                remaining_seconds=rem,
                cooldown_expires_at=_iso_utc(max_cd) if rem > 0 else None,
                active_jobs=max_active,
                max_simultaneous_jobs=self.max_simultaneous_jobs,
                daily_used=max_daily,
                daily_limit=self.daily_limit,
                daily_videos_used=max_videos,
                daily_videos_limit=self.daily_video_limit,
                store_backend=self.backend_name,
            )
        finally:
            conn.close()


class RedisRateLimitStore:
    backend_name = "redis-lua"

    def __init__(
        self,
        redis_client: Any,
        cooldown_seconds: int,
        max_simultaneous_jobs: int,
        daily_limit: int,
        daily_video_limit: int = 50,
        active_job_ttl_seconds: int = 1800,
    ) -> None:
        self.redis = redis_client
        self.cooldown_seconds = cooldown_seconds
        self.max_simultaneous_jobs = max_simultaneous_jobs
        self.daily_limit = daily_limit
        self.daily_video_limit = daily_video_limit
        self.active_job_ttl_seconds = active_job_ttl_seconds
        self._acquire_script = self.redis.register_script(REDIS_ACQUIRE_LUA)

    @staticmethod
    def _prefixed(keys: list[str]) -> list[str]:
        return [f"veostudio:rl:{k}" for k in sorted(set(k for k in keys if k))]

    def acquire_slot(self, keys: list[str], job_id: str, output_count: int = 1) -> RateLimitDecision:
        prefixed = self._prefixed(keys)
        now = time.time()
        day_utc = datetime.fromtimestamp(now, timezone.utc).strftime("%Y-%m-%d")
        day_ttl = _seconds_until_utc_midnight(now)

        result = self._acquire_script(
            keys=prefixed,
            args=[
                f"{now:.6f}",
                str(self.cooldown_seconds),
                str(self.max_simultaneous_jobs),
                str(self.daily_limit),
                str(self.daily_video_limit),
                job_id,
                str(self.active_job_ttl_seconds),
                str(day_ttl),
                day_utc,
                str(output_count),
            ],
        )

        allowed = int(result[0]) == 1
        code = result[1].decode() if isinstance(result[1], bytes) else str(result[1])
        cd_raw = result[2].decode() if isinstance(result[2], bytes) else str(result[2])
        cd_until = float(cd_raw or 0.0)
        active_cnt = int(result[3])
        daily_cnt = int(result[4])
        daily_vid_cnt = int(result[5]) if len(result) > 5 else 0

        if not allowed:
            if code == "COOLDOWN_ACTIVE":
                rem = max(1, int(math.ceil(cd_until - now)))
                unit = "second" if rem == 1 else "seconds"
                msg = f"Please wait {rem} {unit} before generating another video."
                exp_iso = _iso_utc(cd_until)
            elif code == "CONCURRENT_LIMIT_REACHED":
                rem = 0
                msg = (
                    f"Maximum {self.max_simultaneous_jobs} simultaneous generation jobs allowed per user. "
                    "Please wait for an active job to complete."
                )
                exp_iso = None
            elif code == "DAILY_VIDEO_QUOTA_EXCEEDED":
                rem = 0
                msg = (
                    f"Daily video output quota ({self.daily_video_limit} videos/day) reached. "
                    "Reduce outputs per request or wait until 00:00 UTC."
                )
                exp_iso = None
            else:
                rem = 0
                msg = f"Daily generation limit ({self.daily_limit} requests) reached. Limit resets at 00:00 UTC."
                exp_iso = None

            return RateLimitDecision(
                allowed=False,
                code=code,
                http_status=429,
                message=msg,
                cooldown_seconds=self.cooldown_seconds,
                remaining_seconds=rem,
                cooldown_expires_at=exp_iso,
                active_jobs=active_cnt,
                max_simultaneous_jobs=self.max_simultaneous_jobs,
                daily_used=daily_cnt,
                daily_limit=self.daily_limit,
                daily_videos_used=daily_vid_cnt,
                daily_videos_limit=self.daily_video_limit,
                store_backend=self.backend_name,
            )

        return RateLimitDecision(
            allowed=True,
            code="OK",
            http_status=202,
            message="Generation accepted.",
            cooldown_seconds=self.cooldown_seconds,
            remaining_seconds=self.cooldown_seconds,
            cooldown_expires_at=_iso_utc(cd_until) if self.cooldown_seconds > 0 else None,
            active_jobs=active_cnt,
            max_simultaneous_jobs=self.max_simultaneous_jobs,
            daily_used=daily_cnt,
            daily_limit=self.daily_limit,
            daily_videos_used=daily_vid_cnt,
            daily_videos_limit=self.daily_video_limit,
            store_backend=self.backend_name,
        )

    def release_job(self, keys: list[str], job_id: str) -> None:
        pipe = self.redis.pipeline()
        for base in self._prefixed(keys):
            pipe.zrem(f"{base}:active", job_id)
        pipe.execute()

    def rollback_acceptance(self, keys: list[str], job_id: str, output_count: int = 1) -> None:
        now = time.time()
        day_utc = datetime.fromtimestamp(now, timezone.utc).strftime("%Y-%m-%d")
        pipe = self.redis.pipeline()
        for base in self._prefixed(keys):
            pipe.zrem(f"{base}:active", job_id)
            pipe.delete(f"{base}:cooldown")
            pipe.decr(f"{base}:daily:{day_utc}")
            pipe.decrby(f"{base}:daily_videos:{day_utc}", output_count)
        pipe.execute()

    def get_status(self, keys: list[str]) -> RateLimitDecision:
        prefixed = self._prefixed(keys)
        now = time.time()
        day_utc = datetime.fromtimestamp(now, timezone.utc).strftime("%Y-%m-%d")
        max_cd = 0.0
        max_active = 0
        max_daily = 0
        max_videos = 0
        for base in prefixed:
            self.redis.zremrangebyscore(f"{base}:active", "-inf", now)
            cd = float(self.redis.get(f"{base}:cooldown") or 0.0)
            active = int(self.redis.zcard(f"{base}:active") or 0)
            daily = int(self.redis.get(f"{base}:daily:{day_utc}") or 0)
            vids = int(self.redis.get(f"{base}:daily_videos:{day_utc}") or 0)
            max_cd = max(max_cd, cd)
            max_active = max(max_active, active)
            max_daily = max(max_daily, daily)
            max_videos = max(max_videos, vids)

        rem = max(0, int(math.ceil(max_cd - now))) if max_cd > now else 0
        return RateLimitDecision(
            allowed=(
                rem == 0
                and max_active < self.max_simultaneous_jobs
                and max_daily < self.daily_limit
                and max_videos < self.daily_video_limit
            ),
            code="COOLDOWN_ACTIVE" if rem > 0 else "OK",
            http_status=200,
            message=(
                f"Please wait {rem} second{'s' if rem != 1 else ''} before generating another video."
                if rem > 0
                else "Ready"
            ),
            cooldown_seconds=self.cooldown_seconds,
            remaining_seconds=rem,
            cooldown_expires_at=_iso_utc(max_cd) if rem > 0 else None,
            active_jobs=max_active,
            max_simultaneous_jobs=self.max_simultaneous_jobs,
            daily_used=max_daily,
            daily_limit=self.daily_limit,
            daily_videos_used=max_videos,
            daily_videos_limit=self.daily_video_limit,
            store_backend=self.backend_name,
        )


def build_rate_limit_store(
    app_config: dict[str, Any],
    redis_client: Any = None,
) -> SQLiteRateLimitStore | RedisRateLimitStore:
    cooldown_seconds = int(app_config.get("GENERATION_COOLDOWN_SECONDS", 30))
    max_jobs = int(app_config.get("MAX_SIMULTANEOUS_JOBS", 2))
    daily_limit = int(app_config.get("DAILY_GENERATION_LIMIT", 25))
    daily_video_limit = int(app_config.get("DAILY_VIDEO_LIMIT", 50))
    job_ttl = int(app_config.get("ACTIVE_JOB_TTL_SECONDS", 1800))

    if redis_client is not None:
        return RedisRateLimitStore(
            redis_client=redis_client,
            cooldown_seconds=cooldown_seconds,
            max_simultaneous_jobs=max_jobs,
            daily_limit=daily_limit,
            daily_video_limit=daily_video_limit,
            active_job_ttl_seconds=job_ttl,
        )

    redis_url = str(app_config.get("REDIS_URL") or "").strip()
    if redis_url:
        try:
            import redis

            client = redis.from_url(redis_url, socket_connect_timeout=2, socket_timeout=2)
            client.ping()
            logger.info("Using Redis atomic Lua rate-limit store")
            return RedisRateLimitStore(
                redis_client=client,
                cooldown_seconds=cooldown_seconds,
                max_simultaneous_jobs=max_jobs,
                daily_limit=daily_limit,
                daily_video_limit=daily_video_limit,
                active_job_ttl_seconds=job_ttl,
            )
        except Exception as exc:
            logger.warning("Redis unavailable (%s); falling back to atomic SQLite WAL rate-limit store.", exc)

    return SQLiteRateLimitStore(
        db_path=app_config["DB_PATH"],
        cooldown_seconds=cooldown_seconds,
        max_simultaneous_jobs=max_jobs,
        daily_limit=daily_limit,
        daily_video_limit=daily_video_limit,
        active_job_ttl_seconds=job_ttl,
    )
