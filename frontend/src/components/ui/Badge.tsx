import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

interface BadgeProps {
  icon?: LucideIcon;
  iconClassName?: string;
  children: ReactNode;
  className?: string;
}

export function Badge({ icon: Icon, iconClassName = "", children, className = "" }: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${className}`}
    >
      {Icon && <Icon className={`h-3.5 w-3.5 ${iconClassName}`} />}
      {children}
    </span>
  );
}
