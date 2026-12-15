import { useId, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { ChartTooltip } from "./ChartTooltip";
import { formatCount, formatPercent, useElementWidth } from "./chartUtils";

export interface FunnelStage {
  id: string;
  label: string;
  value: number;
}

interface FunnelChartProps {
  stages: FunnelStage[];
  ariaLabel: string;
}

const LABEL_H = 22;
const BAR = 24;
const GAP = 36;
const VALUE_W = 56;

/**
 * Stage-to-stage funnel: one bar per stage scaled to the first stage, a soft
 * connector band showing what carried through, and the conversion between
 * stages printed in the gap (so the drop never relies on colour or width alone).
 */
export function FunnelChart({ stages, ariaLabel }: FunnelChartProps) {
  const reduce = useReducedMotion();
  const [wrapRef, width] = useElementWidth<HTMLDivElement>(320);
  const [active, setActive] = useState<number | null>(null);
  const tipId = useId();

  const first = stages[0]?.value ?? 0;
  const plotW = Math.max(60, width - VALUE_W);
  const w = (v: number) => (first > 0 ? Math.max(v > 0 ? 6 : 0, (v / first) * plotW) : 0);
  const rowH = LABEL_H + BAR;
  const height = stages.length * rowH + Math.max(0, stages.length - 1) * GAP + 4;
  const top = (i: number) => i * (rowH + GAP);

  const conv = (i: number) => {
    if (i === 0) return null;
    const prev = stages[i - 1].value;
    return prev > 0 ? (stages[i].value / prev) * 100 : null;
  };
  const activeStage = active !== null ? stages[active] : null;

  return (
    <div ref={wrapRef} className="df-chart df-funnel">
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="df-chart__svg">
        {/* Connectors: what carried through to the next stage */}
        {stages.slice(1).map((s, k) => {
          const i = k + 1;
          const yA = top(i - 1) + rowH;
          const yB = top(i) - 4;
          const c = conv(i);
          return (
            <g key={`c-${s.id}`} aria-hidden>
              <motion.path
                d={`M0,${yA}L${w(stages[i - 1].value)},${yA}L${w(s.value)},${yB}L0,${yB}Z`}
                className="df-funnel__connector"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ delay: reduce ? 0 : 0.15 + i * 0.08, duration: 0.4 }}
              />
              <text x={12} y={(yA + yB) / 2} dy="0.32em" className="df-funnel__conv">
                {c === null ? "No orders to convert" : `${formatPercent(c, 0)} carried through`}
              </text>
            </g>
          );
        })}

        <g role="list" aria-label={ariaLabel}>
          {stages.map((s, i) => {
            const y0 = top(i);
            const bw = w(s.value);
            const share = first > 0 ? (s.value / first) * 100 : 0;
            const c = conv(i);
            const label = `${s.label}: ${formatCount(s.value)} orders${
              i > 0 ? `, ${formatPercent(share, 0)} of received${c !== null ? `, ${formatPercent(c, 0)} from previous stage` : ""}` : ""
            }`;
            return (
              <g
                key={s.id}
                role="listitem"
                tabIndex={0}
                aria-label={label}
                aria-describedby={active === i ? tipId : undefined}
                className={`df-funnel__stage${active === i ? " is-active" : ""}`}
                onPointerEnter={() => setActive(i)}
                onPointerLeave={() => setActive(null)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
              >
                <rect x={-4} y={y0 - 2} width={width + 4} height={rowH + 4} rx={8} className="df-bar-list__hit" />
                <text x={0} y={y0 + 8} dy="0.32em" className="df-bar-list__label">
                  {s.label}
                </text>
                <rect x={0} y={y0 + LABEL_H} width={plotW} height={BAR} rx={4} className="df-funnel__track" />
                {bw > 0 ? (
                  <motion.rect
                    x={0}
                    y={y0 + LABEL_H}
                    width={bw}
                    height={BAR}
                    rx={4}
                    className="df-funnel__bar"
                    style={{ transformOrigin: "0% 50%", transformBox: "fill-box" }}
                    initial={reduce ? { opacity: 0 } : { scaleX: 0, opacity: 1 }}
                    animate={reduce ? { opacity: 1 } : { scaleX: 1, opacity: 1 }}
                    transition={
                      reduce ? { duration: 0.2 } : { type: "spring", stiffness: 220, damping: 28, delay: i * 0.08 }
                    }
                  />
                ) : null}
                <text x={plotW + 10} y={y0 + LABEL_H + BAR / 2} dy="0.32em" className="df-bar-list__value">
                  {formatCount(s.value)}
                </text>
              </g>
            );
          })}
        </g>
      </svg>
      <ChartTooltip
        id={tipId}
        open={!!activeStage}
        x={activeStage ? Math.min(w(activeStage.value), plotW) : 0}
        y={active !== null ? top(active) : 0}
        bounds={width}
        title={activeStage?.label ?? ""}
        rows={
          activeStage && active !== null
            ? [
                { key: "var(--df-chart-2)", label: "Orders", value: formatCount(activeStage.value), strong: true },
                ...(active > 0
                  ? [
                      {
                        label: "Of received",
                        value: first > 0 ? formatPercent((activeStage.value / first) * 100, 0) : "-",
                      },
                      {
                        label: "From previous stage",
                        value: conv(active) === null ? "-" : formatPercent(conv(active) as number, 0),
                      },
                    ]
                  : []),
              ]
            : []
        }
      />
    </div>
  );
}
