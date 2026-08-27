import { X } from "lucide-react";
import { useState, type KeyboardEvent } from "react";

import { inputClass } from "./FormField";

interface TagInputProps {
  label: string;
  hint?: string;
  tags: string[];
  onChange: (tags: string[]) => void;
}

export function TagInput({ label, hint, tags, onChange }: TagInputProps) {
  const [draft, setDraft] = useState("");

  const commit = () => {
    const value = draft.trim();
    if (value && !tags.includes(value)) onChange([...tags, value]);
    setDraft("");
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" || event.key === ",") {
      event.preventDefault();
      commit();
    } else if (event.key === "Backspace" && draft === "" && tags.length > 0) {
      onChange(tags.slice(0, -1));
    }
  };

  return (
    <div>
      <span className="mb-1.5 block text-xs font-medium text-subtle">{label}</span>
      <div className={`${inputClass} flex flex-wrap items-center gap-1.5`}>
        {tags.map((tag) => (
          <span
            key={tag}
            className="flex items-center gap-1 rounded-md bg-surface px-2 py-0.5 font-mono text-xs text-ink"
          >
            {tag}
            <button type="button" onClick={() => onChange(tags.filter((t) => t !== tag))}>
              <X className="h-3 w-3 text-muted hover:text-status-failed" />
            </button>
          </span>
        ))}
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={handleKeyDown}
          onBlur={commit}
          placeholder={tags.length === 0 ? "type a column name, press Enter" : ""}
          className="min-w-[8rem] flex-1 bg-transparent text-sm text-ink placeholder:text-muted focus:outline-none"
        />
      </div>
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </div>
  );
}
