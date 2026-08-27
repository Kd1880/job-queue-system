import type { DataPipelineOperation, DataPipelinePayload } from "../../types/job";
import { CheckboxGroup } from "./CheckboxGroup";
import { FormField, inputClass } from "./FormField";
import { TagInput } from "./TagInput";

const OPERATIONS: readonly DataPipelineOperation[] = ["validate", "clean", "transform", "stats"];

interface DataPipelineFieldsProps {
  value: DataPipelinePayload;
  onChange: (value: DataPipelinePayload) => void;
}

export function DataPipelineFields({ value, onChange }: DataPipelineFieldsProps) {
  return (
    <div className="space-y-4">
      <FormField label="File path" hint="CSV or JSON on the shared volume, e.g. uploads/sales.csv">
        <input
          type="text"
          required
          value={value.file_path}
          onChange={(e) => onChange({ ...value, file_path: e.target.value })}
          placeholder="uploads/sales.csv"
          className={`${inputClass} font-mono`}
        />
      </FormField>

      <CheckboxGroup
        label="Operations"
        options={OPERATIONS}
        selected={value.operations}
        onChange={(operations) => onChange({ ...value, operations })}
      />

      {value.operations.includes("validate") && (
        <TagInput
          label="Expected columns"
          hint="Validation fails the whole file if any of these are missing"
          tags={value.expected_columns ?? []}
          onChange={(expected_columns) => onChange({ ...value, expected_columns })}
        />
      )}

      <div className="grid grid-cols-2 gap-4">
        <FormField label="Null handling">
          <select
            value={value.handle_nulls ?? "drop"}
            onChange={(e) => onChange({ ...value, handle_nulls: e.target.value as "drop" | "fill" })}
            className={inputClass}
          >
            <option value="drop">Drop rows with nulls</option>
            <option value="fill">Fill nulls (mean / empty string)</option>
          </select>
        </FormField>

        <FormField label="Output format">
          <select
            value={value.output_format ?? "csv"}
            onChange={(e) => onChange({ ...value, output_format: e.target.value as "csv" | "json" })}
            className={inputClass}
          >
            <option value="csv">CSV</option>
            <option value="json">JSON</option>
          </select>
        </FormField>
      </div>

      <label className="flex items-center gap-2 text-sm text-subtle">
        <input
          type="checkbox"
          checked={value.drop_duplicates ?? true}
          onChange={(e) => onChange({ ...value, drop_duplicates: e.target.checked })}
          className="h-4 w-4 rounded border-border-strong accent-accent"
        />
        Drop duplicate rows
      </label>
    </div>
  );
}
