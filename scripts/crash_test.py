"""
crash_test.py
------------------
Reliability test: submit N jobs, then kill the worker container one or
more times while jobs are in flight (simulating a worker crash), and
verify that after everything drains, completed+failed == submitted with
zero jobs permanently stuck — i.e. the crash-recovery sweep
(worker/utils.py::recover_stuck_jobs, run at worker_pool.py startup)
requeued every orphaned in-flight job.

Usage:
    python crash_test.py --n 500 --kills 2
"""

import argparse
import asyncio
import json
import subprocess
import time

import aiohttp

BASE_URL = "http://localhost:8000"
JOB_TYPE = "process_csv"
PAYLOAD = {"file_path": "uploads/data.csv"}
WORKER_CONTAINER = "jobqueue_worker"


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
    does not touch the application's own crash-recovery logic (the
    startup sweep in worker/utils.py::recover_stuck_jobs) — that still
    runs exactly as it would on a genuine auto-restart.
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


def docker_logs_tail(container: str, n: int = 10) -> str:
    result = subprocess.run(
        ["docker", "logs", "--tail", str(n), container], capture_output=True, text=True
    )
    return result.stdout + result.stderr


async def kill_sequence(kills: int, initial_delay: float, between_delay: float) -> int:
    """
    Fire `kills` docker-kill-then-restart cycles, back to back (not on a
    fixed wall-clock schedule) — runs CONCURRENTLY with job submission so
    kills land while jobs are still actively flowing through the system,
    regardless of how fast this particular batch happens to drain.
    """
    await asyncio.sleep(initial_delay)
    done = 0
    for _ in range(kills):
        await asyncio.to_thread(docker_kill_and_restart, WORKER_CONTAINER)
        done += 1
        await asyncio.sleep(between_delay)
    return done


async def monitor_drain(n_target: int, poll_interval: float, timeout: float) -> float:
    """Poll /admin/stats until the queue is fully drained. Returns elapsed seconds."""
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
    parser.add_argument("--kills", type=int, default=2, help="number of docker kills to inject")
    parser.add_argument("--kill-delay", type=float, default=1.5, help="seconds between kills")
    parser.add_argument("--timeout", type=float, default=180.0)
    args = parser.parse_args()

    async with aiohttp.ClientSession() as session:
        baseline = await get_stats(session)
    baseline_done = baseline["jobs_by_status"].get("completed", 0) + baseline["jobs_by_status"].get("failed", 0)

    print(f"=== Crash-recovery test: n={args.n} kills={args.kills} ===")
    print(f"Submitting {args.n} jobs while injecting {args.kills} worker-container kill(s) concurrently...")

    submit_task = asyncio.create_task(submit_all(args.n, args.concurrency))
    kill_task = asyncio.create_task(kill_sequence(args.kills, initial_delay=0.3, between_delay=args.kill_delay))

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

    print("\nWorker container logs (tail, should show RECOVERED_STUCK_JOB / STARTUP_RECOVERY_DONE):")
    print(docker_logs_tail(WORKER_CONTAINER, 60))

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
