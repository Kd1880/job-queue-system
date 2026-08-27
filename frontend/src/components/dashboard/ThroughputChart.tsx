import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  type TooltipProps,
  XAxis,
  YAxis,
} from "recharts";

import { useQueueHistoryQuery } from "../../hooks/queries";
import { STATUS_META } from "../../lib/statusMeta";
import type { QueueHistoryPoint } from "../../types/job";
import { Card } from "../ui/Card";
import { EmptyState } from "../ui/EmptyState";
import { ErrorState } from "../ui/ErrorState";
import { Skeleton } from "../ui/Skeleton";
import { Activity } from "lucide-react";

const timeFormatter = new Intl.DateTimeFormat("en-US", { hour: "2-digit", minute: "2-digit" });

function tickFormatter(value: string): string {
  return timeFormatter.format(new Date(value));
}

function ChartTooltip({ active, payload, label }: TooltipProps<number, string>) {
  if (!active || !payload || payload.length === 0 || typeof label !== "string") return null;
  return (
    <div className="rounded-lg border border-border bg-surface-raised px-3 py-2 shadow-pop">
      <p className="mb-1.5 text-xs font-medium text-muted">{tickFormatter(label)}</p>
      {payload.map((entry) => (
        <div key={entry.dataKey as string} className="flex items-center gap-2 text-xs">
          <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: entry.color }} />
          <span className="capitalize text-subtle">{entry.dataKey}</span>
          <span className="ml-auto font-medium text-ink">{entry.value}</span>
        </div>
      ))}
    </div>
  );
}

export function ThroughputChart() {
  const { data, isLoading, isError, error, refetch } = useQueueHistoryQuery();

  return (
    <Card title="Throughput — last 60 minutes" padded={false} className="col-span-1">
      <div className="h-72 p-5">
        {isLoading && <Skeleton className="h-full w-full" />}
        {isError && (
          <ErrorState message={error instanceof Error ? error.message : undefined} onRetry={() => refetch()} />
        )}
        {!isLoading && !isError && data && isAllZero(data) && (
          <EmptyState icon={Activity} title="No activity yet" description="Submit a job to see throughput here." />
        )}
        {!isLoading && !isError && data && !isAllZero(data) && (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data} margin={{ top: 4, right: 8, left: -16, bottom: 0 }}>
              <defs>
                <linearGradient id="submitted-fill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--accent)" stopOpacity={0.35} />
                  <stop offset="100%" stopColor="var(--accent)" stopOpacity={0} />
                </linearGradient>
                <linearGradient id="completed-fill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={STATUS_META.completed.hex} stopOpacity={0.35} />
                  <stop offset="100%" stopColor={STATUS_META.completed.hex} stopOpacity={0} />
                </linearGradient>
                <linearGradient id="failed-fill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={STATUS_META.failed.hex} stopOpacity={0.35} />
                  <stop offset="100%" stopColor={STATUS_META.failed.hex} stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="minute"
                tickFormatter={tickFormatter}
                stroke="var(--border-strong)"
                tick={{ fill: "var(--text-muted)", fontSize: 11 }}
                minTickGap={40}
              />
              <YAxis
                allowDecimals={false}
                stroke="var(--border-strong)"
                tick={{ fill: "var(--text-muted)", fontSize: 11 }}
                width={32}
              />
              <Tooltip content={<ChartTooltip />} />
              <Area
                type="monotone"
                dataKey="submitted"
                stroke="var(--accent)"
                fill="url(#submitted-fill)"
                strokeWidth={2}
              />
              <Area
                type="monotone"
                dataKey="completed"
                stroke={STATUS_META.completed.hex}
                fill="url(#completed-fill)"
                strokeWidth={2}
              />
              <Area
                type="monotone"
                dataKey="failed"
                stroke={STATUS_META.failed.hex}
                fill="url(#failed-fill)"
                strokeWidth={2}
              />
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>
    </Card>
  );
}

function isAllZero(points: QueueHistoryPoint[]): boolean {
  return points.every((p) => p.submitted === 0 && p.completed === 0 && p.failed === 0);
}
