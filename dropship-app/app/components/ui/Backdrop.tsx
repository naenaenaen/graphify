import { cx } from "./cx";

export type BackdropVariant = "app" | "hero" | "quiet";

export interface BackdropProps {
  variant?: BackdropVariant;
  className?: string;
}

/**
 * Soft light field at the top of a page: a white-to-canvas wash, a restrained
 * brand glow, hairline contours and grain. It sits at the top of its
 * (position: relative) container and fades to transparent through a long
 * mask, so the page below is the container's flat canvas and there is never
 * a hard seam. Static by design: Apple pages animate on scroll reveal only.
 */
export function Backdrop({ variant = "app", className }: BackdropProps) {
  return (
    <div className={cx("df-backdrop", `df-backdrop--${variant}`, className)} aria-hidden="true">
      <div className="df-backdrop__layer df-backdrop__aurora" />
      <div className="df-backdrop__layer df-backdrop__contours" />
      <div className="df-backdrop__layer df-backdrop__grain" />
    </div>
  );
}
