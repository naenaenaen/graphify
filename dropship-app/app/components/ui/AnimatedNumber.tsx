import { useEffect, useRef } from "react";
import { useReducedMotion, useSpring } from "motion/react";
import { cx } from "./cx";
import { formatValue, type NumberFormat } from "./format";

export interface AnimatedNumberProps {
  value: number;
  format?: NumberFormat;
  currency?: string;
  decimals?: number;
  className?: string;
}

/**
 * Counts up to `value` with a spring on mount and springs between values
 * on change. Writes text directly to the DOM so it never re-renders React per frame.
 * Percent values are ratios (0.62 -> 62%).
 */
export function AnimatedNumber({ value, format = "number", currency = "USD", decimals, className }: AnimatedNumberProps) {
  const reduced = useReducedMotion() ?? false;
  const ref = useRef<HTMLSpanElement>(null);
  const target = Number.isFinite(value) ? value : 0;
  const spring = useSpring(0, { stiffness: 90, damping: 22, mass: 1, restDelta: 0.001 });

  useEffect(() => {
    const render = (v: number) => {
      if (!ref.current) return;
      // Integers in "number" format should not show decimals mid-animation.
      const shown = format === "number" && Number.isInteger(target) && decimals === undefined ? Math.round(v) : v;
      ref.current.textContent = formatValue(shown, format, currency, decimals ?? defaultDecimals(format, target));
    };
    const unsubscribe = spring.on("change", render);
    if (reduced) {
      spring.jump(target);
      render(target);
    } else {
      spring.set(target);
    }
    return () => unsubscribe();
  }, [target, format, currency, decimals, reduced, spring]);

  const finalText = formatValue(target, format, currency, decimals ?? defaultDecimals(format, target));
  return (
    <span className={cx("df-anim-number", className)}>
      <span className="df-visually-hidden">{finalText}</span>
      <span ref={ref} aria-hidden="true">
        {formatValue(0, format, currency, decimals ?? defaultDecimals(format, target))}
      </span>
    </span>
  );
}

function defaultDecimals(format: NumberFormat, target: number): number | undefined {
  if (format === "percent") return Math.round(Math.abs(target) * 1000) % 10 === 0 ? 0 : 1;
  if (format === "number") return Number.isInteger(target) ? 0 : 2;
  return undefined;
}
