import type { ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";
import { cx } from "./cx";
import { gentleSpring } from "./motion";

export type EmptyArt = "import" | "orders" | "products";

export interface EmptyStateProps {
  title: ReactNode;
  body: ReactNode;
  action?: ReactNode;
  art?: EmptyArt;
  className?: string;
}

/** Illustrated empty state using the designed SVG art in /art. */
export function EmptyState({ title, body, action, art = "products", className }: EmptyStateProps) {
  const reduced = useReducedMotion() ?? false;
  return (
    <div className={cx("df-empty", className)}>
      <motion.img
        className="df-empty__art"
        src={`/art/empty-${art}.svg`}
        alt=""
        width={320}
        height={220}
        draggable={false}
        initial={reduced ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.97 }}
        animate={reduced ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
        transition={gentleSpring}
      />
      <h2 className="df-empty__title">{title}</h2>
      <p className="df-empty__body">{body}</p>
      {action ? <div className="df-empty__action">{action}</div> : null}
    </div>
  );
}
