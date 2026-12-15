import { motion, useReducedMotion, type HTMLMotionProps } from "motion/react";
import type { ReactNode } from "react";
import { cx } from "./cx";
import { spring } from "./motion";

type CardTag = "div" | "section" | "article" | "li" | "aside" | "a" | "button";

export interface GlassCardProps extends Omit<HTMLMotionProps<"div">, "children"> {
  children?: ReactNode;
  padding?: "none" | "sm" | "md" | "lg";
  /** Lifts 2px on hover with a deeper shadow, and is keyboard focusable. */
  interactive?: boolean;
  as?: CardTag;
  className?: string;
  /** Only meaningful with as="a". */
  href?: string;
}

/** Frosted glass surface with an inner highlight. */
export function GlassCard({
  children,
  padding = "md",
  interactive = false,
  as = "div",
  className,
  ...rest
}: GlassCardProps) {
  const reduced = useReducedMotion() ?? false;
  const Comp = motion[as] as typeof motion.div;
  const focusable = interactive && as !== "a" && as !== "button";
  return (
    <Comp
      className={cx(
        "df-card",
        padding === "none" ? "df-card--flush" : `df-card--${padding}`,
        interactive && "df-card--interactive",
        className,
      )}
      tabIndex={focusable && rest.onClick ? 0 : undefined}
      role={focusable && rest.onClick ? "button" : undefined}
      onKeyDown={
        focusable && rest.onClick
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                (e.currentTarget as HTMLElement).click();
              }
            }
          : undefined
      }
      whileHover={interactive && !reduced ? { y: -2 } : undefined}
      whileTap={interactive && !reduced ? { y: 0, scale: 0.995 } : undefined}
      transition={spring}
      {...rest}
    >
      {children}
    </Comp>
  );
}
