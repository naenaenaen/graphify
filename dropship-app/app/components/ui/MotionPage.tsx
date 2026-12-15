import { motion, useReducedMotion, type HTMLMotionProps } from "motion/react";
import type { ReactNode } from "react";
import { cx } from "./cx";
import { pageVariants, staggerContainerVariants, staggerItemVariants } from "./motion";

export interface MotionPageProps {
  children: ReactNode;
  className?: string;
}

/** Page enter (fade, 8px rise, blur-to-sharp) and stagger container for its children. */
export function MotionPage({ children, className }: MotionPageProps) {
  const reduced = useReducedMotion() ?? false;
  return (
    <motion.div
      className={cx("df-page", className)}
      variants={pageVariants(reduced)}
      initial="hidden"
      animate="show"
    >
      {children}
    </motion.div>
  );
}

type StaggerTag = "div" | "ul" | "ol" | "section";

export interface StaggerProps extends Omit<HTMLMotionProps<"div">, "children"> {
  children: ReactNode;
  as?: StaggerTag;
  /** Seconds between children. Default 0.04. */
  stagger?: number;
  delay?: number;
}

/** Stagger container. Children should be StaggerItem. */
export function Stagger({ children, as = "div", stagger, delay, className, ...rest }: StaggerProps) {
  const Comp = motion[as] as typeof motion.div;
  return (
    <Comp
      className={className}
      variants={staggerContainerVariants(stagger, delay)}
      initial="hidden"
      animate="show"
      {...rest}
    >
      {children}
    </Comp>
  );
}

type ItemTag = "div" | "li" | "article" | "section";

export interface StaggerItemProps extends Omit<HTMLMotionProps<"div">, "children"> {
  children?: ReactNode;
  as?: ItemTag;
  /**
   * Animate layout changes (reflow when siblings are removed). Defaults to true
   * so lists inside AnimatePresence close gaps smoothly.
   */
  layout?: boolean | "position" | "size";
}

/**
 * One staggered item. Inside <AnimatePresence> it collapses height and fades on removal
 * (give it a stable key).
 */
export function StaggerItem({ children, as = "div", layout = true, className, ...rest }: StaggerItemProps) {
  const reduced = useReducedMotion() ?? false;
  const Comp = motion[as] as typeof motion.div;
  return (
    <Comp
      className={className}
      variants={staggerItemVariants(reduced)}
      exit="exit"
      layout={reduced ? false : layout}
      {...rest}
    >
      {children}
    </Comp>
  );
}
