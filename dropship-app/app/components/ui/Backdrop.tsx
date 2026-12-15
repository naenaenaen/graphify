import { motion, useReducedMotion } from "motion/react";
import { cx } from "./cx";

export type BackdropVariant = "app" | "hero" | "quiet";

export interface BackdropProps {
  variant?: BackdropVariant;
  className?: string;
}

const DRIFT_SECONDS: Record<BackdropVariant, [number, number]> = {
  app: [52, 44],
  hero: [40, 48],
  quiet: [60, 56],
};

/**
 * Layered designed background: aurora (two slowly drifting layers),
 * topographic contours, grain and a soft vignette. Never a flat fill.
 * Drift animates transform only and stops under reduced motion.
 */
export function Backdrop({ variant = "app", className }: BackdropProps) {
  const reduced = useReducedMotion() ?? false;
  const [primary, secondary] = DRIFT_SECONDS[variant];

  return (
    <div className={cx("df-backdrop", `df-backdrop--${variant}`, className)} aria-hidden="true">
      <motion.div
        className="df-backdrop__layer df-backdrop__aurora"
        initial={false}
        animate={
          reduced
            ? { x: 0, y: 0, scale: 1, rotate: 0 }
            : {
                x: ["0%", "3.5%", "-2.5%", "0%"],
                y: ["0%", "2%", "3%", "0%"],
                scale: [1, 1.06, 1.03, 1],
                rotate: [0, 1.5, -1, 0],
              }
        }
        transition={
          reduced
            ? { duration: 0 }
            : { duration: primary, ease: "easeInOut", repeat: Infinity, repeatType: "loop" }
        }
      />
      <motion.div
        className="df-backdrop__layer df-backdrop__aurora df-backdrop__aurora--secondary"
        initial={false}
        animate={
          reduced
            ? { x: 0, y: 0 }
            : { x: ["0%", "-3%", "2%", "0%"], y: ["0%", "-2.5%", "1.5%", "0%"] }
        }
        transition={
          reduced
            ? { duration: 0 }
            : { duration: secondary, ease: "easeInOut", repeat: Infinity, repeatType: "loop" }
        }
      />
      <div className="df-backdrop__layer df-backdrop__contours" />
      <div className="df-backdrop__layer df-backdrop__grain" />
      <div className="df-backdrop__layer df-backdrop__vignette" />
    </div>
  );
}
