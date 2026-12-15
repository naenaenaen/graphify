import type { ReactNode } from "react";
import { AnimatedNumber } from "./AnimatedNumber";
import { Icon } from "./Icon";
import { cx } from "./cx";
import { formatDelta, type NumberFormat } from "./format";

export interface StatProps {
  label: ReactNode;
  value: number;
  format?: NumberFormat;
  currency?: string;
  /**
   * Change vs. previous period. A number is a ratio (0.124 -> "+12.4%") and is
   * toned green/red by sign; a string is shown as-is in a neutral pill.
   */
  delta?: number | string;
  /** Set when a decrease is good (e.g. failed orders). */
  invertDelta?: boolean;
  hint?: ReactNode;
  className?: string;
}

export function Stat({ label, value, format = "number", currency, delta, invertDelta, hint, className }: StatProps) {
  let deltaNode: ReactNode = null;
  if (typeof delta === "number" && Number.isFinite(delta)) {
    const good = invertDelta ? delta < 0 : delta > 0;
    const tone = delta === 0 ? "flat" : good ? "up" : "down";
    deltaNode = (
      <span className={cx("df-stat__delta", `df-stat__delta--${tone}`)}>
        {delta !== 0 ? (
          <Icon
            name="arrow-right"
            size={11}
            style={{ transform: `rotate(${delta > 0 ? -45 : 45}deg)` }}
          />
        ) : null}
        {formatDelta(delta)}
      </span>
    );
  } else if (typeof delta === "string" && delta) {
    deltaNode = <span className="df-stat__delta df-stat__delta--flat">{delta}</span>;
  }

  return (
    <div className={cx("df-stat", className)}>
      <span className="df-stat__label">{label}</span>
      <span className="df-stat__value">
        <AnimatedNumber value={value} format={format} currency={currency} />
      </span>
      {deltaNode}
      {hint ? <span className="df-caption df-muted">{hint}</span> : null}
    </div>
  );
}
