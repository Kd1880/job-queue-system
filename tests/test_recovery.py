"""
tests/test_recovery.py
------------------
PURPOSE: Tests for the crash-safe hand-off: take_job (BLMOVE), release_job
         (LREM) and recover_worker (LMOVE back onto the queue).

Redis is fakeredis, which implements LMOVE/BLMOVE, so the real list commands
run. Postgres is a small in-memory stand-in (FakePool). What this file can't prove is behavior when
a real process is killed; that needs a running stack.
"""

import contextlib
import json
import re
import uuid

import fakeredis
import pytest
from redis.asyncio.client import Pipeline

from worker import worker as worker_module
from worker.utils import (
    CRASH_COUNT_KEY,
    MAX_CRASHES,
    QUEUE_KEY,
    processing_key,
    recover_worker,
    release_job,
    requeue_job,
    take_job,
)


class FakePool:
    """
    Holds {job_id: status}, plus DLQ rows. Applies the statements the worker
    and recover_worker send. `fail_on` makes the first statement containing
    that text raise, as if Postgres went away at that moment.
    """

    def __init__(self, statuses=None, fail_on=None):
        self.statuses = dict(statuses or {})
        self.dlq = []
        self.fail_on = fail_on

    def _maybe_fail(self, query):
        if self.fail_on and self.fail_on in query:
            raise ConnectionError("postgres down")

    # A pool and a connection offer the same query methods, so this object
    # plays both. Rollback is not simulated.
    @contextlib.asynccontextmanager
    async def acquire(self):
        yield self

    @contextlib.asynccontextmanager
    async def transaction(self):
        yield

    async def close(self):
        pass

    async def fetchrow(self, query, job_id):
        self._maybe_fail(query)
        status = self.statuses.get(job_id)
        if "FOR UPDATE SKIP LOCKED" in query:  # claim_job
            return {"id": job_id} if status == "pending" else None
        if status is None:
            return None
        return {"status": status, "user_id": "u1", "type": "process_csv", "payload": "{}"}

    async def execute(self, query, job_id, *args):
        self._maybe_fail(query)
        if "INSERT INTO dead_letter_queue" in query:
            self.dlq.append((job_id, args[-1]))
            return
        new_status = re.search(r"SET status = '(\w+)'", query).group(1)
        # Recovery's guard: only a 'running' row may be reset.
        if "AND status = 'running'" in query and self.statuses.get(job_id) != "running":
            return
        self.statuses[job_id] = new_status


def make_job(**extra):
    job_id = str(uuid.uuid4())
    return job_id, json.dumps({"id": job_id, "type": "process_csv", "payload": {}, **extra})


@pytest.fixture
async def redis_client():
    client = fakeredis.FakeAsyncRedis(decode_responses=True)
    yield client
    await client.aclose()


async def test_take_job_moves_oldest_job_into_own_processing_list(redis_client):
    _, first = make_job()
    _, second = make_job()
    await redis_client.lpush(QUEUE_KEY, first)
    await redis_client.lpush(QUEUE_KEY, second)

    assert await take_job(redis_client, "worker-1", timeout=1) == first

    assert await redis_client.lrange(QUEUE_KEY, 0, -1) == [second]
    assert await redis_client.lrange(processing_key("worker-1"), 0, -1) == [first]


async def test_release_job_removes_only_that_job(redis_client):
    _, mine = make_job()
    _, other = make_job()
    await redis_client.lpush(processing_key("worker-1"), mine, other)

    await release_job(redis_client, "worker-1", mine)

    assert await redis_client.lrange(processing_key("worker-1"), 0, -1) == [other]


@pytest.mark.parametrize("status", ["running", "pending"])
async def test_recover_requeues_unfinished_job(redis_client, status):
    job_id, job_json = make_job(retry_count=2)
    await redis_client.lpush(processing_key("worker-1"), job_json)
    pool = FakePool({job_id: status})

    assert await recover_worker(pool, redis_client, "worker-1") == 1

    assert pool.statuses[job_id] == "pending"
    # Same string, so retry_count and error_history survive the crash.
    assert await redis_client.lrange(QUEUE_KEY, 0, -1) == [job_json]
    assert await redis_client.llen(processing_key("worker-1")) == 0


@pytest.mark.parametrize("status", ["completed", "failed", None])
async def test_recover_drops_finished_or_unknown_job(redis_client, status):
    job_id, job_json = make_job()
    await redis_client.lpush(processing_key("worker-1"), job_json)
    pool = FakePool({job_id: status} if status else {})

    assert await recover_worker(pool, redis_client, "worker-1") == 0

    assert pool.statuses.get(job_id) == status
    assert await redis_client.llen(QUEUE_KEY) == 0
    assert await redis_client.llen(processing_key("worker-1")) == 0


@pytest.mark.parametrize("raw", ["{not json", "[]", "{}", "null", '{"id": 5}', '{"id": "not-a-uuid"}'])
async def test_recover_drops_malformed_entry_and_continues(redis_client, capsys, raw):
    job_id, job_json = make_job()
    # The malformed entry is the oldest (RIGHT), so it is handled first.
    await redis_client.rpush(processing_key("worker-1"), job_json, raw)

    assert await recover_worker(FakePool({job_id: "running"}), redis_client, "worker-1") == 1

    assert await redis_client.lrange(QUEUE_KEY, 0, -1) == [job_json]
    assert await redis_client.llen(processing_key("worker-1")) == 0
    assert "MALFORMED_JOB_DROPPED" in capsys.readouterr().out


async def test_recover_leaves_live_workers_alone(redis_client):
    job_id, job_json = make_job()
    await redis_client.lpush(processing_key("worker-2"), job_json)
    pool = FakePool({job_id: "running"})

    assert await recover_worker(pool, redis_client, "worker-1") == 0

    assert pool.statuses[job_id] == "running"
    assert await redis_client.lrange(processing_key("worker-2"), 0, -1) == [job_json]


async def test_recover_updates_postgres_before_redis(redis_client):
    """If Postgres fails, the job must still be in the processing list."""
    job_id, job_json = make_job()
    await redis_client.lpush(processing_key("worker-1"), job_json)

    pool = FakePool({job_id: "running"}, fail_on="SET status = 'pending'")

    # Twice, as the supervisor would on its next ticks.
    for _ in range(2):
        with pytest.raises(ConnectionError):
            await recover_worker(pool, redis_client, "worker-1")

    assert await redis_client.llen(QUEUE_KEY) == 0
    assert await redis_client.lrange(processing_key("worker-1"), 0, -1) == [job_json]
    # One crash must not be counted once per recovery attempt.
    assert await redis_client.hget(CRASH_COUNT_KEY, job_id) is None


async def test_poison_job_goes_to_dlq_after_max_crashes(redis_client):
    job_id, job_json = make_job(error_history=["earlier failure"])
    pool = FakePool({job_id: "running"})

    for crash in range(1, MAX_CRASHES):
        await redis_client.lpush(processing_key("worker-1"), job_json)
        assert await recover_worker(pool, redis_client, "worker-1") == 1
        assert await redis_client.hget(CRASH_COUNT_KEY, job_id) == str(crash)
        # Another worker takes it and dies too.
        assert await redis_client.rpop(QUEUE_KEY) == job_json
        pool.statuses[job_id] = "running"

    await redis_client.lpush(processing_key("worker-1"), job_json)
    assert await recover_worker(pool, redis_client, "worker-1") == 0

    assert pool.statuses[job_id] == "failed"
    [(dlq_id, error_log)] = pool.dlq
    assert dlq_id == job_id
    assert error_log[0] == "earlier failure" and "worker died" in error_log[1]
    assert await redis_client.llen(QUEUE_KEY) == 0
    assert await redis_client.llen(processing_key("worker-1")) == 0
    # Cleared, so a manual retry from the DLQ starts from zero.
    assert await redis_client.hget(CRASH_COUNT_KEY, job_id) is None


async def test_requeue_swaps_the_original_for_the_retry(redis_client, monkeypatch):
    monkeypatch.setenv("WORKER_ID", "worker-1")
    _, original = make_job(retry_count=0)
    await redis_client.lpush(processing_key("worker-1"), original)
    retry = {**json.loads(original), "retry_count": 1}

    await requeue_job(redis_client, retry, original)

    assert await redis_client.lrange(QUEUE_KEY, 0, -1) == [json.dumps(retry)]
    assert await redis_client.llen(processing_key("worker-1")) == 0


async def test_requeue_is_all_or_nothing(redis_client, monkeypatch):
    """
    Dying before EXEC must leave only the original, never both copies: two
    copies could run at the same time after recovery.
    """
    monkeypatch.setenv("WORKER_ID", "worker-1")
    _, original = make_job(retry_count=0)
    await redis_client.lpush(processing_key("worker-1"), original)

    async def die(self, raise_on_error=True):
        raise ConnectionError("died before EXEC")

    monkeypatch.setattr(Pipeline, "execute", die)
    with pytest.raises(ConnectionError):
        await requeue_job(redis_client, {**json.loads(original), "retry_count": 1}, original)

    assert await redis_client.llen(QUEUE_KEY) == 0
    assert await redis_client.lrange(processing_key("worker-1"), 0, -1) == [original]


class StopLoop(BaseException):
    """Ends worker.main()'s infinite loop. Not an Exception, so the loop's
    own error handling doesn't swallow it."""


@pytest.fixture
def run_worker(redis_client, monkeypatch):
    """Run the real worker.main() on what is queued, until the queue is empty."""

    async def run(pool, handler):
        async def take_or_stop(client, worker_id):
            if await client.llen(QUEUE_KEY) == 0:
                raise StopLoop
            return await take_job(client, worker_id, timeout=1)

        async def fake_create_pool():
            return pool

        async def no_sleep(seconds):
            pass

        async def keep_open():
            pass

        monkeypatch.setenv("WORKER_ID", "worker-1")
        monkeypatch.setitem(worker_module.JOB_HANDLERS, "process_csv", handler)
        monkeypatch.setattr(worker_module, "take_job", take_or_stop)
        monkeypatch.setattr(worker_module, "create_db_pool", fake_create_pool)
        monkeypatch.setattr(worker_module, "create_redis_client", lambda: redis_client)
        monkeypatch.setattr(worker_module.asyncio, "sleep", no_sleep)
        # The test still needs the client after main() has closed it.
        monkeypatch.setattr(redis_client, "aclose", keep_open)
        try:
            await worker_module.main()
        finally:
            monkeypatch.undo()

    return run


async def ok_handler(payload):
    return {"ok": True}


async def failing_handler(payload):
    raise RuntimeError("boom")


@pytest.mark.parametrize(
    "fail_on, handler, row_status",
    [
        pytest.param("FOR UPDATE SKIP LOCKED", ok_handler, "pending", id="claim_job"),
        pytest.param("SET status = 'pending'", failing_handler, "running", id="update_job_retry"),
        pytest.param("SET status = 'completed'", ok_handler, "running", id="update_job_completed"),
    ],
)
async def test_bookkeeping_error_exits_and_keeps_the_job(
    redis_client, run_worker, capsys, fail_on, handler, row_status
):
    job_id, job_json = make_job()
    await redis_client.lpush(QUEUE_KEY, job_json)
    pool = FakePool({job_id: "pending"}, fail_on=fail_on)

    with pytest.raises(SystemExit) as exit_info:
        await run_worker(pool, handler)

    assert exit_info.value.code == 1
    assert "WORKER_FATAL" in capsys.readouterr().out
    assert pool.statuses[job_id] == row_status
    assert await redis_client.llen(QUEUE_KEY) == 0
    assert await redis_client.lrange(processing_key("worker-1"), 0, -1) == [job_json]

    # Once Postgres is back, the supervisor's recovery makes it runnable.
    pool.fail_on = None
    assert await recover_worker(pool, redis_client, "worker-1") == 1
    assert pool.statuses[job_id] == "pending"
    assert await redis_client.lrange(QUEUE_KEY, 0, -1) == [job_json]


@pytest.mark.parametrize(
    "start_status, handler, end_status, dlq_rows",
    [
        pytest.param("pending", ok_handler, "completed", 0, id="completed"),
        pytest.param("completed", ok_handler, "completed", 0, id="claim-lost"),
        # Fails, is requeued for each retry, then lands in the DLQ.
        pytest.param("pending", failing_handler, "failed", 1, id="retries-then-dlq"),
    ],
)
async def test_clean_outcome_releases_the_job(
    redis_client, run_worker, start_status, handler, end_status, dlq_rows
):
    job_id, job_json = make_job()
    await redis_client.lpush(QUEUE_KEY, job_json)
    pool = FakePool({job_id: start_status})

    with pytest.raises(StopLoop):
        await run_worker(pool, handler)

    assert pool.statuses[job_id] == end_status
    assert len(pool.dlq) == dlq_rows
    assert await redis_client.llen(processing_key("worker-1")) == 0


@pytest.mark.parametrize("raw", ["{not json", "[]", "{}", '{"id": "not-a-uuid"}'])
async def test_malformed_job_is_released_and_worker_continues(redis_client, run_worker, raw):
    job_id, good = make_job()
    await redis_client.lpush(QUEUE_KEY, raw)
    await redis_client.lpush(QUEUE_KEY, good)
    pool = FakePool({job_id: "pending"})

    with pytest.raises(StopLoop):
        await run_worker(pool, ok_handler)

    assert pool.statuses[job_id] == "completed"
    assert await redis_client.llen(processing_key("worker-1")) == 0
