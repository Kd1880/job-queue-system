/**
 * src/lib/format.ts
 * -----------------
 * Formatting helpers shared across the app. Centralized so every id, date,
 * and JSON blob renders identically everywhere it appears.
 */

const TZ_SUFFIX = /(Z|[+-]\d{2}:\d{2})$/;

/**
 * Backend timestamps are a mix of naive (`created_at`, e.g.
 * "2026-08-27T10:00:00.123456" — no offset) and timezone-aware
 * (`JobUpdate.timestamp`, e.g. "...+00:00"). Both represent UTC instants;
 * this normalizes either into a correctly-parsed Date.
 */
export function parseUtc(iso: string): Date {
  return new Date(TZ_SUFFIX.test(iso) ? iso : `${iso}Z`);
}

export function shortId(id: string): string {
  return id.slice(0, 8);
}

const relativeFormatter = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

const RELATIVE_UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 60 * 60 * 24 * 365],
  ["month", 60 * 60 * 24 * 30],
  ["week", 60 * 60 * 24 * 7],
  ["day", 60 * 60 * 24],
  ["hour", 60 * 60],
  ["minute", 60],
  ["second", 1],
];

export function formatRelativeTime(iso: string): string {
  const seconds = (parseUtc(iso).getTime() - Date.now()) / 1000;
  const absSeconds = Math.abs(seconds);

  if (absSeconds < 5) return "just now";

  for (const [unit, unitSeconds] of RELATIVE_UNITS) {
    if (absSeconds >= unitSeconds || unit === "second") {
      const value = Math.round(seconds / unitSeconds);
      return relativeFormatter.format(value, unit);
    }
  }
  return "just now";
}

/** Elapsed time between two naive/aware ISO timestamps, human-readable. */
export function formatDuration(startIso: string | null, endIso: string | null): string {
  if (!startIso) return "—";
  const start = parseUtc(startIso).getTime();
  const end = endIso ? parseUtc(endIso).getTime() : Date.now();
  const ms = Math.max(0, end - start);

  if (ms < 1000) return `${ms}ms`;

  const totalSeconds = ms / 1000;
  if (totalSeconds < 60) return `${totalSeconds.toFixed(1)}s`;

  const minutes = Math.floor(totalSeconds / 60);
  const seconds = Math.round(totalSeconds % 60);
  if (minutes < 60) return `${minutes}m ${seconds}s`;

  const hours = Math.floor(minutes / 60);
  const remMinutes = minutes % 60;
  return `${hours}h ${remMinutes}m`;
}

const dateTimeFormatter = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeStyle: "medium",
});

export function formatDateTime(iso: string): string {
  return dateTimeFormatter.format(parseUtc(iso));
}

const numberFormatter = new Intl.NumberFormat("en-US");

export function formatNumber(value: number): string {
  return numberFormatter.format(value);
}

export function prettyJson(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (typeof value === "object" && Object.keys(value).length === 0) return "{}";
  return JSON.stringify(value, null, 2);
}
