import { useId, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { ChartTooltip, type TooltipRow } from "./ChartTooltip";
import { linearScale, useElementWidth } from "./chartUtils";

export interface BarItem {
  id: string;
  label: string;
  sublabel?: string;
  /** Identity dot colour (e.g. supplier hue). The bar itself stays one hue. */
  dot?: string;
  value: number;
  tooltip: TooltipRow[];
}

interface BarListProps {
  items: BarItem[];
  formatValue: (v: number) => string;
  ariaLabel: string;
  /** Label for negative values in text ("loss"), so sign never relies on colour. */
  negativeWord?: string;
}

const ROW = 52;
const BAR = 20;
const LABEL_W = 148;
const VALUE_W = 92;

/** Rounded data-end, square at the baseline, growing left or right of it. */
function barPath(x0: number, x1: number, yTop: number, h: number) {
  const r = Math.min(4, Math.abs(x1 - x0) / 2, h / 2);
  if (Math.abs(x1 - x0) < 0.5) return "";
  if (x1 >= x0) {
    return `M${x0},${yTop}H${x1 - r}Q${x1},${yTop} ${x1},${yTop + r}V${yTop + h - r}Q${x1},${yTop + h} ${x1 - r},${yTop + h}H${x0}Z`;
  }
  return `M${x0},${yTop}H${x1 + r}Q${x1},${yTop} ${x1},${yTop + r}V${yTop + h - r}Q${x1},${yTop + h} ${x1 + r},${yTop + h}H${x0}Z`;
}

/**
 * Horizontal ranked bars with the value at the tip, one hue, a zero baseline
 * (bars cross it for losses), per-bar hover/focus tooltips and a spring
 * grow-in from the baseline. Each row is a single keyboard stop.
 */
export function BarList({ items, formatValue, ariaLabel, negativeWord = "loss" }: BarListProps) {
  const reduce = useReducedMotion();
  const [wrapRef, width] = useElementWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const tipId = useId();

  const height = Math.max(ROW, items.length * ROW) + 4;
  const min = Math.min(0, ...items.map((i) => i.value));
  const max = Math.max(0, ...items.map((i) => i.value));
  const plotL = LABEL_W;
  const plotR = Math.max(plotL + 60, width - VALUE_W);
  // Losses grow left of the zero line (domain includes them); every value
  // label sits just right of the bar end or the zero line.
  const x = linearScale(min, max || 1, plotL, plotR);
  const zero = x(0);

  const activeItem = active !== null ? items[active] : null;

  return (
    <div ref={wrapRef} className="df-chart df-bar-list">
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="df-chart__svg">
        <line x1={zero} x2={zero} y1={2} y2={height - 2} className="df-chart__baseline" aria-hidden />
        <g role="list" aria-label={ariaLabel}>
          {items.map((it, i) => {
            const yTop = i * ROW + (ROW - BAR) / 2 + 2;
            const x1 = x(it.value);
            const neg = it.value < 0;
            const valueText = neg ? `${formatValue(it.value)} ${negativeWord}` : formatValue(it.value);
            const isActive = active === i;
            return (
              <g
                key={it.id}
                role="listitem"
                tabIndex={0}
                className={`df-bar-list__row${isActive ? " is-active" : ""}`}
                aria-label={`${it.label}: ${valueText}. ${it.tooltip.map((r) => `${r.label} ${r.value}`).join(", ")}`}
                aria-describedby={isActive ? tipId : undefined}
                onPointerEnter={() => setActive(i)}
                onPointerLeave={() => setActive(null)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setActive(null);
                }}
              >
                <rect x={0} y={i * ROW + 2} width={width} height={ROW} className="df-bar-list__hit" rx={10} />
                {it.dot ? <circle cx={8} cy={i * ROW + ROW / 2 - 4} r={4} fill={it.dot} aria-hidden /> : null}
                <text x={it.dot ? 20 : 4} y={i * ROW + ROW / 2 - 4} dy="0.32em" className="df-bar-list__label">
                  {it.label}
                </text>
                {it.sublabel ? (
                  <text x={it.dot ? 20 : 4} y={i * ROW + ROW / 2 + 13} dy="0.32em" className="df-chart__tick">
                    {it.sublabel}
                  </text>
                ) : null}
                <motion.path
                  d={barPath(zero, x1, yTop, BAR)}
                  className={neg ? "df-bar-list__bar is-negative" : "df-bar-list__bar"}
                  style={{ transformOrigin: `${zero}px ${yTop + BAR / 2}px`, transformBox: "view-box" }}
                  initial={reduce ? { opacity: 0 } : { scaleX: 0, opacity: 1 }}
                  animate={reduce ? { opacity: 1 } : { scaleX: 1, opacity: 1 }}
                  transition={
                    reduce ? { duration: 0.2 } : { type: "spring", stiffness: 220, damping: 28, delay: i * 0.05 }
                  }
                />
                <text
                  x={Math.max(x1, zero) + 8}
                  y={yTop + BAR / 2}
                  dy="0.32em"
                  textAnchor="start"
                  className="df-bar-list__value"
                >
                  {formatValue(it.value)}
                </text>
              </g>
            );
          })}
        </g>
      </svg>
      <ChartTooltip
        id={tipId}
        open={!!activeItem}
        x={activeItem ? Math.max(x(activeItem.value), zero) : 0}
        y={active !== null ? active * ROW + 6 : 0}
        bounds={width}
        title={activeItem?.label ?? ""}
        rows={activeItem?.tooltip ?? []}
      />
    </div>
  );
}
