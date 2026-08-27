import { JOB_TYPE_META } from "../../lib/statusMeta";
import type { JobType } from "../../types/job";
import { Badge } from "./Badge";

interface TypeBadgeProps {
  type: JobType;
  className?: string;
}

export function TypeBadge({ type, className = "" }: TypeBadgeProps) {
  const meta = JOB_TYPE_META[type];
  return (
    <Badge
      icon={meta.icon}
      iconClassName="text-accent"
      className={`border-border-strong bg-surface-raised text-subtle ${className}`}
    >
      {meta.label}
    </Badge>
  );
}
