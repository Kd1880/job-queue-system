import type { ResizeImagePayload } from "../../types/job";
import { FormField, inputClass } from "./FormField";
import { SizeListEditor } from "./SizeListEditor";

interface ResizeImageFieldsProps {
  value: ResizeImagePayload;
  onChange: (value: ResizeImagePayload) => void;
}

export function ResizeImageFields({ value, onChange }: ResizeImageFieldsProps) {
  return (
    <div className="space-y-4">
      <FormField label="Image path" hint="Path on the shared volume, e.g. uploads/photo.jpg">
        <input
          type="text"
          required
          value={value.image_path}
          onChange={(e) => onChange({ ...value, image_path: e.target.value })}
          placeholder="uploads/photo.jpg"
          className={`${inputClass} font-mono`}
        />
      </FormField>
      <SizeListEditor
        label="Target sizes (width × height)"
        sizes={value.sizes}
        onChange={(sizes) => onChange({ ...value, sizes })}
      />
    </div>
  );
}
