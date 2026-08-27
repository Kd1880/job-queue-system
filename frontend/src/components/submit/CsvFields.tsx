import type { CsvPayload } from "../../types/job";
import { FormField, inputClass } from "./FormField";

interface CsvFieldsProps {
  value: CsvPayload;
  onChange: (value: CsvPayload) => void;
}

export function CsvFields({ value, onChange }: CsvFieldsProps) {
  return (
    <FormField label="File path" hint="Path on the shared volume, e.g. uploads/data.csv">
      <input
        type="text"
        required
        value={value.file_path}
        onChange={(e) => onChange({ file_path: e.target.value })}
        placeholder="uploads/data.csv"
        className={`${inputClass} font-mono`}
      />
    </FormField>
  );
}
