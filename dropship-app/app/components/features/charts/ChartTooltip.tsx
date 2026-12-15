import type { ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";

export interface TooltipRow {
  /** Short stroke key colour (CSS colour or var). Omit for plain rows. */
  key?: string;
  label: string;
  value: string;
  /** Emphasise this row's value (the number the reader came for). */
  strong?: boolean;
}

interface ChartTooltipProps {
  open: boolean;
  /** Anchor in px relative to the chart's positioned wrapper. */
  x: number;
  y: number;
  /** Wrapper width, so the tooltip flips instead of overflowing. */
  bounds: number;
  title: ReactNode;
  rows: TooltipRow[];
  id?: string;
}

/**
 * Floating glass tooltip shared by every chart. Values lead (strong ink),
 * labels follow; series are keyed with a short stroke, never a box.
 * Text is rendered as React text nodes, so untrusted names are safe.
 */
export function ChartTooltip({ open, x, y, bounds, title, rows, id }: ChartTooltipProps) {
  const reduce = useReducedMotion();
  const flip = x > bounds - 200;
  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          key="tooltip"
          id={id}
          role="status"
          aria-live="polite"
          className={`df-chart-tooltip${flip ? " df-chart-tooltip--flip" : ""}`}
          style={{ left: x, top: y }}
          initial={{ opacity: 0, y: reduce ? 0 : 4, scale: reduce ? 1 : 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.12 } }}
          transition={{ type: "spring", stiffness: 520, damping: 38, mass: 0.6 }}
        >
          <div className="df-chart-tooltip__title">{title}</div>
          <dl className="df-chart-tooltip__rows">
            {rows.map((r) => (
              <div className="df-chart-tooltip__row" key={r.label}>
                <dt>
                  {r.key ? (
                    <span className="df-chart-tooltip__key" style={{ background: r.key }} aria-hidden />
                  ) : null}
                  {r.label}
                </dt>
                <dd className={r.strong ? "is-strong" : undefined}>{r.value}</dd>
              </div>
            ))}
          </dl>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
