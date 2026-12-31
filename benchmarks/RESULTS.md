# Benchmark and crash-test results

Measured on 2026-12-29 on a laptop that was also in normal use, so treat these
as indicative, not as the system's limits.

## Environment

| | |
|---|---|
| CPU | Intel Core i5-1235U (10 cores, 12 threads); Docker engine sees 12 CPUs |
| RAM | 19.7 GB host; Docker engine has 9.6 GiB |
| Host OS | Windows 11 Home 10.0.26300, Docker Desktop (engine 29.3.1, WSL2) |
| Python | 3.11.18 in the containers, 3.13.2 for the benchmark client |
| Datastores | Postgres 15.18, Redis 7.4.9 |
| Code | commit 619d0c9 (plus uncommitted edits to scripts/, not to the app) |
| Job type | `process_csv` on `uploads/data.csv` (541 bytes) |
| Background load | about 50% host CPU and 0.55 GB free RAM, sampled between the two sweeps |

## Results

500 jobs per run, 50 concurrent submissions. Median of 3 runs.

| Workers | Median jobs/sec | Speed-up vs 1 worker | p50 ms | p95 ms | Worker CPU % | Postgres CPU % |
|---:|---:|---:|---:|---:|---:|---:|
| 1 | 38.1 | 1.00x | 6089 | 11492 | 25 | 13 |
| 2 | 81.7 | 2.14x | 2519 | 4923 | 47 | 20 |
| 3 | 109.8 | 2.88x | 1821 | 3163 | 67 | 25 |
| 4 | 115.4 | 3.03x | 1354 | 2548 | 101 | 33 |
| 6 | 122.0 | 3.20x | 1194 | 1765 | 141 | 44 |

- 100% CPU is one full core, so the ceiling is 1200%. CPU is the average over
  the whole run, from each container's cgroup counters.
- Latency is `created_at` to `completed_at`. All 500 jobs arrive almost at
  once, so it is mostly time spent waiting in the queue.
- Run-to-run spread is large at 6 workers (106 to 162 jobs/sec), so the
  differences between 3, 4 and 6 workers are within the noise.

## Raw runs

### Sweep 2 (used for the table above)

Run in rounds (1, 2, 3, 4, 6 workers, repeated three times) so that slow
periods on the host affect every worker count. The worker container was
recreated before every run.

| Workers | Run | Jobs/sec | p50 ms | p95 ms | Submit s | Span s | Completed | CPU % api / worker / postgres / redis |
|---:|---:|---:|---:|---:|---:|---:|---:|---|
| 1 | 1 | 39.21 | 6089 | 11107 | 1.18 | 12.75 | 500 | 15.5 / 24.5 / 10.5 / 4.7 |
| 1 | 2 | 38.08 | 5712 | 11492 | 1.15 | 13.13 | 500 | 18.3 / 25.7 / 12.8 / 6.2 |
| 1 | 3 | 33.75 | 7257 | 13194 | 1.03 | 14.81 | 500 | 15.1 / 24.7 / 13.0 / 5.5 |
| 2 | 1 | 85.58 | 2428 | 4665 | 1.03 | 5.84 | 500 | 21.7 / 46.7 / 18.5 / 6.9 |
| 2 | 2 | 59.59 | 3424 | 6987 | 1.17 | 8.39 | 500 | 25.5 / 52.9 / 20.2 / 9.1 |
| 2 | 3 | 81.66 | 2519 | 4923 | 1.06 | 6.12 | 500 | 28.7 / 42.9 / 21.7 / 7.0 |
| 3 | 1 | 113.29 | 1821 | 2944 | 1.43 | 4.41 | 500 | 41.5 / 61.2 / 24.9 / 8.8 |
| 3 | 2 | 109.78 | 1661 | 3163 | 1.34 | 4.55 | 500 | 29.1 / 67.3 / 23.5 / 8.8 |
| 3 | 3 | 90.52 | 2272 | 3578 | 1.85 | 5.52 | 500 | 35.6 / 75.4 / 27.6 / 10.1 |
| 4 | 1 | 123.42 | 1176 | 2548 | 1.35 | 4.05 | 500 | 34.2 / 88.4 / 29.9 / 10.6 |
| 4 | 2 | 115.38 | 1354 | 2525 | 1.76 | 4.33 | 500 | 38.8 / 101.1 / 39.9 / 11.8 |
| 4 | 3 | 89.39 | 2297 | 3685 | 1.98 | 5.59 | 500 | 39.0 / 106.5 / 32.6 / 12.1 |
| 6 | 1 | 122.02 | 1194 | 1765 | 2.42 | 4.10 | 500 | 49.3 / 143.8 / 43.5 / 14.1 |
| 6 | 2 | 106.34 | 1596 | 2103 | 2.66 | 4.70 | 500 | 52.8 / 141.3 / 45.0 / 13.9 |
| 6 | 3 | 161.56 | 767 | 1143 | 1.84 | 3.09 | 500 | 43.8 / 130.6 / 38.5 / 12.0 |

One `docker stats --no-stream` sample per worker count, during run 2:

| Workers | api | worker | postgres | redis |
|---:|---:|---:|---:|---:|
| 1 | 11.36% | 26.42% | 7.31% | 4.84% |
| 2 | 14.78% | 63.24% | 17.91% | 8.78% |
| 3 | 14.71% | 97.11% | 25.08% | 12.20% |
| 4 | 38.82% | 154.75% | 40.60% | 16.07% |
| 6 | 32.55% | 230.83% | 55.12% | 20.27% |

### Sweep 1 (not used)

Three runs in a row per worker count. The host was slower during the 1- and
2-worker runs: see the submit times, which do not depend on the worker count.
That made 1 worker look too slow and inflated every speed-up, so the sweep was
repeated.

| Workers | Run | Jobs/sec | p50 ms | p95 ms | Submit s | Span s | Completed |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 1 | 20.70 | 11321 | 20359 | 3.24 | 24.15 | 500 |
| 1 | 2 | 20.80 | 11828 | 20132 | 2.92 | 24.03 | 500 |
| 1 | 3 | 21.93 | 11754 | 18829 | 2.93 | 22.80 | 500 |
| 2 | 1 | 31.43 | 7030 | 11022 | 4.58 | 15.91 | 500 |
| 2 | 2 | 33.04 | 6433 | 10420 | 4.49 | 15.13 | 500 |
| 2 | 3 | 35.19 | 6151 | 10110 | 3.97 | 14.21 | 500 |
| 3 | 1 | 101.21 | 1872 | 3204 | 1.70 | 4.94 | 500 |
| 3 | 2 | 117.60 | 1623 | 3071 | 1.13 | 4.25 | 500 |
| 3 | 3 | 116.61 | 1674 | 2959 | 1.29 | 4.29 | 500 |
| 4 | 1 | 149.15 | 1267 | 2146 | 1.23 | 3.35 | 500 |
| 4 | 2 | 150.42 | 1128 | 1975 | 1.33 | 3.32 | 500 |
| 4 | 3 | 142.92 | 1394 | 2231 | 1.27 | 3.50 | 500 |
| 6 | 1 | 187.98 | 746 | 1062 | 1.69 | 2.66 | 500 |
| 6 | 2 | 192.01 | 700 | 1145 | 1.50 | 2.60 | 500 |
| 6 | 3 | 188.36 | 701 | 991 | 1.74 | 2.65 | 500 |

## Where the time goes (1 worker)

Averages per job, from the worker's log timestamps in sweep 2:

| Step | ms |
|---|---:|
| Picked up -> claimed in Postgres | 3.0 |
| Claimed -> completed (publish, handler, save result) | 22.6 |
| Completed -> next job picked up (publish, LREM, BLMOVE) | 1.4 |
| **Total** | **27.1** |

The handler was also timed alone, inside the worker container:

| Parallel processes | On the shared Windows folder (as used here), ms | On container disk, ms |
|---:|---:|---:|
| 1 | 18.0 | 2.6 |
| 2 | 15.4 | 2.8 |
| 3 | 14.6 | 2.9 |
| 4 | 16.9 | 3.5 |
| 6 | 19.0 | 4.6 |

So about 18 of the 27 ms is the handler, and most of that is Docker Desktop's
Windows file sharing rather than CSV processing.

## Crash test

3 workers, 500 jobs, 5 `kill -9` on single worker processes and 1 `docker kill`
on the whole container. All 5 process kills hit a worker that was holding a job.

| Check | Result |
|---|---:|
| Submitted | 500 |
| Completed | 500 |
| Failed | 0 |
| Stuck (pending/running) | 0 |
| Lost | 0 |
| Started more than once | 3 |
| Handler result saved more than once | 0 |
| Running on two workers at the same time | 0 |

The last three rows come from the worker logs. Each of the 3 re-runs started
only after the first worker was dead and its job had been recovered.

Command: `python scripts/crash_test.py --n 500 --worker-kills 5 --kills 1 --kill-delay 0.2`
