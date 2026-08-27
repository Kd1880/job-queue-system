interface ErrorLogListProps {
  errors: string[];
}

export function ErrorLogList({ errors }: ErrorLogListProps) {
  return (
    <ol className="space-y-2">
      {errors.map((message, i) => (
        <li key={i} className="flex gap-3 rounded-lg border border-border bg-canvas p-3">
          <span className="shrink-0 text-xs font-medium text-muted">Attempt {i + 1}</span>
          <span className="font-mono text-xs text-status-failed">{message}</span>
        </li>
      ))}
    </ol>
  );
}
