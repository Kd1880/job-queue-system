import { useState } from "react";

import { JobDetailDrawer } from "../components/jobs/JobDetailDrawer";
import { JobFilters } from "../components/jobs/JobFilters";
import { JobsTable } from "../components/jobs/JobsTable";
import { Card } from "../components/ui/Card";
import { Pagination } from "../components/ui/Pagination";
import { useJobsQuery } from "../hooks/queries";
import { JOBS_PAGE_SIZE } from "../lib/config";
import type { JobStatus } from "../types/job";

export function JobsPage() {
  const [status, setStatus] = useState<JobStatus | undefined>(undefined);
  const [offset, setOffset] = useState(0);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);

  const { data, isLoading, isError, error, refetch } = useJobsQuery({
    status,
    limit: JOBS_PAGE_SIZE,
    offset,
  });

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <JobFilters
          status={status}
          onStatusChange={(next) => {
            setStatus(next);
            setOffset(0);
          }}
        />
      </div>

      <Card padded={false}>
        <JobsTable
          jobs={data?.jobs}
          isLoading={isLoading}
          isError={isError}
          errorMessage={error instanceof Error ? error.message : undefined}
          onRetry={() => refetch()}
          onSelect={setSelectedJobId}
        />
        {data && data.total > 0 && (
          <Pagination total={data.total} limit={JOBS_PAGE_SIZE} offset={offset} onOffsetChange={setOffset} />
        )}
      </Card>

      <JobDetailDrawer jobId={selectedJobId} onClose={() => setSelectedJobId(null)} />
    </div>
  );
}
