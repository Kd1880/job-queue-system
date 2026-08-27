import { STATUS_META } from "../../lib/statusMeta";
import type { LiveStatus } from "../../types/job";
import { Badge } from "./Badge";

interface StatusBadgeProps {
  status: LiveStatus;
  className?: string;
}

export function StatusBadge({ status, className = "" }: StatusBadgeProps) {
  const meta = STATUS_META[status];
  return (
    <Badge className={`${meta.bgSoft} ${meta.borderColor} ${meta.text} ${className}`}>
      <span className="relative flex h-1.5 w-1.5">
        {status === "running" && (
          <span className={`absolute inline-flex h-full w-full animate-pulse-ring rounded-full ${meta.dot}`} />
        )}
        <span className={`relative inline-flex h-1.5 w-1.5 rounded-full ${meta.dot}`} />
      </span>
      {meta.label}
    </Badge>
  );
}
