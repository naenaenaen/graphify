import { useId } from "react";
import { motion, useReducedMotion } from "motion/react";
import { linearScale, monotonePath } from "./chartUtils";

interface SparklineProps {
  values: number[];
  width?: number;
  height?: number;
  /** Accessible summary; the numbers themselves live beside the sparkline. */
  ariaLabel: string;
}

/**
 * Compact trend line: smooth, a soft wash, the latest point marked, and a
 * hairline at zero when the series dips into a loss.
 */
export function Sparkline({ values, width = 96, height = 28, ariaLabel }: SparklineProps) {
  const reduce = useReducedMotion();
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const pad = 4;
  if (values.length === 0) return null;
  const min = Math.min(0, ...values);
  const max = Math.max(...values, min + 1e-9);
  const x = linearScale(0, Math.max(1, values.length - 1), pad, width - pad);
  const y = linearScale(min, max === min ? min + 1 : max, height - pad, pad);
  const pts = values.map((v, i) => ({ x: values.length === 1 ? width / 2 : x(i), y: y(v) }));
  const d = monotonePath(pts);
  const last = pts[pts.length - 1];
  const area = pts.length > 1 ? `${d}L${last.x},${y(min)}L${pts[0].x},${y(min)}Z` : "";

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={ariaLabel}
      className="df-sparkline"
    >
      <defs>
        <linearGradient id={`${uid}-g`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor="var(--df-chart-1)" stopOpacity={0.18} />
          <stop offset="100%" stopColor="var(--df-chart-1)" stopOpacity={0} />
        </linearGradient>
      </defs>
      {min < 0 ? (
        <line x1={pad} x2={width - pad} y1={y(0)} y2={y(0)} className="df-chart__baseline" />
      ) : null}
      {area ? <path d={area} fill={`url(#${uid}-g)`} /> : null}
      {pts.length > 1 ? (
        <motion.path
          d={d}
          fill="none"
          stroke="var(--df-chart-1)"
          strokeWidth={1.75}
          strokeLinecap="round"
          strokeLinejoin="round"
          initial={reduce ? { opacity: 0 } : { pathLength: 0 }}
          animate={reduce ? { opacity: 1 } : { pathLength: 1 }}
          transition={reduce ? { duration: 0.2 } : { type: "spring", stiffness: 90, damping: 22 }}
        />
      ) : null}
      <circle cx={last.x} cy={last.y} r={3} className="df-chart__dot df-chart__dot--sm" />
    </svg>
  );
}
