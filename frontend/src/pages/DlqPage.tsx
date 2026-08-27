import { useState } from "react";

import { DlqTable } from "../components/dlq/DlqTable";
import { Card } from "../components/ui/Card";
import { Pagination } from "../components/ui/Pagination";
import { useDlqQuery } from "../hooks/queries";
import { DLQ_PAGE_SIZE } from "../lib/config";

export function DlqPage() {
  const [offset, setOffset] = useState(0);
  const { data, isLoading, isError, error, refetch } = useDlqQuery({ limit: DLQ_PAGE_SIZE, offset });

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">
        Jobs that exhausted every retry attempt and were moved here for manual review.
      </p>
      <Card padded={false}>
        <DlqTable
          jobs={data?.jobs}
          isLoading={isLoading}
          isError={isError}
          errorMessage={error instanceof Error ? error.message : undefined}
          onRetryFetch={() => refetch()}
        />
        {data && data.total > 0 && (
          <Pagination total={data.total} limit={DLQ_PAGE_SIZE} offset={offset} onOffsetChange={setOffset} />
        )}
      </Card>
    </div>
  );
}
