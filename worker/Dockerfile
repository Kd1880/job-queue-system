# worker/Dockerfile
# ------------------
# PURPOSE: Builds the container image for the background worker process.
#
# Deliberately a SEPARATE image from api/Dockerfile (not one shared image
# running two different commands) so that api and worker can be deployed and
# restarted independently.
#
# RUN EXACTLY ONE REPLICA, with no overlap between the old and new container
# during a deploy (check this on Railway or any other host). Two pools on the
# same Redis would both have a "worker-1" and could run a job twice at once.
# To scale, raise WORKER_COUNT instead. See worker_pool.py, KNOWN LIMITS.
#
# Built with build context "." (repo root — see docker-compose.yml).

FROM python:3.11-slim

WORKDIR /app

# Same layer-caching trick as api/Dockerfile: copy requirements first so
# `pip install` is cached across rebuilds that only touch worker source.
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Copy worker application source.
COPY worker/ ./worker

# worker/utils.py::run_migrations reads this file at startup (the worker
# can boot before the web service on Railway and touches the `jobs` table
# immediately) — must be baked into the image, not just bind-mounted
# locally, or the container has nothing to read.
COPY migrations/ ./migrations

# worker/job_handlers/csv_handler.py and image_handler.py fall back to
# samples/sample.csv / samples/sample.png when a submitted job's file_path
# doesn't exist on this container's filesystem — e.g. a stale local dev or
# Windows path that made sense on the machine that submitted the job but
# not here. Without this COPY, a bundled sample the handlers try to fall
# back to wouldn't exist either, and the fallback itself would raise.
COPY samples/ ./samples

# Output directories written by the CSV/image handlers. See comment in
# api/Dockerfile — persisted via docker-compose bind mounts in practice.
RUN mkdir -p uploads processed resized

# No EXPOSE here — the worker is not an HTTP server, it never listens on a
# port. It only makes OUTBOUND connections to Redis and Postgres.

# Runs the worker as a module (`python -m worker.worker_pool`) rather than
# a script (`python worker/worker_pool.py`) so that the relative imports
# inside worker/ (e.g. `from worker.job_handlers import ...`) resolve
# correctly — module execution puts /app on sys.path as the package root.
#
# worker_pool (not the bare worker.worker loop) so a standalone image run
# gets the same crash-recovery sweep, multi-process supervision, and
# WORKER_COUNT scaling that docker-compose.yml's `command:` already uses —
# this CMD is only a fallback for `docker run`/Railway when no command is
# specified, and it should match production behavior, not lag behind it.
CMD ["python", "-m", "worker.worker_pool"]
