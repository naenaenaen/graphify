import type { ReactNode } from "react";
import { cx } from "./cx";

export type BadgeTone = "neutral" | "accent" | "success" | "warning" | "critical";

export interface BadgeProps {
  tone?: BadgeTone;
  children: ReactNode;
  /** Show a leading status dot. */
  dot?: boolean;
  className?: string;
  title?: string;
}

export function Badge({ tone = "neutral", children, dot = false, className, title }: BadgeProps) {
  return (
    <span className={cx("df-badge", tone !== "neutral" && `df-badge--${tone}`, className)} title={title}>
      {dot ? <span className="df-badge__dot" aria-hidden="true" /> : null}
      {children}
    </span>
  );
}

export type SupplierSource = "aliexpress" | "alibaba" | "temu" | "other";

export const SOURCE_NAMES: Record<SupplierSource, string> = {
  aliexpress: "AliExpress",
  alibaba: "Alibaba",
  temu: "Temu",
  other: "Other",
};

export interface SourceBadgeProps {
  source: SupplierSource | string;
  className?: string;
}

/** Supplier chip with its hue as a small dot. Unknown sources render as "Other". */
export function SourceBadge({ source, className }: SourceBadgeProps) {
  const key: SupplierSource = source in SOURCE_NAMES ? (source as SupplierSource) : "other";
  return (
    <span className={cx("df-source", `df-source--${key}`, className)}>
      <span className="df-source__dot" aria-hidden="true" />
      {SOURCE_NAMES[key]}
    </span>
  );
}
