import type { ConnectionStatus } from "../../hooks/useWebSocket";

const LABEL: Record<ConnectionStatus, string> = {
  connected: "Live",
  connecting: "Connecting…",
  disconnected: "Reconnecting…",
};

const DOT_CLASS: Record<ConnectionStatus, string> = {
  connected: "bg-status-completed",
  connecting: "bg-status-pending",
  disconnected: "bg-status-failed",
};

export function ConnectionDot({ status }: { status: ConnectionStatus }) {
  return (
    <div className="flex items-center gap-2 rounded-full border border-border-strong bg-surface-raised px-3 py-1.5 text-xs font-medium text-subtle">
      <span className="relative flex h-2 w-2">
        {status !== "disconnected" && (
          <span
            className={`absolute inline-flex h-full w-full animate-pulse-ring rounded-full ${DOT_CLASS[status]}`}
          />
        )}
        <span className={`relative inline-flex h-2 w-2 rounded-full ${DOT_CLASS[status]}`} />
      </span>
      {LABEL[status]}
    </div>
  );
}
