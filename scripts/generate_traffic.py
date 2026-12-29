"""
scripts/generate_traffic.py
------------------
PURPOSE: Generates 5 minutes of mixed, realistic-looking traffic against the
         API so there is something to look at in SigNoz: successful writes
         and reads, plus a steady share of deliberate 404s and 422s.

HOW TO RUN:
  1. Start the stack with telemetry on:
       docker compose -f docker-compose.yml -f docker-compose.otel.yml up --build
  2. From the repo root (on your HOST machine, not inside a container),
     run:                     python scripts/generate_traffic.py
  Ctrl+C stops early and still prints the summary.

Override the target with the API_BASE_URL env var (default
http://localhost:8000), same as scripts/seed_test_data.py.

TRAFFIC MIX (one weighted random pick per loop, then a 20-100 ms sleep):
  45%  POST /jobs, valid process_csv job         -> expect 201
  20%  GET  /jobs?user_id=...                    -> expect 200
  10%  GET  /admin/stats                         -> expect 200
  13%  GET  /jobs/<random uuid4>                 -> expect 404
  12%  POST /jobs, send_email with empty payload -> expect 422

WHY THE send_email JOBS ARE ALWAYS INVALID: the worker sends REAL email over
SMTP. An empty payload is rejected by the API's validation (422) before
anything is queued, so no email can go out. Never add a valid send_email
payload to this script.

WHY THE OTEL OVERRIDE MATTERS: it raises RATE_LIMIT_PER_MINUTE to 1000.
With the default of 5 per user, most POSTs here would come back as 429.
"""

import os
import random
import sys
import time
import uuid
from collections import Counter

import httpx

API_BASE_URL = os.getenv("API_BASE_URL", "http://localhost:8000")
DURATION_SECONDS = 5 * 60


def random_user() -> str:
    return f"user-{random.randint(1, 20)}"


def submit_csv_job(client: httpx.Client) -> httpx.Response:
    return client.post(
        "/jobs",
        json={
            "user_id": random_user(),
            "type": "process_csv",
            "payload": {"file_path": "samples/sample.csv"},
        },
    )


def list_jobs(client: httpx.Client) -> httpx.Response:
    # user_id is a required query parameter: without it the API returns 422.
    return client.get("/jobs", params={"user_id": random_user()})


def get_stats(client: httpx.Client) -> httpx.Response:
    return client.get("/admin/stats")


def get_missing_job(client: httpx.Client) -> httpx.Response:
    return client.get(f"/jobs/{uuid.uuid4()}")


def submit_invalid_email_job(client: httpx.Client) -> httpx.Response:
    # The payload MUST stay empty — see the module docstring.
    return client.post(
        "/jobs",
        json={"user_id": random_user(), "type": "send_email", "payload": {}},
    )


# (label, request function, weight in percent, expected status code)
TRAFFIC_MIX = [
    ("POST /jobs (process_csv)", submit_csv_job, 45, 201),
    ("GET /jobs", list_jobs, 20, 200),
    ("GET /admin/stats", get_stats, 10, 200),
    ("GET /jobs/<missing>", get_missing_job, 13, 404),
    ("POST /jobs (invalid email)", submit_invalid_email_job, 12, 422),
]
WEIGHTS = [weight for _, _, weight, _ in TRAFFIC_MIX]


def print_summary(status_counts: Counter, unexpected: Counter, elapsed: float) -> None:
    total = sum(status_counts.values())
    print(f"\nDone. {total} requests in {elapsed:.0f}s\n")

    print("Status code counts:")
    for status, count in sorted(status_counts.items(), key=lambda item: str(item[0])):
        print(f"  {status}: {count}")

    if unexpected:
        print("\nUnexpected responses:")
        for (label, expected, actual), count in unexpected.most_common():
            print(f"  {label}: expected {expected}, got {actual} ({count}x)")
    else:
        print("\nEvery response had the expected status code.")


def main() -> None:
    status_counts: Counter = Counter()
    unexpected: Counter = Counter()

    with httpx.Client(base_url=API_BASE_URL, timeout=10) as client:
        # Same up-front check as seed_test_data.py: one clear error beats
        # five minutes of connection failures.
        try:
            client.get("/").raise_for_status()
        except httpx.HTTPError as exc:
            print(f"ERROR: could not reach the API at {API_BASE_URL} — is the stack running?")
            print(f"  ({exc})")
            sys.exit(1)

        print(f"Sending mixed traffic to {API_BASE_URL} for {DURATION_SECONDS}s (Ctrl+C to stop early) ...")
        start = time.monotonic()
        try:
            while time.monotonic() - start < DURATION_SECONDS:
                label, send, _, expected = random.choices(TRAFFIC_MIX, weights=WEIGHTS)[0]
                try:
                    status = send(client).status_code
                except httpx.HTTPError as exc:
                    # Record it and keep going: one dropped connection
                    # shouldn't end the run.
                    status = type(exc).__name__

                status_counts[status] += 1
                if status != expected:
                    unexpected[(label, expected, status)] += 1

                time.sleep(random.uniform(0.02, 0.1))
        except KeyboardInterrupt:
            print("\nStopped early.")

        print_summary(status_counts, unexpected, time.monotonic() - start)


if __name__ == "__main__":
    main()
