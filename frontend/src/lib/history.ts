/**
 * src/lib/history.ts
 * ------------------
 * GET /admin/queue-history only returns minutes that had at least one job
 * (see api/routes/admin.py) — no zero rows. A chart built directly from
 * that would show misleading gaps (a flat line jumping over silent
 * minutes looks identical to "no data fetched yet"). This rebuilds a
 * continuous, minute-by-minute series for the trailing window, filling
 * every absent minute with zeros.
 */

import type { QueueHistoryPoint } from "../types/job";
import { parseUtc } from "./format";

const MINUTE_MS = 60_000;

function flooredMinute(date: Date): number {
  return Math.floor(date.getTime() / MINUTE_MS) * MINUTE_MS;
}

export function buildContinuousHistory(
  points: QueueHistoryPoint[],
  windowMinutes = 60
): QueueHistoryPoint[] {
  const byMinute = new Map<number, QueueHistoryPoint>();
  for (const point of points) {
    byMinute.set(flooredMinute(parseUtc(point.minute)), point);
  }

  const nowFloored = flooredMinute(new Date());
  const result: QueueHistoryPoint[] = [];

  for (let i = windowMinutes; i >= 0; i--) {
    const t = nowFloored - i * MINUTE_MS;
    const existing = byMinute.get(t);
    result.push({
      minute: new Date(t).toISOString(),
      submitted: existing?.submitted ?? 0,
      completed: existing?.completed ?? 0,
      failed: existing?.failed ?? 0,
    });
  }

  return result;
}
