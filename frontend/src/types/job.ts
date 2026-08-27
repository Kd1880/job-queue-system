/**
 * src/types/job.ts
 * ----------------
 * Every data shape that crosses the wire, frozen as TypeScript types.
 * Field names match the backend JSON byte-for-byte (job_id, retry_count,
 * error_message, ...) — no translation layer at the boundary.
 */

/* ============================================================
   CORE ENUM-LIKE UNIONS
   ============================================================ */

export type JobType =
  | "send_email"
  | "process_csv"
  | "resize_image"
  | "image_processor"
  | "data_pipeline";

/** The 4 values that ever appear in Postgres / REST responses. */
export type JobStatus = "pending" | "running" | "completed" | "failed";

/**
 * Statuses seen on the WebSocket only. `dead` fires the instant a job is
 * moved to the DLQ (the DB row itself is `failed` at that moment). A WS
 * `failed` message means "this attempt failed, a retry is scheduled" — it
 * is NOT terminal, unlike REST `failed`.
 */
export type LiveStatus = JobStatus | "dead";

/* ============================================================
   WEBSOCKET MESSAGE
   ============================================================ */

export interface JobUpdate {
  job_id: string;
  user_id: string;
  type: JobType;
  status: LiveStatus;
  result: Record<string, unknown> | null;
  error: string | null;
  retry_count: number;
  /** ISO-8601 UTC with offset, e.g. "2026-07-11T10:00:00+00:00" */
  timestamp: string;
}

/* ============================================================
   HTTP RESPONSES
   ============================================================ */

export interface JobSubmitResponse {
  job_id: string;
  status: "pending";
  message: string;
  created_at: string;
}

/** GET /jobs/{id} and each row of GET /jobs */
export interface JobDetail {
  job_id: string;
  type: JobType;
  status: JobStatus;
  payload: Record<string, unknown>;
  result: Record<string, unknown> | null;
  error_message: string | null;
  retry_count: number;
  /** Naive ISO timestamps (no timezone) — always UTC, see lib/format.ts */
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
}

export interface JobListResponse {
  jobs: JobDetail[];
  total: number;
  limit: number;
  offset: number;
}

export interface AdminStats {
  queue_depth: number;
  jobs_by_status: Partial<Record<JobStatus, number>>;
  dlq_count: number;
  jobs_last_hour: number;
  active_jobs: number;
}

export interface QueueHistoryPoint {
  /** Naive ISO timestamp truncated to the minute */
  minute: string;
  submitted: number;
  completed: number;
  failed: number;
}

export interface QueueHistoryResponse {
  points: QueueHistoryPoint[];
}

export interface DlqItem {
  dlq_id: string;
  job_id: string;
  type: JobType;
  payload: Record<string, unknown>;
  /** Every attempt's error, oldest first — length = attempts made */
  error_log: string[];
  failed_at: string;
}

export interface DlqListResponse {
  total: number;
  jobs: DlqItem[];
}

export interface DlqActionResponse {
  job_id: string;
  status: "requeued" | "discarded";
}

/* ============================================================
   ERROR SHAPE — every endpoint, status >= 400
   ============================================================ */

export interface ApiErrorBody {
  error: string;
  /** Present on most errors; 429 responses omit it. */
  detail?: string | null;
  /** 429 only */
  limit?: number;
  window?: string;
  retry_after?: number;
}

/* ============================================================
   SUBMIT PAYLOADS — one per job type, mirrors api/models.py exactly
   ============================================================ */

export interface EmailPayload {
  to: string;
  subject: string;
  body: string;
  html_body?: string;
}

export interface CsvPayload {
  file_path: string;
}

export interface ResizeImagePayload {
  image_path: string;
  sizes: [number, number][];
}

export type ImageOperation = "resize" | "compress" | "convert" | "thumbnail";

export interface ImageProcessorPayload {
  image_path: string;
  operations: ImageOperation[];
  resize_dimensions?: [number, number][];
  convert_to?: string;
  quality?: number;
  generate_thumbnail?: boolean;
  thumbnail_size?: [number, number];
}

export type DataPipelineOperation = "validate" | "clean" | "transform" | "stats";

export interface DataPipelinePayload {
  file_path: string;
  operations: DataPipelineOperation[];
  expected_columns?: string[];
  drop_duplicates?: boolean;
  handle_nulls?: "drop" | "fill";
  output_format?: "csv" | "json";
}

export type JobPayload =
  | EmailPayload
  | CsvPayload
  | ResizeImagePayload
  | ImageProcessorPayload
  | DataPipelinePayload;

/** Discriminated by `type` — the exact body POST /jobs expects. */
export type JobSubmitRequest =
  | { user_id: string; type: "send_email"; payload: EmailPayload }
  | { user_id: string; type: "process_csv"; payload: CsvPayload }
  | { user_id: string; type: "resize_image"; payload: ResizeImagePayload }
  | { user_id: string; type: "image_processor"; payload: ImageProcessorPayload }
  | { user_id: string; type: "data_pipeline"; payload: DataPipelinePayload };
