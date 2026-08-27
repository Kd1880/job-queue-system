import { JOB_TYPES, JOB_TYPE_META } from "../../lib/statusMeta";
import type { JobType } from "../../types/job";

interface JobTypeSelectProps {
  value: JobType;
  onChange: (type: JobType) => void;
}

export function JobTypeSelect({ value, onChange }: JobTypeSelectProps) {
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
      {JOB_TYPES.map((type) => {
        const meta = JOB_TYPE_META[type];
        const Icon = meta.icon;
        const active = value === type;
        return (
          <button
            key={type}
            type="button"
            onClick={() => onChange(type)}
            className={`flex flex-col items-start gap-2 rounded-lg border p-3 text-left transition-colors ${
              active
                ? "border-accent/60 bg-accent/10"
                : "border-border-strong bg-surface-raised hover:border-accent/40"
            }`}
          >
            <Icon className={`h-4 w-4 ${active ? "text-accent" : "text-muted"}`} />
            <span className={`text-xs font-medium ${active ? "text-ink" : "text-subtle"}`}>{meta.label}</span>
          </button>
        );
      })}
    </div>
  );
}
