"""
tests/test_recovery.py
------------------
PURPOSE: Tests for the crash-safe hand-off: take_job (BLMOVE), release_job
         (LREM) and recover_worker (LMOVE back onto the queue).

Redis is fakeredis, which implements LMOVE/BLMOVE, so the real list commands
run. Postgres is a small in-memory stand-in that understands only the two
statements recover_worker sends. What this file can't prove is behavior when
a real process is killed; that needs a running stack.
"""

import json
import uuid

import fakeredis
import pytest

from worker import worker as worker_module
from worker.utils import (
    QUEUE_KEY,
    processing_key,
    recover_worker,
    release_job,
    take_job,
)


class FakePool:
    """Holds {job_id: status} and applies recover_worker's two statements."""

    def __init__(self, statuses=None):
        self.statuses = dict(statuses or {})

    async def fetchval(self, query, job_id):
        assert query.startswith("SELECT status FROM jobs")
        return self.statuses.get(job_id)

    async def execute(self, query, job_id):
        # The guard is part of the contract: without it, recovery could
        # overwrite a terminal status.
        assert "SET status = 'pending'" in query and "status = 'running'" in query
        if self.statuses.get(job_id) == "running":
            self.statuses[job_id] = "pending"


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

    class BrokenPool(FakePool):
        async def execute(self, query, job_id):
            raise ConnectionError("postgres down")

    with pytest.raises(ConnectionError):
        await recover_worker(BrokenPool({job_id: "running"}), redis_client, "worker-1")

    assert await redis_client.llen(QUEUE_KEY) == 0
    assert await redis_client.lrange(processing_key("worker-1"), 0, -1) == [job_json]


class StopLoop(BaseException):
    """Ends worker.main()'s infinite loop. Not an Exception, so the loop's
    own error handling doesn't swallow it."""


@pytest.mark.parametrize("raw", [make_job()[1], "{not json", "[]", "{}"])
async def test_worker_loop_always_releases_the_job(redis_client, monkeypatch, raw):
    """The processing list is emptied even when handling the job blows up."""
    await redis_client.lpush(QUEUE_KEY, raw)
    monkeypatch.setenv("WORKER_ID", "worker-1")
    held_during_processing = []

    async def exploding_process_job(job_data, pool, client):
        held_during_processing.extend(await client.lrange(processing_key("worker-1"), 0, -1))
        # What the retry path does; release must still match the original.
        job_data["retry_count"] = 1
        raise RuntimeError("boom")

    async def take_one_then_stop(client, worker_id):
        if await client.llen(QUEUE_KEY) == 0:
            raise StopLoop
        return await take_job(client, worker_id, timeout=1)

    class ClosablePool:
        async def close(self):
            pass

    async def fake_create_pool():
        return ClosablePool()

    monkeypatch.setattr(worker_module, "process_job", exploding_process_job)
    monkeypatch.setattr(worker_module, "take_job", take_one_then_stop)
    monkeypatch.setattr(worker_module, "create_db_pool", fake_create_pool)
    monkeypatch.setattr(worker_module, "create_redis_client", lambda: redis_client)

    with pytest.raises(StopLoop):
        await worker_module.main()

    if raw.startswith('{"id"'):
        assert held_during_processing == [raw]
    assert await redis_client.llen(processing_key("worker-1")) == 0
