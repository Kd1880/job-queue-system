import { Inbox } from "lucide-react";
import { Link } from "react-router-dom";

import { useJobsQuery } from "../../hooks/queries";
import { RECENT_JOBS_LIMIT } from "../../lib/config";
import { formatRelativeTime } from "../../lib/format";
import { Card } from "../ui/Card";
import { CopyableId } from "../ui/CopyableId";
import { EmptyState } from "../ui/EmptyState";
import { ErrorState } from "../ui/ErrorState";
import { Skeleton } from "../ui/Skeleton";
import { StatusBadge } from "../ui/StatusBadge";
import { TypeBadge } from "../ui/TypeBadge";

export function RecentJobsList() {
  const { data, isLoading, isError, error, refetch } = useJobsQuery({ limit: RECENT_JOBS_LIMIT, offset: 0 });

  return (
    <Card
      title="Recent Jobs"
      padded={false}
      actions={
        <Link to="/queue" className="text-xs font-medium text-accent hover:text-accent-strong">
          View all
        </Link>
      }
    >
      {isLoading && (
        <div className="space-y-3 p-5">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-10 w-full" />
          ))}
        </div>
      )}
      {isError && (
        <div className="p-2">
          <ErrorState message={error instanceof Error ? error.message : undefined} onRetry={() => refetch()} />
        </div>
      )}
      {!isLoading && !isError && data?.jobs.length === 0 && (
        <EmptyState icon={Inbox} title="No jobs yet" description="Jobs you submit will show up here." />
      )}
      {!isLoading && !isError && data && data.jobs.length > 0 && (
        <ul className="divide-y divide-border">
          {data.jobs.map((job) => (
            <li key={job.job_id}>
              <Link
                to="/queue"
                className="flex items-center gap-3 px-5 py-3 transition-colors hover:bg-surface-raised"
              >
                <CopyableId id={job.job_id} />
                <TypeBadge type={job.type} />
                <StatusBadge status={job.status} className="shrink-0" />
                <span className="ml-auto shrink-0 text-xs text-muted" title={job.job_id}>
                  {formatRelativeTime(job.created_at)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
