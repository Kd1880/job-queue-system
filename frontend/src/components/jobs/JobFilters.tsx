import type { JobStatus } from "../../types/job";

const STATUS_OPTIONS: { value: JobStatus | "all"; label: string }[] = [
  { value: "all", label: "All statuses" },
  { value: "pending", label: "Pending" },
  { value: "running", label: "Running" },
  { value: "completed", label: "Completed" },
  { value: "failed", label: "Failed" },
];

interface JobFiltersProps {
  status: JobStatus | undefined;
  onStatusChange: (status: JobStatus | undefined) => void;
}

export function JobFilters({ status, onStatusChange }: JobFiltersProps) {
  return (
    <select
      value={status ?? "all"}
      onChange={(e) => {
        const next = e.target.value as JobStatus | "all";
        onStatusChange(next === "all" ? undefined : next);
      }}
      className="rounded-lg border border-border-strong bg-surface-raised px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none"
    >
      {STATUS_OPTIONS.map((opt) => (
        <option key={opt.value} value={opt.value}>
          {opt.label}
        </option>
      ))}
    </select>
  );
}
