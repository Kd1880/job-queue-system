# Distributed Job Queue System

A crash-tolerant background job queue built with FastAPI, Redis, PostgreSQL and a supervised pool of Python worker processes.

Clients submit a job over HTTP and get an ID back immediately; a separate worker process does the work later. Delivery is **at-least-once**: a job whose worker dies is detected, put back on the queue and run again, and a job that keeps failing or keeps crashing workers ends up in a dead letter queue (DLQ) instead of being lost. A built-in dashboard shows queue activity and updates live over WebSocket. The API can export traces and metrics to SigNoz through OpenTelemetry.

## Highlights

- **Atomic hand-off and per-worker recovery.** `BLMOVE` moves each job from the queue into the worker's own processing list in one step, so there is no moment when a crash can lose it.
- **Two layers of protection against double execution.** Redis gives each queue entry to one worker, and Postgres (`SELECT ... FOR UPDATE SKIP LOCKED`) lets only one worker claim the row.
- **Retries with exponential backoff and jitter**, so jobs that failed together do not all retry together.
- **Dead letter queue** with the full error history, plus endpoints to retry or discard each job.
- **Poison-job detection.** A job that kills its worker `MAX_CRASHES` times goes to the DLQ instead of crashing workers forever.
- **Live updates.** Workers publish status changes to Redis Pub/Sub, and the API forwards them to the dashboard over WebSocket, with REST polling as a fallback.
- **Observability.** Optional OpenTelemetry auto-instrumentation of FastAPI, asyncpg and Redis, exported to SigNoz.

## Architecture

```mermaid
flowchart LR
    Browser["Browser<br/>dashboard / API client"]
    API["FastAPI<br/>REST + WebSocket"]
    PG[("PostgreSQL<br/>jobs, dead_letter_queue")]
    SigNoz["SigNoz<br/>(optional)"]

    subgraph Redis
        Queue["jobs:queue<br/>LIST"]
        Proc["jobs:processing:worker-N<br/>one LIST per worker"]
        Crash["jobs:crash_count<br/>HASH"]
        PubSub["jobs:updates<br/>Pub/Sub"]
    end

    subgraph Pool["Worker container"]
        Sup["Supervisor"]
        W["Worker processes<br/>1..WORKER_COUNT"]
    end

    Browser -->|"HTTP"| API
    API -->|"1. INSERT pending"| PG
    API -->|"2. LPUSH"| Queue
    Queue -->|"3. BLMOVE"| Proc
    Proc --> W
    W -->|"claim, save result"| PG
    W -->|"publish status"| PubSub
    PubSub --> API
    API -.->|"WebSocket push"| Browser
    Sup -->|"spawn, respawn"| W
    Sup -->|"recover dead worker's jobs"| Proc
    Sup -->|"count crashes"| Crash
    API -.->|"traces, metrics"| SigNoz
```

| Component | Role |
|---|---|
| FastAPI (`api/`) | Validates and rate-limits submissions, serves job status, admin endpoints, the dashboard and WebSockets |
| PostgreSQL | Source of truth for every job's state, result and error; also stores the DLQ |
| Redis | Job queue, per-worker processing lists, crash counters, rate-limit counters and Pub/Sub |
| Supervisor (`worker/worker_pool.py`) | Starts the workers, detects dead ones, recovers their jobs, then respawns them |
| Workers (`worker/worker.py`) | Separate OS processes that take, claim, run and finish jobs |
| SigNoz | Optional destination for the API's traces and metrics |

## Job lifecycle

```mermaid
stateDiagram-v2
    [*] --> pending: POST /jobs
    pending --> running: worker claims the row
    running --> completed: handler succeeds
    running --> pending: handler fails, retries left
    running --> pending: worker died, job recovered
    running --> failed: retries used up
    running --> failed: MAX_CRASHES reached
    failed --> pending: manual retry from the DLQ
    completed --> [*]
    failed --> [*]: record kept in the DLQ
```

1. `POST /jobs` checks the rate limit and validates the payload against the job type.
2. The API inserts the row as `pending` in Postgres, then pushes the job to `jobs:queue` and returns the job ID.
3. A worker takes the oldest job with `BLMOVE`, which places it in that worker's processing list.
4. The worker claims the row (`pending` to `running`). If the row is locked or no longer `pending`, it skips the job.
5. The handler runs. On success, the result is saved and the row becomes `completed`.
6. If the handler raises, the worker waits `2^n` seconds plus up to 1 second of jitter, then requeues the job. After `MAX_RETRIES` retries it goes to the DLQ and the row becomes `failed`.
7. Each status change is published to Redis Pub/Sub and forwarded to that user's WebSocket connections.
8. Only after a clean outcome does the worker remove the job from its processing list.

## Reliability guarantees

**At-least-once delivery.** Once a job is in Redis, it stays in the queue or in a worker's processing list until its outcome is saved. A job can run more than once after a crash, so handlers should be idempotent.

**No concurrent double execution within one supervisor.** A job is recovered only after its worker process is confirmed dead, and a retry is requeued in the same Redis transaction that clears the worker's own copy. This holds only for a single worker replica; see [known limitations](#known-limitations-and-roadmap).

| Event | What happens |
|---|---|
| Worker process crashes | The supervisor checks once per second. It requeues the dead worker's job, then respawns the worker. |
| Whole container dies | On the next start, the jobs in every pool worker's list are recovered before any worker is spawned. |
| Database error mid-job | The worker does not guess the job's state. It logs `WORKER_FATAL`, keeps the job in its list and exits with a non-zero code, so the job is recovered like any other crash. |
| Database still down during recovery | The supervisor retries every second and does not respawn that worker until recovery succeeds. |
| Poison job | Each worker death is counted per job. At `MAX_CRASHES`, the job moves to the DLQ. |
| Malformed queue entry | Logged and dropped, because no worker could ever run it. |

## Results

Measured on 2026-12-29 on a laptop (Intel Core i5-1235U, Windows 11, Docker Desktop with 12 CPUs). Each run is 500 `process_csv` jobs; values are the median of 3 runs.

| Workers | Jobs/sec | Speed-up | p50 (ms) | p95 (ms) |
|---:|---:|---:|---:|---:|
| 1 | 38.1 | 1.00x | 6089 | 11492 |
| 2 | 81.7 | 2.14x | 2519 | 4923 |
| 3 | 109.8 | 2.88x | 1821 | 3163 |
| 4 | 115.4 | 3.03x | 1354 | 2548 |
| 6 | 122.0 | 3.20x | 1194 | 1765 |

The laptop was in normal use and runs varied a lot (106 to 162 jobs/sec at 6 workers), so the differences between 3, 4 and 6 workers are within the noise. Latency is mostly queue waiting time, because all 500 jobs arrive almost at once.

**Crash test:** 3 workers, 500 jobs, 5 `kill -9` on worker processes and 1 `docker kill` on the container.

| Submitted | Completed | Failed | Stuck or lost | Started more than once | On two workers at once |
|---:|---:|---:|---:|---:|---:|
| 500 | 500 | 0 | 0 | 3 | 0 |

Raw runs, CPU usage and method: [benchmarks/RESULTS.md](benchmarks/RESULTS.md).

## Quickstart

Requires Docker with Docker Compose.

```bash
cp .env.example .env
docker compose up --build
```

Submit a job that uses the bundled sample file:

```bash
curl -X POST http://localhost:8000/jobs \
  -H "Content-Type: application/json" \
  -d '{"user_id": "demo", "type": "process_csv", "payload": {"file_path": "uploads/sample.csv"}}'

curl http://localhost:8000/jobs/<job_id>
```

Then open:

- Dashboard: http://localhost:8000/dashboard
- Interactive API docs: http://localhost:8000/docs

**Optional: OpenTelemetry.** Put your SigNoz ingestion key in `.env` as `OTEL_EXPORTER_OTLP_HEADERS`, then start with the override file. It targets SigNoz Cloud's India region and raises the rate limit to 1000 per minute.

```bash
docker compose -f docker-compose.yml -f docker-compose.otel.yml up --build
```

## API reference

| Method | Path | Purpose |
|---|---|---|
| POST | `/jobs` | Submit a job (201; 422 if invalid, 429 if rate-limited) |
| GET | `/jobs/{job_id}` | Get one job's status, result and error |
| GET | `/jobs?user_id=` | List a user's jobs; optional `status`, `limit` (max 100), `offset` |
| GET | `/admin/stats` | Queue depth, active jobs, counts by status, DLQ size |
| GET | `/admin/queue-history` | Jobs per minute over the last hour |
| GET | `/admin/dlq` | List dead-lettered jobs with their error history |
| POST | `/admin/dlq/{job_id}/retry` | Requeue a dead-lettered job |
| DELETE | `/admin/dlq/{job_id}` | Discard a DLQ record |
| WS | `/ws/{user_id}` | Live status updates for one user |
| GET | `/dashboard` | Dashboard page |
| GET | `/` | Liveness check |

There is no authentication; `user_id` is a free-text identifier.

## Job types

| Type | What it does | Payload fields |
|---|---|---|
| `send_email` | Sends a **real** email over SMTP | `to`, `subject`, `body`, `html_body`? |
| `process_csv` | Removes duplicate rows and summarises a CSV | `file_path` |
| `data_pipeline` | Validates, cleans and transforms a file, with stats and a 0-100 quality score | `file_path`, `operations`, `expected_columns`?, `drop_duplicates`?, `handle_nulls`?, `output_format`? |
| `resize_image` | Resizes an image to several sizes, keeping its aspect ratio | `image_path`, `sizes` |
| `image_processor` | Resizes, compresses and converts an image, makes a thumbnail, reads EXIF | `image_path`, `operations`, `resize_dimensions`?, `convert_to`?, `quality`?, `generate_thumbnail`?, `thumbnail_size`? |

`?` marks optional fields. Schemas are in [api/models.py](api/models.py).

## Configuration

Set in `.env`, copied from [.env.example](.env.example). `.env` is gitignored. After a change, recreate the affected container, for example `docker compose up -d --force-recreate worker`.

| Variable | Default | Purpose |
|---|---|---|
| `DATABASE_URL` | local Compose Postgres | Postgres connection string |
| `REDIS_URL` | `redis://redis:6379` | Redis connection string |
| `WORKER_COUNT` | `3` | Worker processes in the pool |
| `WORKER_TIMEOUT` | `5` | Seconds a worker waits for a job before checking again |
| `MAX_RETRIES` | `3` | Retries after a handler error before the DLQ |
| `MAX_CRASHES` | `3` | Worker deaths on one job before the DLQ |
| `RATE_LIMIT_PER_MINUTE` | `5` | Submissions allowed per user per minute |
| `EMAIL_HOST`, `EMAIL_PORT` | `smtp.gmail.com`, `587` | SMTP server for `send_email` |
| `EMAIL_USER`, `EMAIL_PASSWORD` | placeholders | SMTP login (a Gmail App Password) |
| `OTEL_EXPORTER_OTLP_HEADERS` | placeholder | SigNoz ingestion key; used only with the OpenTelemetry override |

The other `OTEL_*` settings are in [docker-compose.otel.yml](docker-compose.otel.yml).

## Testing

```bash
pip install -r requirements-dev.txt

# Unit tests: validation, handlers and crash recovery (no services needed)
pytest -m "not integration"

# Integration tests: need the stack running
pytest -m integration
```

No test sends real email: the email handler is tested against a fake SMTP server. Plain `pytest` runs both groups.

The benchmark and crash test run from the repo root against a running stack:

```bash
# One-time setup: the input file both scripts use (-n keeps an existing one)
cp -n samples/sample.csv uploads/data.csv

# The label only names the run; set WORKER_COUNT in .env and recreate the worker first
python scripts/benchmark.py --n 500 --concurrency 50 --label WORKER_COUNT=3

# Kill 5 worker processes, then the whole container, while jobs are running
python scripts/crash_test.py --n 500 --worker-kills 5 --kills 1 --kill-delay 0.2
```

## Project structure

```
.
├── api/
│   ├── main.py                  # App startup, error handlers, dashboard, WebSocket route
│   ├── models.py                # Request, response and payload schemas
│   ├── database.py              # Postgres queries
│   ├── redis_client.py          # Queue push, queue depth, active job count
│   ├── websocket_manager.py     # Forwards Pub/Sub messages to WebSockets
│   ├── middleware/rate_limiter.py  # Per-user rate limit
│   └── routes/                  # jobs.py, admin.py
├── worker/
│   ├── worker_pool.py           # Supervisor: spawn, recover, respawn
│   ├── worker.py                # Worker loop, retries, fatal-error handling
│   ├── utils.py                 # Claiming, recovery, DLQ, Pub/Sub helpers
│   └── job_handlers/            # Email, CSV and image handlers
├── migrations/001_init.sql      # Database schema
├── design/relay-dashboard.html  # Single-file dashboard
├── scripts/
│   ├── benchmark.py             # Throughput and latency
│   ├── crash_test.py            # Kills workers and checks that no job is lost
│   ├── generate_traffic.py      # Mixed traffic for observability
│   └── seed_test_data.py        # Sample data and jobs
├── tests/                       # API, handler and recovery tests
├── benchmarks/RESULTS.md        # Measured results
├── samples/                     # Bundled demo files
├── docker-compose.yml           # Postgres, Redis, API, worker
├── docker-compose.otel.yml      # Optional OpenTelemetry override
├── Procfile                     # Railway start commands
├── requirements.txt             # Runtime dependencies (requirements-dev.txt adds test tools)
└── LICENSE                      # MIT
```

## Design decisions

- **Why write to Postgres before Redis?** If the push fails, a visible `pending` row remains. The other way round, a worker could pick up a job that has no database record.
- **Why a Redis LIST, not Streams or Kafka?** One queue with one kind of consumer needs little more than first-in, first-out order. `BLMOVE` adds the missing "who is holding this job" record. Streams would provide acknowledgements and pending lists, and would be the next step for several worker hosts.
- **Why processes, not threads?** Image and CSV work uses CPU, and Python's GIL limits threads. A separate process also means a crash takes down one worker, not the pool.
- **Why `BLMOVE`, not `BRPOP`?** `BRPOP` removes the job from Redis before the worker has recorded it anywhere, so a crash at that moment loses it.
- **Why does recovery update Postgres first?** If the job were requeued first, another worker could take it while the row still says `running`, refuse it and drop it. The job would be lost.
- **Why jitter?** Without it, jobs that failed at the same moment retry at the same moment and can overload a service that is just recovering.

## Known limitations and roadmap

**Reliability**
- **Exactly one worker replica.** Worker IDs are unique only within one pool, so the worker must run as a single replica, with no overlap between old and new containers during a deploy (for example on Railway). Otherwise a job could run twice at once. Scale with `WORKER_COUNT` instead. Several worker hosts would need per-host IDs and leases (a visibility timeout).
- **Restarts count as crashes.** There is no graceful drain yet, so a job interrupted by `MAX_CRASHES` restarts goes to the DLQ.
- **Redis data loss.** Append-only persistence is off, so a Redis crash can lose recent queue entries. Planned: turn it on, and add a periodic sweep for stale `pending` and orphaned `running` rows.

**Behaviour**
- **Retry backoff blocks a worker.** The worker sleeps during the wait. Planned: a Redis sorted set of delayed jobs.
- **Fixed-window rate limiter.** A user can send up to twice the limit around a minute boundary.
- **Pub/Sub has no replay.** Updates sent while a client is disconnected are missed; `GET /jobs/{job_id}` always has the current state.
- **Live updates are per user.** The WebSocket reports only one user's jobs, so the dashboard's system-wide numbers also refresh over REST every 15 seconds (every 3 seconds if the WebSocket is down).
- **Tracing stops at the queue.** Only the API is instrumented; trace context is not passed to workers.

## License

[MIT](LICENSE)
