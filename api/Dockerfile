# api/Dockerfile
# ------------------
# PURPOSE: Builds the container image for the FastAPI HTTP server.
#
# Built with build context "." (the repo root — see docker-compose.yml),
# so COPY paths below are relative to the repo root, not to this file's
# directory. This lets us COPY the shared requirements.txt at the repo
# root without duplicating it into api/.

# Python 3.11 slim = official Python image stripped of build tools/docs we
# don't need. Much smaller than the default python:3.11 image, faster to
# pull, and every package we use (fastapi, asyncpg, pandas, Pillow) ships
# prebuilt wheels so we don't need a full compiler toolchain at runtime.
FROM python:3.11-slim

# All subsequent instructions (COPY, RUN, CMD) operate relative to /app
# inside the container. Keeps application code out of system directories
# like / or /usr, which is a Docker best practice.
WORKDIR /app

# Copy ONLY requirements.txt first, before the rest of the source code.
# WHY: Docker caches each layer. If requirements.txt hasn't changed since
# the last build, Docker reuses the cached "pip install" layer instead of
# re-downloading every package — this makes rebuilds after a code change
# (which happens constantly during development) take seconds instead of
# minutes.
COPY requirements.txt .

# --no-cache-dir: don't keep pip's download cache in the image layer —
# saves image size since we'll never run pip install again inside this
# container.
RUN pip install --no-cache-dir -r requirements.txt

# Now copy the actual application source. This layer changes on every code
# edit, but because it comes AFTER the pip install layer, the expensive
# dependency installation step is still cached.
COPY api/ ./api

# api/database.py::run_migrations reads this file at startup (needed since
# a managed Postgres like Railway's plugin never runs docker-compose's
# separate init-script bind mount) — must be baked into the image, not
# just bind-mounted locally, or the container has nothing to read.
COPY migrations/ ./migrations

# GET /dashboard (api/main.py) serves this file via FileResponse at
# DASHBOARD_PATH, which resolves to /app/design/relay-dashboard.html given
# WORKDIR /app above — must land there exactly. Locally, docker-compose's
# ./design bind mount papers over a missing COPY here (the host directory
# gets overlaid into the container at runtime), which is why this only
# broke on Railway: no bind mount there, just this image as built.
COPY design/ ./design

# worker/job_handlers/{csv,image}_handler.py fall back to these bundled
# samples when a submitted job's file_path doesn't exist on this
# container's filesystem (e.g. a local dev/Windows path). The api service
# never reads these files itself, but is COPY'd them too for consistency
# with the rest of this Dockerfile's layout — see worker/Dockerfile for
# the copy that actually matters at runtime.
COPY samples/ ./samples

# Directories the process-level job handlers/API write output files into.
# Created here so they exist even before the docker-compose bind mounts
# overlay them (the bind mount volumes in docker-compose.yml provide the
# real persisted versions on the host, but this keeps the image
# self-contained if run standalone without compose).
RUN mkdir -p uploads processed resized

# Document the port this container listens on. Purely informational for
# `docker inspect`/`docker ps` — the actual port mapping happens in
# docker-compose.yml's `ports:` section.
EXPOSE 8000

# Default command. docker-compose.yml overrides this with the --reload
# variant for local development, but this is what runs if the image is
# started standalone (e.g. `docker run jobqueue-api`), which matters for a
# production deployment where you would NOT want --reload (it costs
# performance and watches the filesystem unnecessarily).
#
# Shell form (not the usual exec-form JSON array) so $PORT is expanded by
# the shell at container start: Railway injects PORT and expects the
# process to bind to it; ${PORT:-8000} still falls back to 8000 for a
# plain `docker run` where PORT isn't set.
CMD uvicorn api.main:app --host 0.0.0.0 --port ${PORT:-8000}
