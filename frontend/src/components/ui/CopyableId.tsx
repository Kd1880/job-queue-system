import { Check, Copy } from "lucide-react";
import { useState, type MouseEvent } from "react";
import toast from "react-hot-toast";

import { shortId } from "../../lib/format";

interface CopyableIdProps {
  id: string;
  /** Show the full id instead of the first 8 chars. */
  full?: boolean;
  className?: string;
}

export function CopyableId({ id, full = false, className = "" }: CopyableIdProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async (event: MouseEvent) => {
    event.stopPropagation();
    try {
      await navigator.clipboard.writeText(id);
      setCopied(true);
      toast.success("Copied to clipboard");
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Couldn't copy — clipboard unavailable");
    }
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      title={id}
      className={`group inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 font-mono text-xs text-subtle transition-colors hover:bg-surface-raised hover:text-ink ${className}`}
    >
      {full ? id : shortId(id)}
      {copied ? (
        <Check className="h-3 w-3 text-status-completed" />
      ) : (
        <Copy className="h-3 w-3 opacity-0 transition-opacity group-hover:opacity-100" />
      )}
    </button>
  );
}
