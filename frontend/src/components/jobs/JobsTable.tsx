import { Inbox } from "lucide-react";

import { formatDuration, formatRelativeTime } from "../../lib/format";
import type { JobDetail } from "../../types/job";
import { CopyableId } from "../ui/CopyableId";
import { EmptyState } from "../ui/EmptyState";
import { ErrorState } from "../ui/ErrorState";
import { SkeletonRow } from "../ui/Skeleton";
import { StatusBadge } from "../ui/StatusBadge";
import { TypeBadge } from "../ui/TypeBadge";

interface JobsTableProps {
  jobs: JobDetail[] | undefined;
  isLoading: boolean;
  isError: boolean;
  errorMessage?: string;
  onRetry: () => void;
  onSelect: (jobId: string) => void;
}

const COLUMNS = ["Job ID", "Type", "Status", "Retries", "Created", "Duration"];

export function JobsTable({ jobs, isLoading, isError, errorMessage, onRetry, onSelect }: JobsTableProps) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] border-collapse text-sm">
        <thead>
          <tr className="border-b border-border text-left text-xs font-medium uppercase tracking-wide text-muted">
            {COLUMNS.map((col) => (
              <th key={col} className="px-4 py-3 font-medium">
                {col}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {isLoading &&
            Array.from({ length: 6 }, (_, i) => <SkeletonRow key={i} columns={COLUMNS.length} />)}

          {!isLoading && isError && (
            <tr>
              <td colSpan={COLUMNS.length}>
                <ErrorState message={errorMessage} onRetry={onRetry} />
              </td>
            </tr>
          )}

          {!isLoading && !isError && jobs?.length === 0 && (
            <tr>
              <td colSpan={COLUMNS.length}>
                <EmptyState icon={Inbox} title="No jobs found" description="Try a different filter, or submit a new job." />
              </td>
            </tr>
          )}

          {!isLoading &&
            !isError &&
            jobs?.map((job) => (
              <tr
                key={job.job_id}
                onClick={() => onSelect(job.job_id)}
                className="cursor-pointer transition-colors hover:bg-surface-raised"
              >
                <td className="px-4 py-3">
                  <CopyableId id={job.job_id} />
                </td>
                <td className="px-4 py-3">
                  <TypeBadge type={job.type} />
                </td>
                <td className="px-4 py-3">
                  <StatusBadge status={job.status} />
                </td>
                <td className="px-4 py-3 text-subtle">{job.retry_count}</td>
                <td className="px-4 py-3 text-subtle" title={job.created_at}>
                  {formatRelativeTime(job.created_at)}
                </td>
                <td className="px-4 py-3 text-subtle">{formatDuration(job.started_at, job.completed_at)}</td>
              </tr>
            ))}
        </tbody>
      </table>
    </div>
  );
}
