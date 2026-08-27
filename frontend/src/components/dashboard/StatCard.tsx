import type { LucideIcon } from "lucide-react";

import { Skeleton } from "../ui/Skeleton";
import { StatNumber } from "../ui/StatNumber";

interface StatCardProps {
  label: string;
  value: number | undefined;
  icon: LucideIcon;
  accentClassName?: string;
  loading?: boolean;
}

export function StatCard({ label, value, icon: Icon, accentClassName = "text-accent", loading }: StatCardProps) {
  return (
    <div className="rounded-card border border-border bg-surface p-5 shadow-card">
      <div className="flex items-center justify-between">
        <p className="text-xs font-medium uppercase tracking-wide text-muted">{label}</p>
        <Icon className={`h-4 w-4 ${accentClassName}`} />
      </div>
      <div className="mt-3">
        {loading || value === undefined ? (
          <Skeleton className="h-7 w-16" />
        ) : (
          <StatNumber value={value} className="text-2xl font-semibold text-ink" />
        )}
      </div>
    </div>
  );
}
