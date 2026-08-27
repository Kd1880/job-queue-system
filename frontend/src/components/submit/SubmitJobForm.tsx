import { AlertCircle, Send } from "lucide-react";
import { useState, type FormEvent } from "react";

import { useSubmitJobMutation } from "../../hooks/queries";
import { useUserId } from "../../hooks/useUserId";
import { JOB_TYPE_META } from "../../lib/statusMeta";
import type {
  CsvPayload,
  DataPipelinePayload,
  EmailPayload,
  ImageProcessorPayload,
  JobSubmitRequest,
  JobType,
  ResizeImagePayload,
} from "../../types/job";
import { Button } from "../ui/Button";
import { CsvFields } from "./CsvFields";
import { DataPipelineFields } from "./DataPipelineFields";
import { EmailFields } from "./EmailFields";
import { ImageProcessorFields } from "./ImageProcessorFields";
import { JobTypeSelect } from "./JobTypeSelect";
import { ResizeImageFields } from "./ResizeImageFields";
import { validatePayload } from "./validate";

interface PayloadMap {
  send_email: EmailPayload;
  process_csv: CsvPayload;
  resize_image: ResizeImagePayload;
  image_processor: ImageProcessorPayload;
  data_pipeline: DataPipelinePayload;
}

const DEFAULT_DRAFTS: PayloadMap = {
  send_email: { to: "", subject: "", body: "" },
  process_csv: { file_path: "" },
  resize_image: { image_path: "", sizes: [[800, 600]] },
  image_processor: {
    image_path: "",
    operations: ["resize"],
    resize_dimensions: [[800, 600]],
    convert_to: "webp",
    quality: 85,
    generate_thumbnail: false,
    thumbnail_size: [150, 150],
  },
  data_pipeline: {
    file_path: "",
    operations: ["validate", "clean", "stats"],
    expected_columns: [],
    drop_duplicates: true,
    handle_nulls: "drop",
    output_format: "csv",
  },
};

function buildRequest(type: JobType, drafts: PayloadMap, userId: string): JobSubmitRequest {
  switch (type) {
    case "send_email":
      return { user_id: userId, type, payload: drafts[type] };
    case "process_csv":
      return { user_id: userId, type, payload: drafts[type] };
    case "resize_image":
      return { user_id: userId, type, payload: drafts[type] };
    case "image_processor":
      return { user_id: userId, type, payload: drafts[type] };
    case "data_pipeline":
      return { user_id: userId, type, payload: drafts[type] };
  }
}

export function SubmitJobForm() {
  const { userId } = useUserId();
  const [type, setType] = useState<JobType>("send_email");
  const [drafts, setDrafts] = useState<PayloadMap>(DEFAULT_DRAFTS);
  const [validationError, setValidationError] = useState<string | null>(null);
  const submitMutation = useSubmitJobMutation();

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const request = buildRequest(type, drafts, userId);
    const error = validatePayload(request);
    if (error) {
      setValidationError(error);
      return;
    }
    setValidationError(null);
    submitMutation.mutate(request);
  };

  let fields;
  switch (type) {
    case "send_email":
      fields = (
        <EmailFields value={drafts[type]} onChange={(next) => setDrafts((d) => ({ ...d, [type]: next }))} />
      );
      break;
    case "process_csv":
      fields = <CsvFields value={drafts[type]} onChange={(next) => setDrafts((d) => ({ ...d, [type]: next }))} />;
      break;
    case "resize_image":
      fields = (
        <ResizeImageFields value={drafts[type]} onChange={(next) => setDrafts((d) => ({ ...d, [type]: next }))} />
      );
      break;
    case "image_processor":
      fields = (
        <ImageProcessorFields value={drafts[type]} onChange={(next) => setDrafts((d) => ({ ...d, [type]: next }))} />
      );
      break;
    case "data_pipeline":
      fields = (
        <DataPipelineFields value={drafts[type]} onChange={(next) => setDrafts((d) => ({ ...d, [type]: next }))} />
      );
      break;
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <div>
        <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted">Job Type</p>
        <JobTypeSelect value={type} onChange={setType} />
        <p className="mt-2 text-xs text-muted">{JOB_TYPE_META[type].description}</p>
      </div>

      <div className="border-t border-border pt-6">{fields}</div>

      {validationError && (
        <div className="flex items-center gap-2 rounded-lg border border-status-failed/30 bg-status-failed-soft px-3 py-2 text-sm text-status-failed">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {validationError}
        </div>
      )}

      <div className="flex items-center justify-between border-t border-border pt-6">
        <p className="text-xs text-muted">
          Submitting as <span className="font-mono text-subtle">{userId}</span>
        </p>
        <Button type="submit" loading={submitMutation.isPending}>
          <Send className="h-4 w-4" />
          Submit Job
        </Button>
      </div>
    </form>
  );
}
