import { AlertCircle } from "lucide-react";

import { useJobQuery } from "../../hooks/queries";
import { formatDuration } from "../../lib/format";
import { Drawer } from "../ui/Drawer";
import { CopyableId } from "../ui/CopyableId";
import { ErrorState } from "../ui/ErrorState";
import { JsonView } from "../ui/JsonView";
import { Skeleton } from "../ui/Skeleton";
import { StatusBadge } from "../ui/StatusBadge";
import { TypeBadge } from "../ui/TypeBadge";
import { Timeline } from "./Timeline";

interface JobDetailDrawerProps {
  jobId: string | null;
  onClose: () => void;
}

export function JobDetailDrawer({ jobId, onClose }: JobDetailDrawerProps) {
  const { data: job, isLoading, isError, error, refetch } = useJobQuery(jobId);

  return (
    <Drawer open={jobId !== null} onClose={onClose} title="Job Detail">
      {isLoading && (
        <div className="space-y-4">
          <Skeleton className="h-6 w-40" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-32 w-full" />
        </div>
      )}
      {isError && (
        <ErrorState message={error instanceof Error ? error.message : undefined} onRetry={() => refetch()} />
      )}
      {!isLoading && !isError && job && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center gap-2">
            <TypeBadge type={job.type} />
            <StatusBadge status={job.status} />
            {job.retry_count > 0 && (
              <span className="text-xs text-muted">retried {job.retry_count}×</span>
            )}
          </div>

          <div>
            <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted">Job ID</p>
            <CopyableId id={job.job_id} full className="bg-surface-raised" />
          </div>

          <div>
            <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted">Duration</p>
            <p className="text-sm text-ink">{formatDuration(job.started_at, job.completed_at)}</p>
          </div>

          <div>
            <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted">Timeline</p>
            <Timeline job={job} />
          </div>

          {job.error_message && (
            <div className="flex gap-2 rounded-lg border border-status-failed/30 bg-status-failed-soft p-3">
              <AlertCircle className="h-4 w-4 shrink-0 text-status-failed" />
              <p className="text-sm text-status-failed">{job.error_message}</p>
            </div>
          )}

          <div>
            <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted">Payload</p>
            <JsonView value={job.payload} />
          </div>

          <div>
            <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted">Result</p>
            <JsonView value={job.result} />
          </div>
        </div>
      )}
    </Drawer>
  );
}
