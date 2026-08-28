# Procfile
# ------------------
# Create two Railway services from this same repo/branch, each pointing at
# its own Dockerfile (api/Dockerfile for web, worker/Dockerfile for
# worker, both with build context = repo root) — their CMDs already match
# the lines below, so Railway's Dockerfile builder needs no start-command
# override. This Procfile exists as the explicit, copy-pasteable reference
# for each service's Settings > Deploy > Custom Start Command, and as a
# fallback if you instead point a service at this repo with Railway's
# Nixpacks builder (which reads Procfile directly and has no Dockerfile to
# fall back on).
#
# $PORT is injected by Railway at runtime for the web service; do not
# hardcode a port here.
web: uvicorn api.main:app --host 0.0.0.0 --port $PORT
worker: python -m worker.worker_pool
