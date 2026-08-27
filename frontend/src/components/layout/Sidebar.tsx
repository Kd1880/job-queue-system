import { Activity, LayoutDashboard, ListTodo, Send, Skull } from "lucide-react";
import { NavLink } from "react-router-dom";

import { useStatsQuery } from "../../hooks/queries";

const NAV_ITEMS = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard, end: true },
  { to: "/queue", label: "Jobs", icon: ListTodo, end: false },
  { to: "/submit", label: "Submit", icon: Send, end: false },
  { to: "/dlq", label: "Dead Letter Queue", icon: Skull, end: false },
] as const;

export function Sidebar() {
  const { data: stats } = useStatsQuery();
  const dlqCount = stats?.dlq_count ?? 0;

  return (
    <aside className="flex h-full w-60 flex-col border-r border-border bg-sidebar">
      <div className="flex items-center gap-2 px-5 py-5">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent/15">
          <Activity className="h-4 w-4 text-accent" />
        </div>
        <div>
          <p className="text-sm font-semibold text-ink">Relay</p>
          <p className="text-[11px] text-muted">Job Queue Dashboard</p>
        </div>
      </div>

      <nav className="flex-1 space-y-1 px-3">
        {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              `flex items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                isActive
                  ? "bg-accent/15 text-accent"
                  : "text-subtle hover:bg-surface-raised hover:text-ink"
              }`
            }
          >
            <span className="flex items-center gap-2.5">
              <Icon className="h-4 w-4" />
              {label}
            </span>
            {label === "Dead Letter Queue" && dlqCount > 0 && (
              <span className="rounded-full bg-status-dead px-1.5 py-0.5 text-[10px] font-semibold text-white">
                {dlqCount}
              </span>
            )}
          </NavLink>
        ))}
      </nav>

      <div className="border-t border-border px-5 py-4 text-[11px] text-muted">
        FastAPI · Redis · Postgres
      </div>
    </aside>
  );
}
