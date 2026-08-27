import { prettyJson } from "../../lib/format";

interface JsonViewProps {
  value: unknown;
  className?: string;
}

export function JsonView({ value, className = "" }: JsonViewProps) {
  return (
    <pre
      className={`overflow-x-auto rounded-lg border border-border bg-canvas p-3 font-mono text-xs leading-relaxed text-subtle ${className}`}
    >
      {prettyJson(value)}
    </pre>
  );
}
