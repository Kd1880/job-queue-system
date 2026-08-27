import { RecentJobsList } from "../components/dashboard/RecentJobsList";
import { StatCardsRow } from "../components/dashboard/StatCardsRow";
import { StatusDonut } from "../components/dashboard/StatusDonut";
import { ThroughputChart } from "../components/dashboard/ThroughputChart";

export function DashboardPage() {
  return (
    <div className="space-y-6">
      <StatCardsRow />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <ThroughputChart />
        </div>
        <StatusDonut />
      </div>
      <RecentJobsList />
    </div>
  );
}
