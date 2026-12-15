import type { ReactNode } from "react";
import { Link } from "react-router";
import { motion, useReducedMotion } from "motion/react";
import { Icon } from "./Icon";
import { staggerItemVariants } from "./motion";

export interface PageHeaderProps {
  eyebrow?: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  back?: { href: string; label: string };
}

export function PageHeader({ eyebrow, title, subtitle, actions, back }: PageHeaderProps) {
  const reduced = useReducedMotion() ?? false;
  return (
    <motion.header className="df-page-header" variants={staggerItemVariants(reduced)}>
      <div className="df-page-header__text">
        {back ? (
          <Link to={back.href} className="df-page-header__back" prefetch="intent">
            <Icon name="chevron-left" size={14} />
            {back.label}
          </Link>
        ) : null}
        {eyebrow ? <span className="df-eyebrow">{eyebrow}</span> : null}
        <h1 className="df-page-header__title">{title}</h1>
        {subtitle ? <p className="df-page-header__subtitle">{subtitle}</p> : null}
      </div>
      {actions ? <div className="df-page-header__actions">{actions}</div> : null}
    </motion.header>
  );
}
