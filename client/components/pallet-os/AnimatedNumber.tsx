import { useLayoutEffect, useRef } from "react";
import { animate, useReducedMotion } from "framer-motion";
import { formatCount } from "@/lib/format";

/** Counts up on first paint, then rolls from the old value to the new one when live data changes it. */
export default function AnimatedNumber({
  value,
  format = formatCount,
  from = 0,
  className,
}: {
  value: number;
  format?: (value: number) => string;
  from?: number;
  className?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const shown = useRef(from);
  const reduced = useReducedMotion();

  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    if (reduced || shown.current === value) {
      shown.current = value;
      node.textContent = format(value);
      return;
    }
    node.textContent = format(Math.round(shown.current));
    const controls = animate(shown.current, value, {
      duration: 0.9,
      ease: [0.22, 1, 0.36, 1],
      onUpdate: (next) => {
        shown.current = next;
        node.textContent = format(Math.round(next));
      },
      onComplete: () => {
        shown.current = value;
        node.textContent = format(value);
      },
    });
    return () => controls.stop();
    // `format` is a pure formatter; a new function identity must not restart the roll.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, reduced]);

  return (
    <span ref={ref} className={`tabular-nums ${className || ""}`}>
      {format(value)}
    </span>
  );
}
