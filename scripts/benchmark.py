"""
load_test.py
------------------
Benchmark harness for the local docker-compose Job Queue System.

Submits N `process_csv` jobs (each with a unique user_id, to dodge the
5/min-per-user rate limiter), waits for the queue to fully drain (via
GET /admin/stats), then fetches every job's created_at/completed_at from
GET /jobs/{id} to compute end-to-end throughput and latency percentiles.

Usage:
    python load_test.py --n 500 --concurrency 50 --label "workers=3"
"""

import argparse
import asyncio
import statistics
import time
from datetime import datetime

import aiohttp

BASE_URL = "http://localhost:8000"
JOB_TYPE = "process_csv"
PAYLOAD = {"file_path": "uploads/data.csv"}


async def submit_one(session: aiohttp.ClientSession, i: int, sem: asyncio.Semaphore) -> str:
    async with sem:
        body = {"user_id": f"bench-{i}", "type": JOB_TYPE, "payload": PAYLOAD}
        async with session.post(f"{BASE_URL}/jobs", json=body) as resp:
            if resp.status != 201:
                text = await resp.text()
                raise RuntimeError(f"submit failed ({resp.status}): {text}")
            data = await resp.json()
            return data["job_id"]


async def submit_all(n: int, concurrency: int) -> tuple[list[str], float]:
    sem = asyncio.Semaphore(concurrency)
    async with aiohttp.ClientSession() as session:
        start = time.monotonic()
        job_ids = await asyncio.gather(*[submit_one(session, i, sem) for i in range(n)])
        submit_elapsed = time.monotonic() - start
    return list(job_ids), submit_elapsed


async def get_stats(session: aiohttp.ClientSession) -> dict:
    async with session.get(f"{BASE_URL}/admin/stats") as resp:
        return await resp.json()


async def wait_for_drain(n: int, poll_interval: float = 1.0, timeout: float = 600.0) -> float:
    """Poll /admin/stats until queue_depth==0 and active_jobs==0 and
    completed+failed >= n. Returns elapsed seconds since this call started."""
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
            if stats["queue_depth"] == 0 and stats["active_jobs"] == 0 and done >= n:
                return elapsed
            if elapsed > timeout:
                raise TimeoutError(f"drain did not complete within {timeout}s")
            await asyncio.sleep(poll_interval)


async def fetch_job(session: aiohttp.ClientSession, job_id: str, sem: asyncio.Semaphore) -> dict:
    async with sem:
        async with session.get(f"{BASE_URL}/jobs/{job_id}") as resp:
            return await resp.json()


async def fetch_all_jobs(job_ids: list[str], concurrency: int = 50) -> list[dict]:
    sem = asyncio.Semaphore(concurrency)
    async with aiohttp.ClientSession() as session:
        return await asyncio.gather(*[fetch_job(session, jid, sem) for jid in job_ids])


def parse_ts(ts: str) -> datetime:
    return datetime.fromisoformat(ts)


def percentile(data: list[float], pct: float) -> float:
    if not data:
        return float("nan")
    data_sorted = sorted(data)
    k = (len(data_sorted) - 1) * (pct / 100)
    f = int(k)
    c = min(f + 1, len(data_sorted) - 1)
    if f == c:
        return data_sorted[f]
    return data_sorted[f] + (data_sorted[c] - data_sorted[f]) * (k - f)


async def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--n", type=int, default=500, help="number of jobs to submit")
    parser.add_argument("--concurrency", type=int, default=50, help="max concurrent HTTP requests")
    parser.add_argument("--label", type=str, default="", help="label for this run, e.g. workers=3")
    parser.add_argument("--timeout", type=float, default=600.0, help="max seconds to wait for drain")
    args = parser.parse_args()

    print(f"=== Load test: n={args.n} concurrency={args.concurrency} label={args.label!r} ===")

    # Baseline: how many jobs already exist in terminal states before this run
    # (so wait_for_drain's "done >= n" check works against THIS run's jobs).
    async with aiohttp.ClientSession() as session:
        baseline = await get_stats(session)
    baseline_done = baseline["jobs_by_status"].get("completed", 0) + baseline["jobs_by_status"].get("failed", 0)

    print(f"Submitting {args.n} jobs...")
    job_ids, submit_elapsed = await submit_all(args.n, args.concurrency)
    print(f"Submitted {len(job_ids)} jobs in {submit_elapsed:.2f}s ({len(job_ids)/submit_elapsed:.1f} submits/sec)")

    print("Waiting for queue to drain...")
    drain_start = time.monotonic()

    async def wait_target(n_target: int, timeout: float) -> float:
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
                await asyncio.sleep(1.0)

    drain_elapsed = await wait_target(baseline_done + args.n, args.timeout)
    total_wall = time.monotonic() - drain_start

    print(f"Drained in {drain_elapsed:.2f}s. Fetching job details for latency stats...")
    jobs = await fetch_all_jobs(job_ids, concurrency=args.concurrency)

    completed = [j for j in jobs if j["status"] == "completed"]
    failed = [j for j in jobs if j["status"] == "failed"]
    other = [j for j in jobs if j["status"] not in ("completed", "failed")]

    latencies_ms = []
    created_times = []
    completed_times = []
    for j in completed:
        created = parse_ts(j["created_at"])
        done_at = parse_ts(j["completed_at"])
        latencies_ms.append((done_at - created).total_seconds() * 1000)
        created_times.append(created)
        completed_times.append(done_at)

    # TRUE end-to-end throughput: from the first job's created_at to the
    # last job's completed_at, as ONE continuous span — NOT
    # submit_elapsed + drain_elapsed summed, which double-counts the
    # overlap (workers start draining the queue while submission is still
    # in flight, so those two phases run concurrently, not back-to-back).
    if created_times and completed_times:
        span_seconds = (max(completed_times) - min(created_times)).total_seconds()
        throughput = len(completed) / span_seconds if span_seconds > 0 else float("nan")
    else:
        span_seconds = float("nan")
        throughput = float("nan")

    print()
    print(f"=== RESULTS ({args.label}) ===")
    print(f"Submitted:        {len(job_ids)}")
    print(f"Completed:        {len(completed)}")
    print(f"Failed:           {len(failed)}")
    print(f"Other/unfinished: {len(other)}")
    print(f"Submit time:      {submit_elapsed:.2f}s")
    print(f"Drain time (post-submit tail): {drain_elapsed:.2f}s")
    print(f"True end-to-end span (first created_at -> last completed_at): {span_seconds:.2f}s")
    print(f"Throughput:       {throughput:.2f} jobs/sec")
    if latencies_ms:
        print(f"Latency p50:      {percentile(latencies_ms, 50):.1f} ms")
        print(f"Latency p95:      {percentile(latencies_ms, 95):.1f} ms")
        print(f"Latency max:      {max(latencies_ms):.1f} ms")
        print(f"Latency mean:     {statistics.mean(latencies_ms):.1f} ms")

    import json as _json
    import os as _os
    _out_dir = _os.environ.get("LOADTEST_OUT_DIR", ".")
    with open(_os.path.join(_out_dir, f"loadtest_{args.label.replace('=','_') or 'run'}.json"), "w") as f:
        _json.dump(
            {
                "label": args.label,
                "n": args.n,
                "completed": len(completed),
                "failed": len(failed),
                "submit_elapsed": submit_elapsed,
                "drain_elapsed": drain_elapsed,
                "span_seconds": span_seconds,
                "throughput": throughput,
                "p50_ms": percentile(latencies_ms, 50) if latencies_ms else None,
                "p95_ms": percentile(latencies_ms, 95) if latencies_ms else None,
                "max_ms": max(latencies_ms) if latencies_ms else None,
                "mean_ms": statistics.mean(latencies_ms) if latencies_ms else None,
            },
            f,
            indent=2,
        )


if __name__ == "__main__":
    asyncio.run(main())
