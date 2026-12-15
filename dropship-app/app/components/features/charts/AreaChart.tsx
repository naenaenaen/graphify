import { useCallback, useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { motion, useReducedMotion } from "motion/react";
import { ChartTooltip, type TooltipRow } from "./ChartTooltip";
import { linearScale, monotonePath, niceTicks, useElementWidth, formatDayKey } from "./chartUtils";

export interface AreaDatum {
  /** Day key "YYYY-MM-DD" (already in the shop's timezone). */
  key: string;
  value: number;
  /** Extra tooltip rows (e.g. revenue and profit for that day). */
  extra?: TooltipRow[];
}

interface AreaChartProps {
  data: AreaDatum[];
  /** Series name, used in the tooltip and accessible labels ("Orders"). */
  seriesLabel: string;
  formatValue: (v: number) => string;
  formatAxis?: (v: number) => string;
  /** Counts get whole-number ticks. */
  integer?: boolean;
  height?: number;
  /** Shown over the plot when every value is zero. */
  emptyLabel?: string;
  /** Accessible summary of the whole chart. */
  ariaLabel: string;
}

const M = { top: 16, right: 16, bottom: 30 };

/**
 * Single-series area chart: smooth monotone curve, gradient wash, path
 * draw-in, snapping crosshair with tooltip, and roving-focus keyboard points
 * (Left/Right/Home/End). Reduced motion keeps the fade, drops the draw-in.
 */
export function AreaChart({
  data,
  seriesLabel,
  formatValue,
  formatAxis = formatValue,
  integer = false,
  height = 240,
  emptyLabel,
  ariaLabel,
}: AreaChartProps) {
  const reduce = useReducedMotion();
  const [wrapRef, width] = useElementWidth<HTMLDivElement>();
  const rawId = useId();
  const uid = rawId.replace(/[^a-zA-Z0-9_-]/g, "");
  const [active, setActive] = useState<number | null>(null);
  const [focusIndex, setFocusIndex] = useState(Math.max(0, data.length - 1));
  const pointRefs = useRef<(SVGCircleElement | null)[]>([]);

  const max = data.reduce((m, d) => Math.max(m, d.value), 0);
  const ticks = useMemo(() => niceTicks(0, max, 4, integer), [max, integer]);
  const top = ticks[ticks.length - 1] || 1;
  const left = Math.max(28, Math.max(...ticks.map((t) => formatAxis(t).length)) * 7 + 12);
  const innerW = Math.max(40, width - left - M.right);
  const innerH = height - M.top - M.bottom;

  const x = useMemo(
    () => linearScale(0, Math.max(1, data.length - 1), left, left + innerW),
    [data.length, left, innerW],
  );
  const y = useMemo(() => linearScale(0, top, M.top + innerH, M.top), [top, innerH]);

  const pts = useMemo(
    () =>
      data.map((d, i) => ({
        x: data.length === 1 ? left + innerW / 2 : x(i),
        y: y(d.value),
      })),
    [data, x, y, left, innerW],
  );
  const line = useMemo(() => monotonePath(pts), [pts]);
  const baseY = M.top + innerH;
  const area =
    pts.length > 1
      ? `${line}L${pts[pts.length - 1].x},${baseY}L${pts[0].x},${baseY}Z`
      : "";

  // ~6 x-axis labels, always the first and last day.
  const xLabels = useMemo(() => {
    const n = data.length;
    if (!n) return [];
    const want = Math.min(n, width < 480 ? 3 : 6);
    const out = new Set<number>();
    for (let k = 0; k < want; k++) out.add(Math.round((k * (n - 1)) / Math.max(1, want - 1)));
    return [...out];
  }, [data.length, width]);

  const nearest = useCallback(
    (px: number) => {
      if (data.length <= 1) return 0;
      const step = innerW / (data.length - 1);
      return Math.max(0, Math.min(data.length - 1, Math.round((px - left) / step)));
    },
    [data.length, innerW, left],
  );

  const onPointerMove = (e: PointerEvent<SVGRectElement>) => {
    const rect = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
    setActive(nearest(e.clientX - rect.left));
  };

  const moveFocus = (i: number) => {
    const next = Math.max(0, Math.min(data.length - 1, i));
    setFocusIndex(next);
    setActive(next);
    pointRefs.current[next]?.focus();
  };

  const onKeyDown = (e: KeyboardEvent<SVGCircleElement>, i: number) => {
    const map: Record<string, number> = {
      ArrowRight: i + 1,
      ArrowUp: i + 1,
      ArrowLeft: i - 1,
      ArrowDown: i - 1,
      Home: 0,
      End: data.length - 1,
    };
    if (e.key in map) {
      e.preventDefault();
      moveFocus(map[e.key]);
    } else if (e.key === "Escape") {
      setActive(null);
    }
  };

  const total = data.reduce((s, d) => s + d.value, 0);
  const activeDatum = active !== null ? data[active] : null;
  const activePt = active !== null ? pts[active] : null;
  const last = pts[pts.length - 1];
  const tooltipId = `${uid}-tip`;
  const drawKey = `${data.length}-${data[0]?.key ?? ""}-${total}`;

  return (
    <div ref={wrapRef} className="df-chart df-area-chart" style={{ height }}>
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role="group"
        aria-label={ariaLabel}
        className="df-chart__svg"
      >
        <defs>
          <linearGradient id={`${uid}-fill`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="var(--df-chart-1)" stopOpacity={0.22} />
            <stop offset="70%" stopColor="var(--df-chart-1)" stopOpacity={0.06} />
            <stop offset="100%" stopColor="var(--df-chart-1)" stopOpacity={0} />
          </linearGradient>
          <clipPath id={`${uid}-reveal`}>
            <motion.rect
              key={drawKey}
              x={0}
              y={0}
              width={width}
              height={height}
              style={{ transformOrigin: "0% 50%", transformBox: "fill-box" }}
              initial={{ scaleX: reduce ? 1 : 0 }}
              animate={{ scaleX: 1 }}
              transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 70, damping: 20, mass: 1 }}
            />
          </clipPath>
        </defs>

        {/* Recessive grid + y ticks */}
        <g aria-hidden>
          {ticks.map((t) => (
            <g key={t}>
              <line
                x1={left}
                x2={left + innerW}
                y1={y(t)}
                y2={y(t)}
                className={t === 0 ? "df-chart__baseline" : "df-chart__grid"}
              />
              <text x={left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="df-chart__tick">
                {formatAxis(t)}
              </text>
            </g>
          ))}
          {xLabels.map((i, k) => (
            <text
              key={data[i].key}
              x={pts[i].x}
              y={height - 8}
              textAnchor={xLabels.length > 1 && k === 0 ? "start" : k === xLabels.length - 1 && xLabels.length > 1 ? "end" : "middle"}
              className="df-chart__tick"
            >
              {formatDayKey(data[i].key)}
            </text>
          ))}
        </g>

        {/* Area wash, revealed left to right with the line */}
        {area ? (
          <motion.path
            key={`a-${drawKey}`}
            d={area}
            fill={`url(#${uid}-fill)`}
            clipPath={`url(#${uid}-reveal)`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.5 }}
            aria-hidden
          />
        ) : null}

        {/* The line draws itself in */}
        {pts.length > 1 ? (
          <motion.path
            key={`l-${drawKey}`}
            d={line}
            fill="none"
            stroke="var(--df-chart-1)"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            initial={reduce ? { opacity: 0 } : { pathLength: 0, opacity: 1 }}
            animate={reduce ? { opacity: 1 } : { pathLength: 1, opacity: 1 }}
            transition={reduce ? { duration: 0.2 } : { type: "spring", stiffness: 70, damping: 20, mass: 1 }}
            aria-hidden
          />
        ) : null}

        {/* Crosshair */}
        {activePt ? (
          <line
            x1={activePt.x}
            x2={activePt.x}
            y1={M.top}
            y2={baseY}
            className="df-chart__crosshair"
            aria-hidden
          />
        ) : null}

        {/* End marker (when nothing is active) + active marker */}
        {last && active === null ? (
          <motion.circle
            key={`e-${drawKey}`}
            cx={last.x}
            cy={last.y}
            r={4}
            className="df-chart__dot"
            initial={{ opacity: 0, scale: reduce ? 1 : 0.4 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ delay: reduce ? 0 : 0.7, type: "spring", stiffness: 500, damping: 28 }}
            aria-hidden
          />
        ) : null}
        {activePt ? (
          <circle cx={activePt.x} cy={activePt.y} r={5} className="df-chart__dot" aria-hidden />
        ) : null}

        {/* Pointer layer: the crosshair finds the X anywhere in the plot */}
        <rect
          x={left}
          y={M.top}
          width={innerW}
          height={innerH}
          fill="transparent"
          onPointerMove={onPointerMove}
          onPointerDown={onPointerMove}
          onPointerLeave={() => setActive(null)}
          aria-hidden
        />

        {/* Keyboard points: one tab stop, arrows move between days */}
        <g role="list" aria-label={`${seriesLabel} by day`}>
          {pts.map((p, i) => (
            <circle
              key={data[i].key}
              ref={(el) => {
                pointRefs.current[i] = el;
              }}
              role="listitem"
              cx={p.x}
              cy={p.y}
              r={12}
              fill="transparent"
              className="df-chart__hit"
              tabIndex={i === focusIndex ? 0 : -1}
              aria-label={`${formatDayKey(data[i].key, true)}: ${formatValue(data[i].value)} ${seriesLabel.toLowerCase()}`}
              aria-describedby={active === i ? tooltipId : undefined}
              onFocus={() => {
                setFocusIndex(i);
                setActive(i);
              }}
              onBlur={() => setActive(null)}
              onKeyDown={(e) => onKeyDown(e, i)}
              style={{ pointerEvents: "none" }}
            />
          ))}
        </g>
      </svg>

      {total === 0 && emptyLabel ? <div className="df-chart__empty">{emptyLabel}</div> : null}

      <ChartTooltip
        id={tooltipId}
        open={!!activeDatum && !!activePt}
        x={activePt?.x ?? 0}
        y={Math.max(8, (activePt?.y ?? 0) - 12)}
        bounds={width}
        title={activeDatum ? formatDayKey(activeDatum.key, true) : ""}
        rows={
          activeDatum
            ? [
                { key: "var(--df-chart-1)", label: seriesLabel, value: formatValue(activeDatum.value), strong: true },
                ...(activeDatum.extra ?? []),
              ]
            : []
        }
      />
    </div>
  );
}
