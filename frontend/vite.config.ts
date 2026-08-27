/**
 * vite.config.ts
 * --------------
 * PURPOSE: Vite is our build tool — it runs the dev server (instant hot
 * reload) and bundles the production build. Much faster than the older
 * Create React App because it serves files as native ES modules in dev
 * instead of bundling everything up front.
 *
 * THE MOST IMPORTANT DECISION IN THIS FILE — THE PROXY:
 * Browser security (CORS) blocks a page served from localhost:3000 from
 * calling an API on localhost:8000 — different port = different origin.
 * Two possible fixes:
 *   a) Add CORS middleware to FastAPI (allow-origin headers on every response)
 *   b) Proxy: the React app calls ITS OWN origin (/jobs, /admin, /ws) and
 *      Vite quietly forwards those requests to :8000 behind the scenes.
 * We chose (b): zero backend changes, and the frontend code never hardcodes
 * "localhost:8000" anywhere — in production the same paths can be routed by
 * nginx/docker instead, without touching a single component.
 */
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 3000,
    proxy: {
      // Any request the React app makes to /jobs/... is forwarded to FastAPI.
      "/jobs": "http://localhost:8000",
      "/admin": "http://localhost:8000",
      // WebSockets need ws:true — an HTTP proxy alone can't carry the
      // upgraded socket connection (WS starts as HTTP then "upgrades").
      "/ws": {
        target: "ws://localhost:8000",
        ws: true,
      },
    },
  },
});
