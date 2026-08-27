import { useEffect, useRef, useState } from "react";

import { formatNumber } from "../../lib/format";

interface StatNumberProps {
  value: number;
  className?: string;
  durationMs?: number;
}

/** Tweens toward `value` whenever it changes, instead of a jarring jump cut. */
export function StatNumber({ value, className = "", durationMs = 500 }: StatNumberProps) {
  const [display, setDisplay] = useState(value);
  const fromRef = useRef(value);
  const frameRef = useRef<number>();

  useEffect(() => {
    const from = fromRef.current;
    const to = value;
    if (from === to) return;

    const start = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / durationMs);
      const eased = 1 - (1 - progress) * (1 - progress);
      setDisplay(Math.round(from + (to - from) * eased));
      if (progress < 1) {
        frameRef.current = requestAnimationFrame(tick);
      } else {
        fromRef.current = to;
      }
    };
    frameRef.current = requestAnimationFrame(tick);

    return () => {
      if (frameRef.current !== undefined) cancelAnimationFrame(frameRef.current);
    };
  }, [value, durationMs]);

  return <span className={className}>{formatNumber(display)}</span>;
}
