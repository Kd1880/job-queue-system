import type { JobSubmitRequest } from "../../types/job";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Client-side mirror of the Pydantic validators in api/models.py. */
export function validatePayload(request: JobSubmitRequest): string | null {
  switch (request.type) {
    case "send_email": {
      const p = request.payload;
      if (!EMAIL_RE.test(p.to)) return "Enter a valid email address.";
      if (!p.subject.trim()) return "Subject is required.";
      if (!p.body.trim()) return "Body is required.";
      return null;
    }
    case "process_csv": {
      if (!request.payload.file_path.trim()) return "File path is required.";
      return null;
    }
    case "resize_image": {
      const p = request.payload;
      if (!p.image_path.trim()) return "Image path is required.";
      if (p.sizes.length === 0) return "Add at least one target size.";
      if (p.sizes.some(([w, h]) => w <= 0 || h <= 0)) return "Sizes must be positive.";
      return null;
    }
    case "image_processor": {
      const p = request.payload;
      if (!p.image_path.trim()) return "Image path is required.";
      if (p.operations.length === 0) return "Select at least one operation.";
      if (p.operations.includes("resize") && (!p.resize_dimensions || p.resize_dimensions.length === 0)) {
        return "Add at least one resize dimension.";
      }
      return null;
    }
    case "data_pipeline": {
      const p = request.payload;
      if (!p.file_path.trim()) return "File path is required.";
      if (p.operations.length === 0) return "Select at least one operation.";
      return null;
    }
    default:
      return null;
  }
}
