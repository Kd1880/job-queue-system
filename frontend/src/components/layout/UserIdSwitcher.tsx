import { Check, ChevronDown, User } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { useUserId } from "../../hooks/useUserId";
import { USER_ID_PRESETS } from "../../lib/config";

export function UserIdSwitcher() {
  const { userId, setUserId } = useUserId();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(userId);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => setDraft(userId), [userId]);

  useEffect(() => {
    if (!open) return;
    const handleClick = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener("mousedown", handleClick);
    return () => window.removeEventListener("mousedown", handleClick);
  }, [open]);

  const commit = () => {
    setUserId(draft);
    setOpen(false);
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-2 rounded-full border border-border-strong bg-surface-raised px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:border-accent/50"
      >
        <User className="h-3.5 w-3.5 text-accent" />
        <span className="font-mono">{userId}</span>
        <ChevronDown className="h-3.5 w-3.5 text-muted" />
      </button>

      {open && (
        <div className="absolute right-0 z-40 mt-2 w-64 rounded-card border border-border bg-surface-raised p-3 shadow-pop">
          <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted">
            Acting as user
          </p>
          <div className="mb-3 space-y-1">
            {USER_ID_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => {
                  setUserId(preset);
                  setOpen(false);
                }}
                className="flex w-full items-center justify-between rounded-md px-2 py-1.5 font-mono text-xs text-subtle transition-colors hover:bg-surface hover:text-ink"
              >
                {preset}
                {preset === userId && <Check className="h-3.5 w-3.5 text-accent" />}
              </button>
            ))}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              commit();
            }}
            className="flex gap-1.5"
          >
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="custom user id"
              className="w-full rounded-md border border-border-strong bg-canvas px-2 py-1.5 font-mono text-xs text-ink placeholder:text-muted focus:border-accent focus:outline-none"
            />
            <button
              type="submit"
              className="rounded-md bg-accent px-2.5 text-xs font-medium text-white hover:bg-accent-strong"
            >
              Set
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
