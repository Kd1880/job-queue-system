import type { ImageOperation, ImageProcessorPayload } from "../../types/job";
import { CheckboxGroup } from "./CheckboxGroup";
import { FormField, inputClass } from "./FormField";
import { SizeListEditor } from "./SizeListEditor";

const OPERATIONS: readonly ImageOperation[] = ["resize", "compress", "convert", "thumbnail"];
const FORMATS = ["webp", "jpeg", "png"] as const;

interface ImageProcessorFieldsProps {
  value: ImageProcessorPayload;
  onChange: (value: ImageProcessorPayload) => void;
}

export function ImageProcessorFields({ value, onChange }: ImageProcessorFieldsProps) {
  const showResizeEditor = value.operations.includes("resize");
  const showThumbnailSize = value.operations.includes("thumbnail") || value.generate_thumbnail;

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

      <CheckboxGroup
        label="Operations"
        options={OPERATIONS}
        selected={value.operations}
        onChange={(operations) => onChange({ ...value, operations })}
      />

      {showResizeEditor && (
        <SizeListEditor
          label="Resize dimensions (width × height)"
          sizes={value.resize_dimensions ?? [[800, 600]]}
          onChange={(resize_dimensions) => onChange({ ...value, resize_dimensions })}
        />
      )}

      <div className="grid grid-cols-2 gap-4">
        <FormField label="Convert to">
          <select
            value={value.convert_to ?? "webp"}
            onChange={(e) => onChange({ ...value, convert_to: e.target.value })}
            className={inputClass}
          >
            {FORMATS.map((format) => (
              <option key={format} value={format}>
                {format.toUpperCase()}
              </option>
            ))}
          </select>
        </FormField>

        <FormField label={`Quality (${value.quality ?? 85})`}>
          <input
            type="range"
            min={1}
            max={100}
            value={value.quality ?? 85}
            onChange={(e) => onChange({ ...value, quality: Number(e.target.value) })}
            className="mt-2.5 w-full accent-accent"
          />
        </FormField>
      </div>

      <label className="flex items-center gap-2 text-sm text-subtle">
        <input
          type="checkbox"
          checked={value.generate_thumbnail ?? false}
          onChange={(e) => onChange({ ...value, generate_thumbnail: e.target.checked })}
          className="h-4 w-4 rounded border-border-strong accent-accent"
        />
        Generate thumbnail
      </label>

      {showThumbnailSize && (
        <div className="flex items-center gap-2">
          <input
            type="number"
            min={1}
            value={value.thumbnail_size?.[0] ?? 150}
            onChange={(e) =>
              onChange({
                ...value,
                thumbnail_size: [Number(e.target.value) || 1, value.thumbnail_size?.[1] ?? 150],
              })
            }
            className={`${inputClass} w-24`}
          />
          <span className="text-muted">×</span>
          <input
            type="number"
            min={1}
            value={value.thumbnail_size?.[1] ?? 150}
            onChange={(e) =>
              onChange({
                ...value,
                thumbnail_size: [value.thumbnail_size?.[0] ?? 150, Number(e.target.value) || 1],
              })
            }
            className={`${inputClass} w-24`}
          />
          <span className="text-xs text-muted">thumbnail size</span>
        </div>
      )}
    </div>
  );
}
