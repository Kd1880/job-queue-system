import { Check, Circle, X } from "lucide-react";

import { formatDateTime } from "../../lib/format";
import type { JobDetail } from "../../types/job";

interface Step {
  label: string;
  timestamp: string | null;
  reached: boolean;
  failed?: boolean;
}

export function Timeline({ job }: { job: JobDetail }) {
  const steps: Step[] = [
    { label: "Created", timestamp: job.created_at, reached: true },
    { label: "Started", timestamp: job.started_at, reached: job.started_at !== null },
    {
      label: job.status === "failed" ? "Failed" : "Completed",
      timestamp: job.completed_at,
      reached: job.completed_at !== null,
      failed: job.status === "failed",
    },
  ];

  return (
    <ol className="space-y-4">
      {steps.map((step, i) => (
        <li key={step.label} className="flex gap-3">
          <div className="flex flex-col items-center">
            <span
              className={`flex h-6 w-6 items-center justify-center rounded-full border-2 ${
                !step.reached
                  ? "border-border-strong text-muted"
                  : step.failed
                    ? "border-status-failed bg-status-failed-soft text-status-failed"
                    : "border-status-completed bg-status-completed-soft text-status-completed"
              }`}
            >
              {!step.reached ? (
                <Circle className="h-3 w-3" />
              ) : step.failed ? (
                <X className="h-3.5 w-3.5" />
              ) : (
                <Check className="h-3.5 w-3.5" />
              )}
            </span>
            {i < steps.length - 1 && <span className="mt-1 h-6 w-px bg-border-strong" />}
          </div>
          <div className="pb-1">
            <p className={`text-sm font-medium ${step.reached ? "text-ink" : "text-muted"}`}>{step.label}</p>
            <p className="text-xs text-muted">{step.timestamp ? formatDateTime(step.timestamp) : "Pending"}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}
