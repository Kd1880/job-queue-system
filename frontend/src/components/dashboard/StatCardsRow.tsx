import { Activity, AlertOctagon, Layers, TrendingUp } from "lucide-react";

import { useStatsQuery } from "../../hooks/queries";
import { STATUS_META } from "../../lib/statusMeta";
import type { JobStatus } from "../../types/job";
import { ErrorState } from "../ui/ErrorState";
import { StatNumber } from "../ui/StatNumber";
import { StatCard } from "./StatCard";

const BREAKDOWN_ORDER: JobStatus[] = ["pending", "running", "completed", "failed"];

export function StatCardsRow() {
  const { data, isLoading, isError, error, refetch } = useStatsQuery();

  if (isError) {
    return <ErrorState message={error instanceof Error ? error.message : undefined} onRetry={() => refetch()} />;
  }

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
      <StatCard
        label="Queue Depth"
        value={data?.queue_depth}
        icon={Layers}
        accentClassName="text-accent"
        loading={isLoading}
      />
      <StatCard
        label="Active Jobs"
        value={data?.active_jobs}
        icon={Activity}
        accentClassName="text-status-running"
        loading={isLoading}
      />
      <StatCard
        label="Jobs Last Hour"
        value={data?.jobs_last_hour}
        icon={TrendingUp}
        accentClassName="text-status-completed"
        loading={isLoading}
      />
      <StatCard
        label="Dead Letter Queue"
        value={data?.dlq_count}
        icon={AlertOctagon}
        accentClassName="text-status-dead"
        loading={isLoading}
      />

      <div className="rounded-card border border-border bg-surface p-5 shadow-card">
        <p className="mb-3 text-xs font-medium uppercase tracking-wide text-muted">By Status</p>
        <div className="grid grid-cols-2 gap-2">
          {BREAKDOWN_ORDER.map((status) => {
            const meta = STATUS_META[status];
            const value = data?.jobs_by_status[status] ?? 0;
            return (
              <div key={status} className="flex items-center gap-1.5">
                <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${meta.dot}`} />
                <span className="truncate text-xs text-muted">{meta.label}</span>
                <StatNumber value={value} className="ml-auto text-xs font-semibold text-ink" />
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
