import { useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { useState } from "react";
import { useLocation } from "react-router-dom";

import type { ConnectionStatus } from "../../hooks/useWebSocket";
import { ConnectionDot } from "../ui/ConnectionDot";
import { UserIdSwitcher } from "./UserIdSwitcher";

const TITLES: Record<string, string> = {
  "/": "Dashboard",
  "/queue": "Jobs",
  "/submit": "Submit Job",
  "/dlq": "Dead Letter Queue",
};

export function Topbar({ wsStatus }: { wsStatus: ConnectionStatus }) {
  const location = useLocation();
  const queryClient = useQueryClient();
  const [spinning, setSpinning] = useState(false);

  const title = TITLES[location.pathname] ?? "Relay";

  const handleRefresh = () => {
    setSpinning(true);
    queryClient.invalidateQueries();
    window.setTimeout(() => setSpinning(false), 600);
  };

  return (
    <header className="flex h-16 shrink-0 items-center justify-between border-b border-border bg-canvas/80 px-6 backdrop-blur">
      <h1 className="text-base font-semibold text-ink">{title}</h1>
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={handleRefresh}
          title="Refresh all data"
          className="flex h-8 w-8 items-center justify-center rounded-full border border-border-strong text-subtle transition-colors hover:border-accent/50 hover:text-accent"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${spinning ? "animate-spin" : ""}`} />
        </button>
        <ConnectionDot status={wsStatus} />
        <UserIdSwitcher />
      </div>
    </header>
  );
}
