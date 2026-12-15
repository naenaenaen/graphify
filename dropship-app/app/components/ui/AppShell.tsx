import type { ReactNode } from "react";
import { Backdrop, type BackdropVariant } from "./Backdrop";
import { cx } from "./cx";

export interface AppShellProps {
  children: ReactNode;
  backdrop?: BackdropVariant;
  className?: string;
}

/**
 * Wraps a page in the backdrop and a centred 1200px content column. App pages
 * sit on #F5F5F7 with white cards; backdrop="hero" uses the white canvas.
 */
export function AppShell({ children, backdrop = "app", className }: AppShellProps) {
  return (
    <div className={cx("df-root df-shell", `df-shell--${backdrop}`, className)}>
      <Backdrop variant={backdrop} />
      <main className="df-shell__content">{children}</main>
    </div>
  );
}
