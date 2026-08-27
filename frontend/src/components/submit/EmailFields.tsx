import type { EmailPayload } from "../../types/job";
import { FormField, inputClass } from "./FormField";

interface EmailFieldsProps {
  value: EmailPayload;
  onChange: (value: EmailPayload) => void;
}

export function EmailFields({ value, onChange }: EmailFieldsProps) {
  return (
    <div className="space-y-4">
      <FormField label="To">
        <input
          type="email"
          required
          value={value.to}
          onChange={(e) => onChange({ ...value, to: e.target.value })}
          placeholder="someone@example.com"
          className={inputClass}
        />
      </FormField>
      <FormField label="Subject">
        <input
          type="text"
          required
          value={value.subject}
          onChange={(e) => onChange({ ...value, subject: e.target.value })}
          placeholder="Weekly report"
          className={inputClass}
        />
      </FormField>
      <FormField label="Body">
        <textarea
          required
          rows={4}
          value={value.body}
          onChange={(e) => onChange({ ...value, body: e.target.value })}
          placeholder="Plain-text message body"
          className={inputClass}
        />
      </FormField>
      <FormField label="HTML body (optional)" hint="Sent as a multipart/alternative message when set">
        <textarea
          rows={3}
          value={value.html_body ?? ""}
          onChange={(e) => onChange({ ...value, html_body: e.target.value || undefined })}
          placeholder="<p>Optional rich HTML version</p>"
          className={`${inputClass} font-mono`}
        />
      </FormField>
    </div>
  );
}
