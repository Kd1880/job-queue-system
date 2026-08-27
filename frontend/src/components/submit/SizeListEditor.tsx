import { Plus, X } from "lucide-react";

import { inputClass } from "./FormField";

interface SizeListEditorProps {
  label: string;
  sizes: [number, number][];
  onChange: (sizes: [number, number][]) => void;
}

export function SizeListEditor({ label, sizes, onChange }: SizeListEditorProps) {
  const updateSize = (index: number, axis: 0 | 1, raw: string) => {
    const value = Math.max(0, Number(raw) || 0);
    const next = sizes.map((size, i) => (i === index ? ([...size] as [number, number]) : size));
    next[index][axis] = value;
    onChange(next);
  };

  return (
    <div>
      <span className="mb-1.5 block text-xs font-medium text-subtle">{label}</span>
      <div className="space-y-2">
        {sizes.map((size, i) => (
          <div key={i} className="flex items-center gap-2">
            <input
              type="number"
              min={1}
              value={size[0]}
              onChange={(e) => updateSize(i, 0, e.target.value)}
              placeholder="width"
              className={`${inputClass} w-24`}
            />
            <span className="text-muted">×</span>
            <input
              type="number"
              min={1}
              value={size[1]}
              onChange={(e) => updateSize(i, 1, e.target.value)}
              placeholder="height"
              className={`${inputClass} w-24`}
            />
            <button
              type="button"
              onClick={() => onChange(sizes.filter((_, idx) => idx !== i))}
              disabled={sizes.length === 1}
              className="rounded-md p-1.5 text-muted transition-colors hover:bg-surface hover:text-status-failed disabled:cursor-not-allowed disabled:opacity-30"
              aria-label="Remove size"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
      <button
        type="button"
        onClick={() => onChange([...sizes, [800, 600]])}
        className="mt-2 flex items-center gap-1.5 text-xs font-medium text-accent hover:text-accent-strong"
      >
        <Plus className="h-3.5 w-3.5" />
        Add size
      </button>
    </div>
  );
}
