// Shared helpers for DropFlow's hand-built SVG charts: sizing, scales, nice
// ticks, smooth monotone paths and number formatting. No chart library.

import { useEffect, useRef, useState } from "react";

/** Width of an element, tracked with ResizeObserver (SSR-safe initial value). */
export function useElementWidth<T extends HTMLElement>(initial = 640) {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(initial);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const w = Math.round(el.getBoundingClientRect().width);
      if (w > 0) setWidth(w);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

/** Linear scale from a numeric domain to a pixel range. */
export function linearScale(d0: number, d1: number, r0: number, r1: number) {
  const span = d1 - d0 || 1;
  return (v: number) => r0 + ((v - d0) / span) * (r1 - r0);
}

/** Round step to 1, 2, 2.5 or 5 x 10^n so axis ticks land on clean numbers. */
function niceStep(rough: number) {
  if (rough <= 0 || !Number.isFinite(rough)) return 1;
  const pow = Math.pow(10, Math.floor(Math.log10(rough)));
  const f = rough / pow;
  const nice = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
  return nice * pow;
}

/**
 * Clean ticks from 0 (or a negative min) to at least `max`.
 * `integer` keeps steps whole (for counts).
 */
export function niceTicks(min: number, max: number, count = 4, integer = false) {
  const lo = Math.min(0, min);
  const hi = Math.max(max, integer ? 1 : 0.01);
  let step = niceStep((hi - lo) / count);
  if (integer) step = Math.max(1, Math.ceil(step));
  const start = Math.floor(lo / step) * step;
  const ticks: number[] = [];
  for (let v = start; v < hi + step * 0.999 && ticks.length < 12; v += step) {
    ticks.push(Number(v.toFixed(6)));
  }
  return ticks;
}

export interface Pt {
  x: number;
  y: number;
}

/**
 * Monotone cubic (Fritsch-Carlson) path through points sorted by x. It never
 * overshoots, so a smooth curve can't suggest values below zero.
 */
export function monotonePath(pts: Pt[]): string {
  const n = pts.length;
  if (n === 0) return "";
  if (n === 1) return `M${pts[0].x},${pts[0].y}`;
  if (n === 2) return `M${pts[0].x},${pts[0].y}L${pts[1].x},${pts[1].y}`;

  const dx: number[] = [];
  const slope: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    dx[i] = pts[i + 1].x - pts[i].x;
    slope[i] = dx[i] === 0 ? 0 : (pts[i + 1].y - pts[i].y) / dx[i];
  }
  const m: number[] = new Array(n);
  m[0] = slope[0];
  m[n - 1] = slope[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (slope[i - 1] * slope[i] <= 0) {
      m[i] = 0;
    } else {
      const w1 = 2 * dx[i] + dx[i - 1];
      const w2 = dx[i] + 2 * dx[i - 1];
      m[i] = (w1 + w2) / (w1 / slope[i - 1] + w2 / slope[i]);
    }
  }
  let d = `M${pts[0].x},${pts[0].y}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    d += `C${pts[i].x + h},${pts[i].y + m[i] * h} ${pts[i + 1].x - h},${pts[i + 1].y - m[i + 1] * h} ${pts[i + 1].x},${pts[i + 1].y}`;
  }
  return d;
}

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

export function formatMoney(v: number, currency: string, compact = false) {
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      notation: compact && Math.abs(v) >= 10_000 ? "compact" : "standard",
      maximumFractionDigits: compact ? (Math.abs(v) >= 10_000 ? 1 : 0) : 2,
      minimumFractionDigits: compact ? 0 : 2,
    }).format(v);
  } catch {
    return `${v.toFixed(2)} ${currency}`;
  }
}

export function formatCount(v: number, compact = false) {
  return new Intl.NumberFormat("en-US", {
    notation: compact && Math.abs(v) >= 10_000 ? "compact" : "standard",
    maximumFractionDigits: compact && Math.abs(v) >= 10_000 ? 1 : 0,
  }).format(v);
}

export function formatPercent(v: number, digits = 1) {
  return `${v.toFixed(digits)}%`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-12-03" -> "Dec 3" without timezone drift (the key is already local). */
export function formatDayKey(key: string, withWeekday = false) {
  const [y, mo, d] = key.split("-").map(Number);
  if (!y || !mo || !d) return key;
  const label = `${MONTHS[mo - 1]} ${d}`;
  if (!withWeekday) return label;
  const wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date(Date.UTC(y, mo - 1, d)).getUTCDay()];
  return `${wd}, ${label}`;
}

/** Hours to a short human duration: "18 h", "3.4 days". */
export function formatDuration(hours: number) {
  if (!Number.isFinite(hours)) return "-";
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))} min`;
  if (hours < 48) return `${Math.round(hours)} h`;
  return `${(hours / 24).toFixed(1)} days`;
}

export const SPRING = { type: "spring" as const, stiffness: 380, damping: 32, mass: 0.8 };
export const SPRING_GENTLE = { type: "spring" as const, stiffness: 220, damping: 28 };
