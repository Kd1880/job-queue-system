import { Outlet } from "react-router-dom";

import { useUserId } from "../../hooks/useUserId";
import { useWebSocket } from "../../hooks/useWebSocket";
import { Sidebar } from "./Sidebar";
import { Topbar } from "./Topbar";

export function AppShell() {
  const { userId } = useUserId();
  const { status } = useWebSocket(userId);

  return (
    <div className="flex h-screen overflow-hidden bg-canvas">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar wsStatus={status} />
        <main className="flex-1 overflow-y-auto px-6 py-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
