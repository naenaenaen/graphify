import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { Link } from "react-router";
import { motion, useReducedMotion } from "motion/react";
import { Icon, type IconName } from "./Icon";
import { cx } from "./cx";
import { snappySpring } from "./motion";

/**
 * primary: the one blue action per view. secondary: neutral pill.
 * outline: blue-outline secondary CTA for marketing pairs. link: blue text action.
 * ghost: quiet toolbar action. danger: destructive.
 */
export type ButtonVariant = "primary" | "secondary" | "outline" | "link" | "ghost" | "danger";
export type ButtonSize = "sm" | "md" | "lg";

type NativeButtonProps = Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  "variant" | "onAnimationStart" | "onAnimationEnd" | "onAnimationIteration" | "onDrag" | "onDragStart" | "onDragEnd" | "onDragOver"
>;

export interface ButtonProps extends NativeButtonProps {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  /** An icon name from the kit, or any node. */
  icon?: IconName | ReactNode;
  /** Trailing icon (e.g. "arrow-right"). */
  iconEnd?: IconName | ReactNode;
  /** Renders a react-router Link instead of a button. */
  href?: string;
  /** For href buttons pointing outside the app. */
  external?: boolean;
  block?: boolean;
  children?: ReactNode;
}

const MotionLink = motion.create(Link);

function renderIcon(icon: IconName | ReactNode, size: ButtonSize) {
  if (icon === undefined || icon === null || icon === false) return null;
  const px = size === "lg" ? 18 : size === "sm" ? 14 : 16;
  return typeof icon === "string" ? <Icon name={icon as IconName} size={px} /> : icon;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = "secondary",
    size = "md",
    loading = false,
    icon,
    iconEnd,
    href,
    external,
    block,
    className,
    children,
    disabled,
    type,
    ...rest
  },
  ref,
) {
  const reduced = useReducedMotion() ?? false;
  const iconOnly = !children && (icon || iconEnd);
  const classes = cx(
    "df-btn",
    `df-btn--${variant}`,
    `df-btn--${size}`,
    loading && "df-btn--loading",
    block && "df-btn--block",
    iconOnly && "df-btn--icon-only",
    className,
  );
  const press = reduced || disabled || loading ? undefined : { scale: 0.98 };
  const content = (
    <>
      {icon ? <span className="df-btn__icon">{renderIcon(icon, size)}</span> : null}
      {children ? <span className="df-btn__label">{children}</span> : null}
      {iconEnd ? <span className="df-btn__icon">{renderIcon(iconEnd, size)}</span> : null}
      {loading ? <span className="df-btn__spinner" aria-hidden="true" /> : null}
    </>
  );

  if (href && !disabled) {
    const { onClick, title, id, tabIndex } = rest;
    const ariaLabel = rest["aria-label"];
    if (external) {
      return (
        <motion.a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className={classes}
          whileTap={press}
          transition={snappySpring}
          onClick={onClick as never}
          title={title}
          id={id}
          tabIndex={tabIndex}
          aria-label={ariaLabel}
          aria-busy={loading || undefined}
        >
          {content}
        </motion.a>
      );
    }
    return (
      <MotionLink
        to={href}
        prefetch="intent"
        className={classes}
        whileTap={press}
        transition={snappySpring}
        onClick={onClick as never}
        title={title}
        id={id}
        tabIndex={tabIndex}
        aria-label={ariaLabel}
        aria-busy={loading || undefined}
      >
        {content}
      </MotionLink>
    );
  }

  return (
    <motion.button
      ref={ref}
      type={type ?? "button"}
      className={classes}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      whileTap={press}
      transition={snappySpring}
      {...rest}
    >
      {content}
    </motion.button>
  );
});
