
import json
import os
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

import asyncpg
import redis.asyncio as redis

# migrations/001_init.sql — the worker's build context doesn't include
# api/, so it can't import api/database.py's copy; this is the worker's
# own resolution of the same file.
MIGRATIONS_PATH = Path(__file__).resolve().parent.parent / "migrations" / "001_init.sql"


DATABASE_URL = os.environ.get(
    "DATABASE_URL", "postgresql://postgres:postgres@localhost:5432/jobqueue"
)
# Railway (and some other providers) can hand out "postgres://" URLs;
# normalize to "postgresql://" for consistency with api/database.py, even
# though asyncpg itself already accepts either scheme.
if DATABASE_URL.startswith("postgres://"):
    DATABASE_URL = DATABASE_URL.replace("postgres://", "postgresql://", 1)

REDIS_URL = os.environ.get("REDIS_URL", "redis://localhost:6379")

QUEUE_KEY = "jobs:queue"

# Each worker owns one in-flight list: jobs:processing:<WORKER_ID>.
# WHY one list PER WORKER instead of one shared key: when a worker dies, we
# must requeue exactly the jobs IT was holding. A shared key can't tell the
# dead worker's jobs apart from the ones its live siblings are running.
PROCESSING_KEY_PREFIX = "jobs:processing:"

# Read from the environment so `docker-compose.yml`'s .env is the single
# place retry behavior is tuned, without editing code.
MAX_RETRIES = int(os.environ.get("MAX_RETRIES", "3"))
WORKER_TIMEOUT = int(os.environ.get("WORKER_TIMEOUT", "5"))

# Redis HASH {job_id: how many workers died while holding this job}.
CRASH_COUNT_KEY = "jobs:crash_count"

# A job whose worker has died this many times goes to the DLQ.
MAX_CRASHES = int(os.environ.get("MAX_CRASHES", "3"))


async def create_db_pool() -> asyncpg.Pool:
   
    return await asyncpg.create_pool(DATABASE_URL, min_size=1, max_size=5)


def create_redis_client() -> redis.Redis:

    return redis.from_url(REDIS_URL, decode_responses=True)


async def run_migrations(pool: asyncpg.Pool) -> None:
    """
    Apply migrations/001_init.sql — same purpose as api/database.py's copy
    (see its docstring): a managed Postgres like Railway's plugin never
    runs docker-compose's init-script bind mount, so nothing else creates
    the tables. Run here too because the worker service can start before
    or after the web service on Railway, and the worker touches the
    `jobs` table immediately (recover_worker, below) on its own boot.

    The migration's CREATE TABLE/INDEX IF NOT EXISTS makes this idempotent
    in the normal case; DuplicateTableError/DuplicateObjectError is only
    possible in the narrow window where both services run this at the
    exact same instant on a brand-new database, and is safe to ignore —
    it just means the other service's copy of this same statement won.
    """
    sql = MIGRATIONS_PATH.read_text()
    try:
        await pool.execute(sql)
    except (asyncpg.exceptions.DuplicateTableError, asyncpg.exceptions.DuplicateObjectError):
        pass


def get_worker_id() -> str:
    """
    This process's worker identity. "worker-solo" when WORKER_ID is not set
    (a single worker started by hand with `python -m worker.worker`).

    WHY A FUNCTION, NOT A MODULE CONSTANT: under Linux's 'fork' start method
    the supervisor has already imported this module before each child sets
    its own WORKER_ID, so a constant would freeze the supervisor's value and
    every worker would share one processing list.
    """
    return os.environ.get("WORKER_ID", "worker-solo")


def processing_key(worker_id: str) -> str:
    """Redis key of the list holding the jobs `worker_id` has in flight."""
    return f"{PROCESSING_KEY_PREFIX}{worker_id}"


def log_event(event: str, job_id: str, extra: str = "") -> None:

    worker_id = get_worker_id()
    timestamp = datetime.now(timezone.utc).isoformat()
    suffix = f" {extra}" if extra else ""
    print(f"[{timestamp}] [{worker_id}] {event} job_id={job_id}{suffix}", flush=True)


async def get_job(pool: asyncpg.Pool, job_id: str) -> Optional[asyncpg.Record]:
    """
    Fetch a job's current status by primary key.

    WHY THE WORKER NEEDS THIS (IDEMPOTENCY): between a job being LPUSHed
    and picked up, it's possible (in Phase 2, with multiple workers; even in
    Phase 1, if a job was manually re-pushed) for the SAME job_id to be
    read from the queue more than once. Before doing any work, the worker
    checks: has this job already been completed, or is it already running
    (picked up by a concurrent worker)? If so, skip it — this makes job
    execution idempotent instead of risking double-sending an email or
    double-processing a CSV.

    Primary-key lookup — O(1) via Postgres's automatic PK index.
    """
    return await pool.fetchrow(
        "SELECT id, status, retry_count FROM jobs WHERE id = $1",
        job_id,
    )


async def update_job_running(pool: asyncpg.Pool, job_id: str) -> None:

    await pool.execute(
        "UPDATE jobs SET status = 'running', started_at = $2 WHERE id = $1",
        job_id,
        datetime.now(timezone.utc).replace(tzinfo=None),
    )


async def update_job_completed(pool: asyncpg.Pool, job_id: str, result: dict) -> None:
    """
    Mark a job as 'completed', store its result, and stamp completed_at.

    result is stored as JSONB (handler-specific shape — e.g. CSV stats or
    a list of resized image paths). Clearing error_message back to NULL
    handles the case where this job previously failed a retry attempt
    (error_message was set) and then succeeded on a later attempt — we
    don't want a stale error message sitting on a job that ultimately
    succeeded.
    """
    await pool.execute(
        """
        UPDATE jobs
        SET status = 'completed',
            result = $2::jsonb,
            error_message = NULL,
            completed_at = $3
        WHERE id = $1
        """,
        job_id,
        json.dumps(result),
        datetime.now(timezone.utc).replace(tzinfo=None),
    )


async def update_job_retry(pool: asyncpg.Pool, job_id: str, retry_count: int, error_message: str) -> None:
    """
    Record a failed attempt that's about to be retried.

    Status goes back to 'pending' (not 'failed') because the job is being
    re-queued, not given up on — 'failed' is reserved for the terminal
    state after MAX_RETRIES is exhausted (see update_job_failed below).
    error_message is updated to the LATEST failure reason so anyone
    polling GET /jobs/{id} mid-retry can see why the most recent attempt
    failed, even though the job is still technically 'pending' another try.
    """
    await pool.execute(
        """
        UPDATE jobs
        SET status = 'pending',
            retry_count = $2,
            error_message = $3
        WHERE id = $1
        """,
        job_id,
        retry_count,
        error_message,
    )


async def update_job_failed(pool: asyncpg.Pool, job_id: str, error_message: str) -> None:
    """
    Mark a job as permanently 'failed' — MAX_RETRIES has been exhausted.
    This is a terminal state: the worker will never touch this job_id
    again unless a human manually re-submits it. completed_at is still
    stamped (even though the job didn't succeed) so callers can measure
    "how long did we spend before giving up" the same way they'd measure
    successful job duration.
    """
    await pool.execute(
        """
        UPDATE jobs
        SET status = 'failed',
            error_message = $2,
            completed_at = $3
        WHERE id = $1
        """,
        job_id,
        error_message,
        datetime.now(timezone.utc).replace(tzinfo=None),
    )


async def move_to_dlq(
    pool: asyncpg.Pool,
    job_id: str,
    job_type: str,
    payload: dict,
    error_log: list[str],
) -> None:
    """
    Insert a permanent record into dead_letter_queue for a job that
    exhausted all retries.

    WHY A SEPARATE TABLE (instead of just leaving status='failed' on the
    jobs row): the DLQ is meant for human triage — an operator scanning
    "what's broken and needs manual attention" shouldn't have to filter the
    entire jobs table by status. error_log captures the FULL history of
    every failure across all retry attempts (not just the final one),
    which is often much more diagnostic than a single error message alone
    (e.g. seeing the same "connection refused" three times in a row points
    at infrastructure, not the job's input data).
    """
    await pool.execute(
        """
        INSERT INTO dead_letter_queue
            (original_job_id, job_type, original_payload, error_log)
        VALUES ($1, $2, $3::jsonb, $4)
        """,
        job_id,
        job_type,
        json.dumps(payload),
        error_log,
    )


async def dead_letter_job(
    pool: asyncpg.Pool,
    job_id: str,
    job_type: str,
    payload: dict,
    error_log: list[str],
) -> None:
    """
    Give up on a job: add the DLQ record and mark it 'failed', atomically.

    WHY ONE TRANSACTION: if we died between the two writes, the job would be
    in the DLQ while its row still said 'running'. Recovery would run it
    again, and it would end up in the DLQ twice.
    """
    async with pool.acquire() as conn:
        async with conn.transaction():
            await move_to_dlq(conn, job_id, job_type, payload, error_log)
            await update_job_failed(conn, job_id, error_log[-1])


async def requeue_job(redis_client: redis.Redis, job_data: dict) -> None:
    """
    Push a job that failed (but has retries remaining) back onto the
    queue for another attempt.

    LPUSH = Left Push, same operation the API uses for brand-new job
    submissions (see api/redis_client.py::push_job). Using the same
    LPUSH/BLMOVE pair means retried jobs re-enter the exact same FIFO queue
    as new jobs — they don't jump ahead of jobs submitted before them,
    keeping worker behavior simple and predictable (no separate
    "priority" or "retry" queue to reason about in Phase 1).
    """
    await redis_client.lpush(QUEUE_KEY, json.dumps(job_data))


# ============================================================================
# PHASE 2: RELIABILITY PRIMITIVES
# ============================================================================

async def claim_job(pool: asyncpg.Pool, job_id: str) -> bool:
   
    # pool.acquire(): transactions need ALL their statements on the SAME
    # connection (a pool hands different statements to different
    # connections otherwise, and BEGIN on one connection does nothing for
    # a statement running on another).
    async with pool.acquire() as conn:
        async with conn.transaction():
            row = await conn.fetchrow(
                """
                SELECT id FROM jobs
                WHERE id = $1 AND status = 'pending'
                FOR UPDATE SKIP LOCKED
                """,
                job_id,
            )
            if row is None:
                # Either another worker holds the lock right now (SKIP
                # LOCKED returned nothing), or the job is past 'pending'.
                # Both mean the same thing for us: not ours, don't touch.
                return False

            # We hold the row lock — nobody else can claim between the
            # SELECT above and this UPDATE. Flip to 'running' and stamp
            # started_at (same write Phase 1's update_job_running did,
            # now protected by the lock).
            await conn.execute(
                "UPDATE jobs SET status = 'running', started_at = $2 WHERE id = $1",
                job_id,
                datetime.now(timezone.utc).replace(tzinfo=None),
            )
            return True
        # COMMIT happens here as the transaction context exits — this is
        # the instant the row lock releases and other workers see 'running'.


async def take_job(
    redis_client: redis.Redis, worker_id: str, timeout: int = WORKER_TIMEOUT
) -> Optional[str]:
    """
    Wait for the next job and move it into this worker's processing list.
    Returns the raw job JSON, or None if nothing arrived within `timeout`.

    WHY BLMOVE AND NOT BRPOP: BRPOP deletes the job from the queue and hands
    it to us over the network. If we die before recording it somewhere else,
    Redis no longer has it and the job is lost. BLMOVE does the pop and the
    push as ONE atomic step inside Redis, so at every instant the job is in
    exactly one list: jobs:queue or our processing list. There is no gap to
    crash in.

    RIGHT -> LEFT: producers LPUSH, so the oldest job is on the RIGHT.
    Taking from the RIGHT keeps the queue first-in, first-out.
    """
    return await redis_client.blmove(
        QUEUE_KEY, processing_key(worker_id), timeout, src="RIGHT", dest="LEFT"
    )


def parse_job(job_json: str) -> dict:
    """
    Decode a queue entry. Raises ValueError if it can never be processed:
    not JSON, not an object, or without a valid UUID in "id" (Postgres would
    reject the id, and no row could match it).
    """
    job_data = json.loads(job_json)  # JSONDecodeError is a ValueError
    if not isinstance(job_data, dict):
        raise ValueError("job is not a JSON object")
    uuid.UUID(str(job_data.get("id")))
    return job_data


async def clear_crash_count(redis_client: redis.Redis, job_id: str) -> None:
    """
    Forget a job's crashes once it is completed or in the DLQ. Keeps the hash
    from growing forever, and gives a manual DLQ retry a fresh start.
    """
    await redis_client.hdel(CRASH_COUNT_KEY, job_id)


async def release_job(redis_client: redis.Redis, worker_id: str, job_json: str) -> None:
    """
    Remove a job from this worker's processing list once we're done with it.

    LREM matches by VALUE, so `job_json` must be the exact string BLMOVE
    returned. Re-serializing the job dict would not match after a failed
    attempt, because the retry path changes retry_count and error_history.
    """
    await redis_client.lrem(processing_key(worker_id), 1, job_json)


async def recover_worker(pool: asyncpg.Pool, redis_client: redis.Redis, worker_id: str) -> int:
    """
    Put a DEAD worker's in-flight jobs back on the queue. Returns how many
    were requeued (not counting those sent to the DLQ).

    Only call this while `worker_id` is not running: at pool startup, or
    after the supervisor has seen the process die and before it respawns it.
    That is also why peeking at the list and then moving the entry is safe
    without a lock: the only process that writes to this list is gone.

    HOW EACH ENTRY IS HANDLED (Postgres is the source of truth):
      'running'  -> died mid-job. Reset to 'pending', then requeue.
      'pending'  -> died after BLMOVE but before claim_job(). Just requeue.
      'completed' / 'failed' -> died after finishing but before LREM. The
          work is done; requeueing would repeat its side effects. Drop it.
      no such row / malformed JSON -> nothing can run it. Log and drop.

    POISON JOBS: a job that kills its worker (segfault, out of memory) never
    reaches the retry path, so MAX_RETRIES can't stop it. Requeueing it
    without a limit would crash one worker after another forever. We count
    the crashes per job and move it to the DLQ at MAX_CRASHES.
    This counter is essential because worker.main() exits on ANY bookkeeping
    error: a deterministic one (say, a result Postgres always rejects) would
    otherwise be an endless crash -> recover -> crash loop.
    The count includes innocent interruptions such as a restart mid-job. We
    accept that: we can't tell them apart, completing the job resets the
    count, and a job in the DLQ can still be retried by hand.

    AT-LEAST-ONCE, NOT EXACTLY-ONCE: if the worker died between sending an
    email and update_job_completed(), the row still says 'running', so the
    job runs again and the email goes out twice. Handlers should therefore
    be idempotent. SQS standard queues make the same trade-off.
    """
    key = processing_key(worker_id)
    recovered = 0

    # Oldest entry first (RIGHT end). Every pass removes one entry, so the
    # loop ends. If this function itself crashes halfway, the entries not
    # yet handled are still in the list for the next attempt.
    while (job_json := await redis_client.lindex(key, -1)) is not None:
        try:
            job_data = parse_job(job_json)
        except ValueError as exc:
            log_event(
                "MALFORMED_JOB_DROPPED", "-",
                extra=f"owner={worker_id} error={exc!r} raw={job_json!r}",
            )
            await redis_client.lrem(key, -1, job_json)
            continue

        job_id = job_data["id"]
        row = await pool.fetchrow(
            "SELECT status, user_id, type, payload FROM jobs WHERE id = $1", job_id
        )
        status = row["status"] if row else None

        if status not in ("running", "pending"):
            log_event(
                "STALE_PROCESSING_ENTRY", job_id,
                extra=f"owner={worker_id} status={status}, dropped",
            )
            await clear_crash_count(redis_client, job_id)
            await redis_client.lrem(key, -1, job_json)
            continue

        # Read the count now but store it only together with the list change
        # below. If Postgres fails in between, the supervisor calls us again,
        # and the same crash must not be counted twice.
        crashes = int(await redis_client.hget(CRASH_COUNT_KEY, job_id) or 0) + 1

        if crashes >= MAX_CRASHES:
            error = f"worker died {crashes} times while holding this job (MAX_CRASHES={MAX_CRASHES})"
            await dead_letter_job(
                pool, job_id, row["type"], json.loads(row["payload"]),
                job_data.get("error_history", []) + [error],
            )
            # Postgres first here too: if we die now, the next recovery sees
            # 'failed' and just drops the entry.
            await clear_crash_count(redis_client, job_id)
            await redis_client.lrem(key, -1, job_json)
            log_event("POISON_JOB_TO_DLQ", job_id, extra=f"owner={worker_id} crashes={crashes}")
            await publish_status(
                redis_client,
                job_id=job_id,
                user_id=row["user_id"],
                status="dead",
                job_type=row["type"],
                error=error,
            )
            continue

        # ORDER MATTERS: Postgres FIRST, then Redis.
        # If we requeued first, a live worker could take the job while the
        # row still says 'running'. Its claim_job() would refuse it and it
        # would drop the entry; then our UPDATE would land, leaving a
        # 'pending' row with nothing in Redis to run it: a lost job.
        # This way round, a crash between the two steps leaves the job in
        # the processing list as 'pending', and the next recovery moves it.
        await pool.execute(
            "UPDATE jobs SET status = 'pending' WHERE id = $1 AND status = 'running'",
            job_id,
        )

        # LMOVE is atomic for the same reason as BLMOVE in take_job(), and
        # MULTI/EXEC makes the count and the move happen together or not at all.
        # It goes to the LEFT (back of the line) so that a job which kills
        # its worker every time can't jump ahead of all the healthy ones.
        async with redis_client.pipeline(transaction=True) as pipe:
            pipe.hset(CRASH_COUNT_KEY, job_id, crashes)
            pipe.lmove(key, QUEUE_KEY, src="RIGHT", dest="LEFT")
            await pipe.execute()
        log_event(
            "RECOVERED_JOB", job_id,
            extra=f"owner={worker_id} was={status} crashes={crashes}/{MAX_CRASHES}, requeued",
        )
        recovered += 1

    return recovered


# ============================================================================
# PHASE 3: REAL-TIME STATUS BROADCASTING
# ============================================================================


STATUS_CHANNEL = "jobs:updates"


async def publish_status(
    redis_client: redis.Redis,
    job_id: str,
    user_id: str,
    status: str,
    job_type: str,
    result: Optional[dict] = None,
    error: Optional[str] = None,
    retry_count: int = 0,
) -> None:
    
    message = {
        "job_id": job_id,
        "user_id": user_id,
        "type": job_type,
        "status": status,
        "result": result,
        "error": error,
        "retry_count": retry_count,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }

    await redis_client.publish(STATUS_CHANNEL,json.dumps(message))

