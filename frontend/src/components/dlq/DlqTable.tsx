import { ChevronDown, ChevronRight, RotateCcw, ShieldCheck, Trash2 } from "lucide-react";
import { Fragment, useState } from "react";

import { useDiscardDlqMutation, useRetryDlqMutation } from "../../hooks/queries";
import { formatRelativeTime } from "../../lib/format";
import type { DlqItem } from "../../types/job";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { CopyableId } from "../ui/CopyableId";
import { EmptyState } from "../ui/EmptyState";
import { ErrorState } from "../ui/ErrorState";
import { SkeletonRow } from "../ui/Skeleton";
import { TypeBadge } from "../ui/TypeBadge";
import { ErrorLogList } from "./ErrorLogList";

interface DlqTableProps {
  jobs: DlqItem[] | undefined;
  isLoading: boolean;
  isError: boolean;
  errorMessage?: string;
  onRetryFetch: () => void;
}

const COLUMNS = ["Job ID", "Type", "Failed", "Attempts", "Actions"];

type PendingAction = { job: DlqItem; kind: "retry" | "discard" };

export function DlqTable({ jobs, isLoading, isError, errorMessage, onRetryFetch }: DlqTableProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);

  const retryMutation = useRetryDlqMutation();
  const discardMutation = useDiscardDlqMutation();
  const isActing = retryMutation.isPending || discardMutation.isPending;

  const confirmAction = () => {
    if (!pendingAction) return;
    const { job, kind } = pendingAction;
    if (kind === "retry") {
      retryMutation.mutate(job.job_id, { onSuccess: () => setPendingAction(null) });
    } else {
      discardMutation.mutate(job.job_id, { onSuccess: () => setPendingAction(null) });
    }
  };

  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] border-collapse text-sm">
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
            {isLoading && Array.from({ length: 4 }, (_, i) => <SkeletonRow key={i} columns={COLUMNS.length} />)}

            {!isLoading && isError && (
              <tr>
                <td colSpan={COLUMNS.length}>
                  <ErrorState message={errorMessage} onRetry={onRetryFetch} />
                </td>
              </tr>
            )}

            {!isLoading && !isError && jobs?.length === 0 && (
              <tr>
                <td colSpan={COLUMNS.length}>
                  <EmptyState
                    icon={ShieldCheck}
                    title="Dead letter queue is empty"
                    description="Permanently failed jobs will show up here for triage."
                  />
                </td>
              </tr>
            )}

            {!isLoading &&
              !isError &&
              jobs?.map((job) => {
                const expanded = expandedId === job.dlq_id;
                return (
                  <Fragment key={job.dlq_id}>
                    <tr
                      onClick={() => setExpandedId(expanded ? null : job.dlq_id)}
                      className="cursor-pointer transition-colors hover:bg-surface-raised"
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5">
                          {expanded ? (
                            <ChevronDown className="h-3.5 w-3.5 text-muted" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5 text-muted" />
                          )}
                          <CopyableId id={job.job_id} />
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <TypeBadge type={job.type} />
                      </td>
                      <td className="px-4 py-3 text-subtle" title={job.failed_at}>
                        {formatRelativeTime(job.failed_at)}
                      </td>
                      <td className="px-4 py-3 text-subtle">{job.error_log.length}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() => setPendingAction({ job, kind: "retry" })}
                            disabled={isActing}
                            className="flex items-center gap-1.5 rounded-md border border-border-strong px-2.5 py-1.5 text-xs font-medium text-subtle transition-colors hover:border-accent/50 hover:text-accent disabled:opacity-40"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            Retry
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingAction({ job, kind: "discard" })}
                            disabled={isActing}
                            className="flex items-center gap-1.5 rounded-md border border-status-failed/30 px-2.5 py-1.5 text-xs font-medium text-status-failed transition-colors hover:bg-status-failed-soft disabled:opacity-40"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Discard
                          </button>
                        </div>
                      </td>
                    </tr>
                    {expanded && (
                      <tr>
                        <td colSpan={COLUMNS.length} className="bg-canvas/50 px-4 py-4">
                          <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted">
                            Error log — every attempt
                          </p>
                          <ErrorLogList errors={job.error_log} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
          </tbody>
        </table>
      </div>

      <ConfirmDialog
        open={pendingAction !== null}
        title={pendingAction?.kind === "retry" ? "Retry this job?" : "Discard this job?"}
        description={
          pendingAction?.kind === "retry"
            ? "It will be reset to pending and re-queued for another attempt."
            : "It will be permanently removed from the dead letter queue. The job's row stays 'failed'."
        }
        confirmLabel={pendingAction?.kind === "retry" ? "Retry job" : "Discard job"}
        danger={pendingAction?.kind === "discard"}
        loading={isActing}
        onConfirm={confirmAction}
        onCancel={() => setPendingAction(null)}
      />
    </>
  );
}
