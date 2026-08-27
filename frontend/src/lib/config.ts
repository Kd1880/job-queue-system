/**
 * src/lib/config.ts
 * -----------------
 * Every tunable constant in one place: storage keys, polling cadences, and
 * the WebSocket reconnect schedule. Nothing here talks to the network —
 * see src/api/jobsApi.ts for that.
 */

export const USER_ID_STORAGE_KEY = "jq_user_id";
export const DEFAULT_USER_ID = "user-123";

/** A short list of presets shown in the switcher alongside free-text entry. */
export const USER_ID_PRESETS = ["user-123", "user-456", "user-789"] as const;

/** Polling intervals (ms) — the fallback freshness mechanism if the socket drops. */
export const POLL_INTERVAL = {
  jobs: 15_000,
  jobDetail: 5_000,
  stats: 10_000,
  queueHistory: 60_000,
  dlq: 30_000,
} as const;

/** WebSocket reconnect: exponential backoff with jitter, capped at 10s. */
export const WS_RECONNECT = {
  baseMs: 1_000,
  maxMs: 10_000,
  jitterMs: 1_000,
} as const;

export const RECENT_JOBS_LIMIT = 8;
export const JOBS_PAGE_SIZE = 20;
export const DLQ_PAGE_SIZE = 20;
