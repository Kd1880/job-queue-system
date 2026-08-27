/**
 * src/lib/statusMeta.ts
 * ---------------------
 * Single source of truth for how a status/job-type is labeled, colored,
 * and iconified — consumed by badges, the throughput chart, and the
 * status donut so color usage never drifts between components.
 */

import {
  CheckCircle2,
  Clock,
  Database,
  FileSpreadsheet,
  Image as ImageIcon,
  Images,
  Loader2,
  type LucideIcon,
  Mail,
  Skull,
  XCircle,
} from "lucide-react";

import type { JobType, LiveStatus } from "../types/job";

export interface StatusMeta {
  label: string;
  icon: LucideIcon;
  text: string;
  bgSoft: string;
  borderColor: string;
  dot: string;
  /** Raw hex, for recharts (which can't consume Tailwind classes). */
  hex: string;
}

export const STATUS_META: Record<LiveStatus, StatusMeta> = {
  pending: {
    label: "Pending",
    icon: Clock,
    text: "text-status-pending",
    bgSoft: "bg-status-pending-soft",
    borderColor: "border-status-pending/30",
    dot: "bg-status-pending",
    hex: "#f5b942",
  },
  running: {
    label: "Running",
    icon: Loader2,
    text: "text-status-running",
    bgSoft: "bg-status-running-soft",
    borderColor: "border-status-running/30",
    dot: "bg-status-running",
    hex: "#38bdf8",
  },
  completed: {
    label: "Completed",
    icon: CheckCircle2,
    text: "text-status-completed",
    bgSoft: "bg-status-completed-soft",
    borderColor: "border-status-completed/30",
    dot: "bg-status-completed",
    hex: "#34d399",
  },
  failed: {
    label: "Failed",
    icon: XCircle,
    text: "text-status-failed",
    bgSoft: "bg-status-failed-soft",
    borderColor: "border-status-failed/30",
    dot: "bg-status-failed",
    hex: "#fb7185",
  },
  dead: {
    label: "Dead-lettered",
    icon: Skull,
    text: "text-status-dead",
    bgSoft: "bg-status-dead-soft",
    borderColor: "border-status-dead/30",
    dot: "bg-status-dead",
    hex: "#ef4444",
  },
};

export interface JobTypeMeta {
  label: string;
  icon: LucideIcon;
  description: string;
}

export const JOB_TYPE_META: Record<JobType, JobTypeMeta> = {
  send_email: {
    label: "Send Email",
    icon: Mail,
    description: "Sends an email via Gmail SMTP (STARTTLS).",
  },
  process_csv: {
    label: "Process CSV",
    icon: FileSpreadsheet,
    description: "Removes duplicate rows from a CSV file.",
  },
  resize_image: {
    label: "Resize Image",
    icon: ImageIcon,
    description: "Resizes an image to one or more target sizes.",
  },
  image_processor: {
    label: "Image Processor",
    icon: Images,
    description: "Full pipeline: EXIF, resize, convert, compress, thumbnail.",
  },
  data_pipeline: {
    label: "Data Pipeline",
    icon: Database,
    description: "Full ETL: validate, clean, transform, and score a dataset.",
  },
};

export const JOB_TYPES: JobType[] = [
  "send_email",
  "process_csv",
  "resize_image",
  "image_processor",
  "data_pipeline",
];
