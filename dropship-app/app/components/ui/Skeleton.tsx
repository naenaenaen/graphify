import type { CSSProperties } from "react";
import { cx } from "./cx";

export interface SkeletonProps {
  width?: number | string;
  height?: number | string;
  radius?: number | string;
  className?: string;
  style?: CSSProperties;
}

/** Shimmering placeholder for content that is loading. */
export function Skeleton({ width = "100%", height = 14, radius = 8, className, style }: SkeletonProps) {
  return (
    <span
      className={cx("df-skeleton", className)}
      style={{ width, height, borderRadius: radius, ...style }}
      aria-hidden="true"
    />
  );
}

/** A few lines of text-shaped skeleton. */
export function SkeletonText({ lines = 3, className }: { lines?: number; className?: string }) {
  return (
    <span className={cx("df-stack", className)} style={{ ["--df-gap" as string]: "8px" }} aria-hidden="true">
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} width={i === lines - 1 ? "62%" : "100%"} height={12} />
      ))}
    </span>
  );
}
