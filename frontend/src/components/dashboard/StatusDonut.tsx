import { PieChart as PieChartIcon } from "lucide-react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip, type TooltipProps } from "recharts";

import { useStatsQuery } from "../../hooks/queries";
import { formatNumber } from "../../lib/format";
import { STATUS_META } from "../../lib/statusMeta";
import type { JobStatus } from "../../types/job";
import { Card } from "../ui/Card";
import { EmptyState } from "../ui/EmptyState";
import { ErrorState } from "../ui/ErrorState";
import { Skeleton } from "../ui/Skeleton";

const ORDER: JobStatus[] = ["pending", "running", "completed", "failed"];

function DonutTooltip({ active, payload }: TooltipProps<number, string>) {
  if (!active || !payload || payload.length === 0) return null;
  const entry = payload[0];
  return (
    <div className="rounded-lg border border-border bg-surface-raised px-3 py-2 shadow-pop">
      <div className="flex items-center gap-2 text-xs">
        <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: entry.color }} />
        <span className="capitalize text-subtle">{entry.name}</span>
        <span className="ml-auto font-medium text-ink">{entry.value}</span>
      </div>
    </div>
  );
}

export function StatusDonut() {
  const { data, isLoading, isError, error, refetch } = useStatsQuery();

  const total = data ? ORDER.reduce((sum, status) => sum + (data.jobs_by_status[status] ?? 0), 0) : 0;
  const chartData = data
    ? ORDER.map((status) => ({
        name: STATUS_META[status].label,
        value: data.jobs_by_status[status] ?? 0,
        color: STATUS_META[status].hex,
      })).filter((d) => d.value > 0)
    : [];

  return (
    <Card title="Status Distribution" padded={false}>
      <div className="h-72 p-5">
        {isLoading && <Skeleton className="h-full w-full" />}
        {isError && (
          <ErrorState message={error instanceof Error ? error.message : undefined} onRetry={() => refetch()} />
        )}
        {!isLoading && !isError && chartData.length === 0 && (
          <EmptyState icon={PieChartIcon} title="No jobs yet" description="Submit a job to populate this chart." />
        )}
        {!isLoading && !isError && chartData.length > 0 && (
          <div className="relative h-full w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={chartData}
                  dataKey="value"
                  nameKey="name"
                  innerRadius="62%"
                  outerRadius="88%"
                  paddingAngle={3}
                  stroke="none"
                >
                  {chartData.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip content={<DonutTooltip />} />
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-2xl font-semibold text-ink">{formatNumber(total)}</span>
              <span className="text-xs text-muted">total jobs</span>
            </div>
          </div>
        )}
      </div>
      {chartData.length > 0 && (
        <div className="flex flex-wrap gap-x-4 gap-y-2 border-t border-border px-5 py-3">
          {chartData.map((entry) => (
            <div key={entry.name} className="flex items-center gap-1.5 text-xs text-subtle">
              <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: entry.color }} />
              {entry.name}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
