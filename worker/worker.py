
import asyncio
import random

from worker.job_handlers import JOB_HANDLERS
from worker.utils import (
    MAX_RETRIES,
    QUEUE_KEY,
    WORKER_TIMEOUT,
    claim_job,
    clear_crash_count,
    create_db_pool,
    create_redis_client,
    dead_letter_job,
    get_worker_id,
    log_event,
    parse_job,
    publish_status,
    recover_worker,
    release_job,
    requeue_job,
    take_job,
    update_job_completed,
    update_job_retry,
)


async def execute_job(job_data: dict):
   
    handler = JOB_HANDLERS[job_data["type"]]

    if asyncio.iscoroutinefunction(handler):
        return await handler(job_data["payload"])
    else:
        
        return await asyncio.to_thread(handler, job_data["payload"])


async def process_job(job_data: dict, job_json: str, pool, redis_client) -> None:
    
    job_id = job_data["id"]

   
    if not await claim_job(pool, job_id):
        log_event("SKIPPED", job_id, extra="claim lost or job not pending")
        return


    log_event("STARTED", job_id, extra=f"type={job_data['type']}")

  

    
    await publish_status(
        redis_client,
        job_id=job_id,
        user_id=job_data.get("user_id"),
        status="running", 
        job_type=job_data["type"],
    )

   
    # STEP 3: EXECUTE. Only the handler runs inside this try. An error here
    # means "this job failed", so it gets a retry or the DLQ. An error in our
    # own Postgres/Redis calls (above or below) means "we don't know what
    # state this job is in" and must reach main(), which handles it as fatal.
    try:
        result = await execute_job(job_data)
    except Exception as exc:
        await handle_failed_attempt(job_data, job_json, exc, pool, redis_client)
        return

    await update_job_completed(pool, job_id, result)
    log_event("COMPLETED", job_id, extra=f"result={result}")
    await clear_crash_count(redis_client, job_id)

    await publish_status(
        redis_client,
        job_id=job_id,
        user_id=job_data.get("user_id"),
        status="completed",
        job_type=job_data["type"],
        result=result,
    )


async def handle_failed_attempt(
    job_data: dict, job_json: str, exc: Exception, pool, redis_client
) -> None:
    """The handler raised: schedule a retry, or give up and use the DLQ."""
    job_id = job_data["id"]
    error_message = str(exc)

    retry_count = job_data.get("retry_count", 0)


    error_history = job_data.get("error_history", [])
    error_history.append(error_message)

    if retry_count < MAX_RETRIES:

        # RETRY PATH: exponential backoff, then re-queue.

        # Exponential backoff WITH JITTER: (2^retry_count) + random(0,1).

        # WHY exponential (not a fixed delay): if the failure is a
        # temporarily overloaded downstream system, retrying
        # immediately just hammers it again; growing the delay on
        # each successive failure (1s, 2s, 4s) gives it room to
        # recover instead of piling on harder.
        #
        # WHY jitter — THE THUNDERING HERD PROBLEM: imagine Gmail
        # blips for 2 seconds and 500 email jobs fail in the same
        # instant. With PURE exponential backoff they all share the
        # same schedule, so all 500 retry at exactly t+1s — a
        # synchronized stampede that knocks the recovering service
        # straight back over, fails together again, stampedes again
        # at t+2s, forever. The failures stay perfectly correlated.
        # Adding random.uniform(0, 1) desynchronizes them: 500
        # retries smear across a full second instead of landing on
        # one millisecond. AWS's architecture blog ("Exponential
        # Backoff and Jitter") made this the industry-standard retry
        # recipe — every AWS SDK ships it by default.
        wait_seconds = (2 ** retry_count) + random.uniform(0, 1)
        log_event(
            "RETRY_SCHEDULED",
            job_id,
            extra=f"attempt={retry_count + 1}/{MAX_RETRIES} wait={wait_seconds:.2f}s error={error_message}",
        )


        await asyncio.sleep(wait_seconds)


        job_data["retry_count"] = retry_count + 1
        job_data["error_history"] = error_history

        # Postgres before Redis (same write-order rule as recover_worker
        # and the API's original insert): if this were reversed, another
        # worker could pop the requeued job and call claim_job() while the
        # row still shows the previous attempt's 'running' status, get
        # skipped, and the job would be lost from the queue forever while
        # Postgres eventually flips to 'pending' with nothing left to run it.
        await update_job_retry(pool, job_id, retry_count + 1, error_message)

        # Tell the dashboard this attempt failed and a retry is coming.
        # Published BEFORE the requeue: once the job is back on the queue,
        # another worker may start it, and its "running" must come after this.
        await publish_status(
            redis_client,
            job_id=job_id,
            user_id=job_data.get("user_id"),
            status="failed",
            job_type=job_data["type"],
            error=error_message,
            retry_count=retry_count+1,
        )

        await requeue_job(redis_client, job_data, job_json)

    else:

        # DEAD LETTER PATH: MAX_RETRIES exhausted, give up.


        await dead_letter_job(pool, job_id, job_data["type"], job_data["payload"], error_history)
        await clear_crash_count(redis_client, job_id)

        log_event(
            "MOVED_TO_DLQ",
            job_id,
            extra=f"attempts={retry_count + 1} final_error={error_message}",
        )

        await publish_status(
            redis_client,
            job_id=job_id,
            user_id=job_data.get("user_id"),
            status="dead",
            job_type=job_data["type"],
            error=error_message,
        )


async def main() -> None:
    """
    The worker's entry point: set up connections, then loop forever
    pulling and processing jobs.
    """
    worker_id = get_worker_id()
    log_event("WORKER_STARTING", "-")

    pool = await create_db_pool()
    redis_client = create_redis_client()

    log_event("WORKER_READY", "-", extra=f"queue={QUEUE_KEY} max_retries={MAX_RETRIES} poll_timeout={WORKER_TIMEOUT}s")

    try:
      
        while True:
         
            job_json = await take_job(redis_client, worker_id)

            if job_json is None:
                continue

            try:
                job_data = parse_job(job_json)
            except ValueError as exc:
                log_event("MALFORMED_JOB_DROPPED", "-", extra=f"error={exc} raw={job_json!r}")
                await release_job(redis_client, worker_id, job_json)
                continue

            job_id = job_data["id"]
            log_event("PICKED_UP", job_id, extra=f"type={job_data.get('type')}")

            # RELEASE ONLY AFTER A KNOWN, CLEAN OUTCOME.
            # process_job() returning normally means the job is completed,
            # requeued for retry, in the DLQ, or was never ours (claim lost).
            #
            # Any exception means our bookkeeping broke, e.g. Postgres went
            # away in claim_job() or update_job_completed(). The row may
            # still say 'running'. Releasing the job then (as a `finally`
            # would) erases the only record that it needs attention, and it
            # stays stuck forever. So we keep it in our processing list and
            # exit non-zero: to the supervisor this looks like any other
            # crash, and recover_worker() puts the job back.
            #
            # WHY EXIT instead of carrying on: recovery only runs for a dead
            # worker. A live one would hold the entry until the next restart.
            try:
                await process_job(job_data, job_json, pool, redis_client)
            except Exception as exc:
                log_event("WORKER_FATAL", job_id, extra=f"error={exc!r}, job kept for recovery")
                raise SystemExit(1) from exc

            # A no-op after a retry: requeue_job() already removed the entry.
            await release_job(redis_client, worker_id, job_json)
    finally:
        await close_connections(pool, redis_client)


async def close_connections(pool, redis_client) -> None:
    """
    Close both clients, but never hang and never raise.

    WHY THE TIMEOUT: we may be here because Postgres stopped responding. If
    closing the pool blocked, this process would stay alive holding a job,
    and the supervisor only recovers jobs from workers that have exited.
    """
    for name, close in (("postgres", pool.close), ("redis", redis_client.aclose)):
        try:
            await asyncio.wait_for(close(), timeout=5)
        except Exception as exc:
            log_event("CLOSE_FAILED", "-", extra=f"connection={name} error={exc!r}")


async def run_solo() -> None:
    """
    `python -m worker.worker`: one worker with no supervisor.

    Nobody else will recover this worker's list, so it does so itself before
    taking new work. After a WORKER_FATAL exit, that means on
    the next start. Pool workers skip this: worker_pool.py has already
    recovered their list before spawning them.
    """
    pool = await create_db_pool()
    redis_client = create_redis_client()
    try:
        await recover_worker(pool, redis_client, get_worker_id())
    finally:
        await pool.close()
        await redis_client.aclose()
    await main()


if __name__ == "__main__":
    asyncio.run(run_solo())
