"""
crash_test.py
------------------
Reliability test: submit N jobs, kill workers while jobs are in flight, and
verify that after everything drains, completed+failed == submitted with
zero jobs permanently stuck.

Each worker keeps the job it is running in its own Redis list,
jobs:processing:<WORKER_ID>. worker/utils.py::recover_worker puts a dead
worker's jobs back on the queue, and it runs in two situations. This test
injects one kind of kill for each:

  --worker-kills  kill -9 on ONE worker process. The supervisor
                  (worker_pool.py) stays up, notices the death, and runs
                  recover_worker for that worker before respawning it.
  --kills         docker kill on the whole container. The supervisor dies
                  too, so recovery runs for every worker at next startup.

A job whose worker dies MAX_CRASHES times goes to the DLQ on purpose and is
counted under Failed, not lost. That is unlikely here, because a recovered
job goes to the back of the queue.

Usage (from the repo root, with the stack running):
    python scripts/crash_test.py --n 500 --worker-kills 2 --kills 2
"""

import argparse
import asyncio
import json
import re
import subprocess
import time

import aiohttp

BASE_URL = "http://localhost:8000"
JOB_TYPE = "process_csv"
PAYLOAD = {"file_path": "uploads/data.csv"}
WORKER_CONTAINER = "jobqueue_worker"

# Log events that show recovery happening (worker_pool.py / worker/utils.py).
RECOVERY_EVENTS = (
    "WORKER_DIED", "WORKER_FATAL", "RECOVERED_JOB", "STALE_PROCESSING_ENTRY",
    "POISON_JOB_TO_DLQ", "WORKER_RECOVERY_DONE", "WORKER_RECOVERY_FAILED",
    "STARTUP_RECOVERY_DONE",
)

# Runs INSIDE the worker container; arguments are "worker-1=<pid>" pairs.
#
# WHY IT LOOKS FOR A BUSY WORKER: killing an idle worker proves nothing,
# since there is no job to recover. So it watches the per-worker lists and
# kills a worker as soon as its list is not empty. It runs in the container
# because the check and the kill must be close together: jobs finish in
# milliseconds, and a `docker exec` round trip in between is far slower.
# If no worker gets a job within 5s (queue already drained), it kills any.
KILL_BUSY_WORKER = """
import os, random, sys, time
import redis

def alive(pid):
    try:
        with open(f"/proc/{pid}/stat") as f:
            return f.read().rsplit(")", 1)[1].split()[0] != "Z"
    except OSError:
        return False

workers = [arg.split("=") for arg in sys.argv[1:]]
client = redis.from_url(os.environ["REDIS_URL"])
deadline = time.monotonic() + 5
while True:
    candidates = [(name, pid) for name, pid in workers if alive(pid)]
    if not candidates:
        sys.exit("no live worker process")
    random.shuffle(candidates)
    busy = [w for w in candidates if client.llen("jobs:processing:" + w[0])]
    if busy or time.monotonic() > deadline:
        name, pid = (busy or candidates)[0]
        os.kill(int(pid), 9)
        state = "holding a job" if busy else "idle"
        print(f"{name} (pid {pid}, {state})")
        break
    time.sleep(0.002)
"""


async def submit_one(session: aiohttp.ClientSession, i: int, sem: asyncio.Semaphore) -> str:
    async with sem:
        body = {"user_id": f"crash-{i}", "type": JOB_TYPE, "payload": PAYLOAD}
        async with session.post(f"{BASE_URL}/jobs", json=body) as resp:
            if resp.status != 201:
                text = await resp.text()
                raise RuntimeError(f"submit failed ({resp.status}): {text}")
            data = await resp.json()
            return data["job_id"]


async def submit_all(n: int, concurrency: int) -> list[str]:
    sem = asyncio.Semaphore(concurrency)
    async with aiohttp.ClientSession() as session:
        return list(await asyncio.gather(*[submit_one(session, i, sem) for i in range(n)]))


async def get_stats(session: aiohttp.ClientSession) -> dict:
    async with session.get(f"{BASE_URL}/admin/stats") as resp:
        return await resp.json()


async def fetch_job(session: aiohttp.ClientSession, job_id: str, sem: asyncio.Semaphore) -> dict:
    async with sem:
        async with session.get(f"{BASE_URL}/jobs/{job_id}") as resp:
            return await resp.json()


async def fetch_all_jobs(job_ids: list[str], concurrency: int = 50) -> list[dict]:
    sem = asyncio.Semaphore(concurrency)
    async with aiohttp.ClientSession() as session:
        return await asyncio.gather(*[fetch_job(session, jid, sem) for jid in job_ids])


def container_status(container: str) -> str:
    result = subprocess.run(
        ["docker", "inspect", container, "--format", "{{.State.Status}}"],
        capture_output=True, text=True,
    )
    return result.stdout.strip()


def docker_kill_and_restart(container: str) -> None:
    """
    docker kill (SIGKILL, simulating a hard worker crash), then explicitly
    bring the container back via docker-compose.

    NOTE: docker-compose.yml declares `restart: unless-stopped` on the
    worker service, which *should* auto-restart the container after any
    non-user-initiated exit. In practice, on this local Docker Desktop /
    Windows setup, that policy did not trigger within ~15s of observation
    (RestartCount stayed 0). Rather than silently wait indefinitely, we
    restart it explicitly here — the same outcome any real orchestrator
    (Docker Swarm, Kubernetes, systemd) would produce automatically. This
    does not touch the application's own crash-recovery logic
    (worker/utils.py::recover_worker, run for every worker at pool
    startup) — that still runs exactly as it would on a genuine
    auto-restart.
    """
    print(f"  >>> docker kill {container}")
    subprocess.run(["docker", "kill", container], check=True, capture_output=True)

    for _ in range(20):
        time.sleep(0.5)
        if container_status(container) != "running":
            break

    print(f"  >>> restarting {container} (explicit, since restart-policy did not auto-trigger locally)")
    subprocess.run(["docker-compose", "up", "-d", "worker"], check=True, capture_output=True)
    for _ in range(30):
        if container_status(container) == "running":
            return
        time.sleep(0.5)
    raise RuntimeError(f"{container} did not come back after restart")


def docker_logs(container: str, *options: str) -> str:
    result = subprocess.run(
        ["docker", "logs", *options, container],
        capture_output=True, text=True, encoding="utf-8", errors="replace",
    )
    return result.stdout + result.stderr


def recovery_logs_tail(container: str, since_seconds: int, n: int) -> str:
    """
    The last `n` recovery-related log lines of this run. Filtered, because
    workers log several lines per job: the recoveries happen early on and
    would have scrolled out of a plain `docker logs --tail` by the end.
    """
    lines = docker_logs(container, "--since", f"{since_seconds}s").splitlines()
    return "\n".join([line for line in lines if any(e in line for e in RECOVERY_EVENTS)][-n:])


def worker_pids(container: str) -> dict[str, str]:
    """
    {"worker-1": "<pid inside the container>"} for the current pool, read
    from the supervisor's WORKER_SPAWNED log lines. Only lines after the last
    POOL_STARTING count: pids from before a container restart are reused.
    """
    current_run = docker_logs(container).rpartition("POOL_STARTING")[2]
    # A respawned worker appears twice; dict() keeps the latest pid.
    return dict(re.findall(r"WORKER_SPAWNED .*name=(\S+) pid=(\d+)", current_run))


def kill_one_worker(container: str) -> None:
    """
    SIGKILL one worker process and leave the supervisor running. Bringing
    the worker back is the supervisor's job, so nothing is restarted here.
    """
    # Retried because right after a container restart the pool may not have
    # spawned its workers yet.
    for _ in range(20):
        pids = worker_pids(container)
        if pids:
            result = subprocess.run(
                ["docker", "exec", container, "python", "-c", KILL_BUSY_WORKER,
                 *(f"{name}={pid}" for name, pid in pids.items())],
                capture_output=True, text=True,
            )
            if result.returncode == 0:
                print(f"  >>> kill -9 {result.stdout.strip()}")
                return
        time.sleep(0.5)
    raise RuntimeError(f"no worker process to kill in {container}")


async def kill_sequence(
    worker_kills: int, kills: int, initial_delay: float, between_delay: float
) -> int:
    """
    Fire `worker_kills` single-process kills, then `kills`
    docker-kill-then-restart cycles, back to back (not on a fixed wall-clock
    schedule) — runs CONCURRENTLY with job submission so kills land while
    jobs are still actively flowing through the system, regardless of how
    fast this particular batch happens to drain.

    Process kills go first because the pool is already warm then. Just after
    a container restart, workers are still importing and hold no jobs.
    """
    await asyncio.sleep(initial_delay)
    done = 0
    for _ in range(worker_kills):
        await asyncio.to_thread(kill_one_worker, WORKER_CONTAINER)
        done += 1
        await asyncio.sleep(between_delay)
    for _ in range(kills):
        await asyncio.to_thread(docker_kill_and_restart, WORKER_CONTAINER)
        done += 1
        await asyncio.sleep(between_delay)
    return done


async def monitor_drain(n_target: int, poll_interval: float, timeout: float) -> float:
    """
    Poll /admin/stats until the queue is fully drained. Returns elapsed seconds.

    active_jobs is the combined length of all jobs:processing:* lists, so
    active == 0 also proves that no dead worker's list was left unrecovered.
    """
    start = time.monotonic()
    async with aiohttp.ClientSession() as session:
        while True:
            stats = await get_stats(session)
            by_status = stats["jobs_by_status"]
            done = by_status.get("completed", 0) + by_status.get("failed", 0)
            elapsed = time.monotonic() - start
            print(
                f"  [{elapsed:6.1f}s] queue_depth={stats['queue_depth']:4d} "
                f"active={stats['active_jobs']:3d} completed={by_status.get('completed',0):4d} "
                f"failed={by_status.get('failed',0):3d} pending={by_status.get('pending',0):4d} "
                f"running={by_status.get('running',0):3d}"
            )

            if stats["queue_depth"] == 0 and stats["active_jobs"] == 0 and done >= n_target:
                return elapsed

            if elapsed > timeout:
                raise TimeoutError(f"drain did not complete within {timeout}s")

            await asyncio.sleep(poll_interval)


async def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--n", type=int, default=500)
    parser.add_argument("--concurrency", type=int, default=50)
    parser.add_argument("--kills", type=int, default=2, help="number of docker kills (whole container) to inject")
    parser.add_argument("--worker-kills", type=int, default=2, help="number of single worker processes to kill -9")
    parser.add_argument("--kill-delay", type=float, default=1.5, help="seconds between kills")
    parser.add_argument("--timeout", type=float, default=180.0)
    args = parser.parse_args()

    total_kills = args.worker_kills + args.kills
    run_start = time.monotonic()

    async with aiohttp.ClientSession() as session:
        baseline = await get_stats(session)
    baseline_done = baseline["jobs_by_status"].get("completed", 0) + baseline["jobs_by_status"].get("failed", 0)

    print(f"=== Crash-recovery test: n={args.n} kills={total_kills} ===")
    print(f"Submitting {args.n} jobs while injecting {args.worker_kills} worker-process and {args.kills} worker-container kill(s) concurrently...")

    submit_task = asyncio.create_task(submit_all(args.n, args.concurrency))
    kill_task = asyncio.create_task(kill_sequence(
        args.worker_kills, args.kills, initial_delay=0.3, between_delay=args.kill_delay
    ))

    job_ids, kills_done = await asyncio.gather(submit_task, kill_task)
    print(f"Submitted {len(job_ids)} jobs. Kills injected: {kills_done}.")

    print("Monitoring drain until queue empties...")
    elapsed = await monitor_drain(
        n_target=baseline_done + args.n,
        poll_interval=0.3,
        timeout=args.timeout,
    )
    print(f"Drained in {elapsed:.2f}s.")

    print("Fetching final status of every submitted job...")
    jobs = await fetch_all_jobs(job_ids, concurrency=args.concurrency)
    completed = [j for j in jobs if j["status"] == "completed"]
    failed = [j for j in jobs if j["status"] == "failed"]
    stuck = [j for j in jobs if j["status"] not in ("completed", "failed")]

    print()
    print("=== CRASH-RECOVERY RESULTS ===")
    print(f"Submitted:  {len(job_ids)}")
    print(f"Completed:  {len(completed)}")
    print(f"Failed:     {len(failed)}")
    print(f"Stuck (pending/running, never resolved): {len(stuck)}")
    print(f"Jobs lost:  {len(job_ids) - len(completed) - len(failed)}")
    if stuck:
        print("Stuck job ids:", [j["job_id"] for j in stuck])

    print("\nWorker container logs (tail, should show RECOVERED_JOB / WORKER_RECOVERY_DONE / STARTUP_RECOVERY_DONE):")
    since_seconds = int(time.monotonic() - run_start) + 1
    print(recovery_logs_tail(WORKER_CONTAINER, since_seconds, 60))

    result = {
        "n": args.n,
        "kills_injected": kills_done,
        "completed": len(completed),
        "failed": len(failed),
        "stuck": len(stuck),
        "lost": len(job_ids) - len(completed) - len(failed),
    }
    import os
    out_dir = os.environ.get("LOADTEST_OUT_DIR", ".")
    with open(os.path.join(out_dir, "crash_test_result.json"), "w") as f:
        json.dump(result, f, indent=2)


if __name__ == "__main__":
    asyncio.run(main())
