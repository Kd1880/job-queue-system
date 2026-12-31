"""
api/redis_client.py
------------------
PURPOSE: Owns the API's queue operations in Redis: pushing new jobs onto
         "jobs:queue" and reporting queue depth and active jobs.

HOW IT FITS IN THE SYSTEM:
  Postgres (api/database.py) is the source of truth for every job. Redis is
  the hand-off: a job waits in "jobs:queue" until a worker's BLMOVE moves it
  into that worker's own processing list (see worker/utils.py::take_job).
  If Redis loses the list, the rows stay 'pending' in Postgres with nothing
  to run them. There is no sweep for that yet (see the README's limits).

WHY A REDIS LIST (not a Redis Stream or Pub/Sub):
  A LIST with LPUSH/BLMOVE gives first-in, first-out order plus a record of
  who holds each job, which is all one worker pool needs. Streams (consumer
  groups, explicit ACKs) would be the next step for several worker hosts.
  Pub/Sub alone would drop any job sent while no worker is listening.
"""

import os

import redis.asyncio as redis

# The single Redis key every job is pushed to and popped from. Named with a
# "jobs:" prefix as a light namespacing convention — if this system grows
# additional Redis-backed features later (e.g. a "jobs:dlq_notify" pubsub
# channel), keys stay easy to tell apart with `redis-cli KEYS "jobs:*"`.
QUEUE_KEY = "jobs:queue"

# Same pattern as DATABASE_URL in api/database.py: read once from the
# environment injected by docker-compose's env_file (.env), shared
# identically by the api and worker containers.
REDIS_URL = os.environ.get("REDIS_URL", "redis://localhost:6379")


def create_redis_client() -> redis.Redis:
    """
    Create the async Redis client used for the lifetime of the app.

    redis.asyncio (the official async client bundled in redis-py 5.x)
    manages its own internal connection pool, so — unlike asyncpg, where we
    explicitly configure pool size — a single client instance is already
    safe to share across every concurrent FastAPI request handler.

    decode_responses=True means every value we get back from Redis is a
    Python str (not raw bytes), so callers don't need to manually
    .decode('utf-8') the job JSON on every read.
    """
    return redis.from_url(REDIS_URL, decode_responses=True)


async def close_redis_client(client: redis.Redis) -> None:
    """Close the underlying connection pool on app shutdown."""
    await client.aclose()


async def push_job(client: redis.Redis, job_json: str) -> None:
    """
    Push a newly submitted job onto the queue.

    LPUSH = Left Push -> adds `job_json` to the LEFT end of the Redis list.
    The worker consumes with BLMOVE (see worker/utils.py::take_job), which
    takes from the RIGHT end. Pairing LPUSH (producer) with a right-end pop
    on the same list gives strict FIFO order: the first job LPUSHed is the
    first job taken, i.e. "first submitted, first processed".

    WHAT IF THIS FAILS: the caller (api/routes/jobs.py) has already
    committed the Postgres row with status='pending' before calling this.
    If LPUSH raises (e.g. Redis is briefly unreachable), that row is now
    stuck at 'pending' with no corresponding queue entry — visible via
    GET /jobs/{id} as a job that never progresses, which is the safer
    failure mode compared to a phantom queue entry with no DB record.
    """
    await client.lpush(QUEUE_KEY, job_json)


async def get_queue_depth(client: redis.Redis) -> int:
    """
    Report how many jobs are currently waiting in the queue (not yet
    popped by a worker). Used by GET /admin/stats.

    LLEN = List Length -> O(1) in Redis (the list tracks its own length,
    no need to walk every element), so calling this on every stats request
    is cheap even as the queue grows.
    """
    return await client.llen(QUEUE_KEY)


async def get_active_job_count(client: redis.Redis) -> int:
    """
    Count the jobs workers are holding right now. Used by GET /admin/stats.

    Each worker has its own list (jobs:processing:<WORKER_ID>), so this adds
    up their lengths. SCAN rather than KEYS because KEYS blocks Redis, and
    therefore every worker, while it walks the whole keyspace.
    """
    total = 0
    async for key in client.scan_iter(match="jobs:processing:*"):
        total += await client.llen(key)
    return total
