# frontend/Dockerfile
# ------------------
# PURPOSE: Production image for the Relay dashboard — a MULTI-STAGE build.
#
# WHY TWO STAGES: building needs node + npm + 300MB of node_modules;
# SERVING needs none of that — the output is just static files. Stage 1
# builds, stage 2 copies only the dist/ folder into a tiny nginx image.
# Final image: ~50MB instead of ~1GB, with no build tools to exploit.

# ---- Stage 1: build ----
FROM node:20-alpine AS build
WORKDIR /app

# Copy package files FIRST, then install, THEN copy source — Docker
# caches layers in order, so editing a component re-runs only the build
# step below, not the slow npm install (same trick as the api/worker
# Dockerfiles copying requirements.txt before source).
COPY package.json package-lock.json ./
# npm ci (not install): exact versions from the lockfile, reproducible.
RUN npm ci

COPY . .
# tsc type-checks (build fails on type errors — the compiler is our test
# suite here), then vite bundles/minifies into dist/.
RUN npm run build

# ---- Stage 2: serve ----
FROM nginx:alpine

# Our config replaces nginx's default site: serve the SPA AND reverse-proxy
# /jobs, /admin, /ws to the api container (the production version of the
# Vite dev proxy — same paths, so the React code needs zero changes).
COPY nginx.conf /etc/nginx/conf.d/default.conf

COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 80
# nginx's default CMD runs in the foreground — exactly what Docker wants.
