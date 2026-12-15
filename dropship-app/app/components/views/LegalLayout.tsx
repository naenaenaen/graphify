import type { ReactNode } from "react";
import { Link, useLocation } from "react-router";
import { cx, formatMoney, formatNumber } from "../ui";
import { CURRENCY, PLAN_ORDER, PLANS, chargeAmount } from "../../lib/billing";
import { LEGAL_LINKS, SUPPORT_EMAIL, SUPPORT_MAILTO } from "../../config/legal";
import "../../styles/features/legal.css";

// Shared frame for the public /privacy, /terms and /support pages: a quiet
// sticky header with the brand, a readable single column, and a footer.
// No Shopify auth, no database, no loaders: these pages must render even when
// the app's backend is down, because App Store review and merchants open them
// from outside Shopify admin.

export interface LegalTocItem {
  id: string;
  label: string;
}

export interface LegalLayoutProps {
  eyebrow: string;
  title: string;
  lead?: ReactNode;
  /** Shown under the title, for example "Effective December 15, 2026". */
  meta?: ReactNode;
  /** Optional in-page contents list. */
  toc?: LegalTocItem[];
  children: ReactNode;
}

function Brand() {
  return (
    <Link to="/" className="lg-brand" aria-label="DropFlow home">
      <span className="df-brand">
        <span className="df-brand__mark" aria-hidden="true" />
        DropFlow
      </span>
    </Link>
  );
}

function LegalNavLinks({ className, current }: { className: string; current: string }) {
  return (
    <ul className={className}>
      {LEGAL_LINKS.map((link) => (
        <li key={link.href}>
          <Link
            to={link.href}
            className={cx("lg-navlink", current === link.href && "lg-navlink--on")}
            aria-current={current === link.href ? "page" : undefined}
          >
            {link.label}
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function LegalLayout({ eyebrow, title, lead, meta, toc, children }: LegalLayoutProps) {
  const { pathname } = useLocation();
  const current = pathname.replace(/\/+$/, "") || "/";

  return (
    <div className="lg-page">
      <header className="lg-header df-bar">
        <div className="lg-container lg-header__inner">
          <Brand />
          <nav aria-label="Legal and support">
            <LegalNavLinks className="lg-header__links" current={current} />
          </nav>
        </div>
      </header>

      <main className="lg-main" id="main">
        <article className="lg-container lg-article">
          <header className="lg-hero">
            <p className="df-eyebrow lg-eyebrow">{eyebrow}</p>
            <h1 className="lg-title">{title}</h1>
            {lead ? <p className="lg-lead">{lead}</p> : null}
            {meta ? <p className="lg-meta">{meta}</p> : null}
          </header>

          {toc && toc.length ? (
            <nav className="lg-toc" aria-label="On this page">
              <p className="lg-toc__title">On this page</p>
              <ol className="lg-toc__list">
                {toc.map((item) => (
                  <li key={item.id}>
                    <a className="df-link" href={`#${item.id}`}>
                      {item.label}
                    </a>
                  </li>
                ))}
              </ol>
            </nav>
          ) : null}

          <div className="lg-prose">{children}</div>
        </article>
      </main>

      <footer className="lg-footer">
        <div className="lg-container lg-footer__inner">
          <div className="lg-footer__brand">
            <span className="df-brand">
              <span className="df-brand__mark" aria-hidden="true" />
              DropFlow
            </span>
            <span>© 2026 DropFlow. Dropshipping for Shopify.</span>
          </div>
          <div className="lg-footer__end">
            <LegalNavLinks className="lg-footer__links" current={current} />
            <a className="df-link" href={SUPPORT_MAILTO}>
              {SUPPORT_EMAIL}
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}

/** A titled section with an anchor id, for the contents list. */
export function LegalSection({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section className="lg-section" id={id} aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>{title}</h2>
      {children}
    </section>
  );
}

/** The support address as visible text plus a mailto link. */
export function SupportEmail() {
  return (
    <a className="df-link lg-email" href={SUPPORT_MAILTO}>
      {SUPPORT_EMAIL}
    </a>
  );
}

/** Plan prices and limits, straight from PLANS so the legal pages never drift from billing. */
export function PlanLimitsTable() {
  return (
    <div className="lg-table-wrap">
      <table className="lg-table">
        <caption className="df-visually-hidden">DropFlow plans, prices and monthly limits</caption>
        <thead>
          <tr>
            <th scope="col">Plan</th>
            <th scope="col">Price</th>
            <th scope="col">Imports a month</th>
            <th scope="col">AI rewrites a month</th>
          </tr>
        </thead>
        <tbody>
          {PLAN_ORDER.map((tier) => {
            const plan = PLANS[tier];
            const price =
              plan.monthlyPrice === 0
                ? "Free"
                : `${formatMoney(plan.monthlyPrice, CURRENCY)} / month or ${formatMoney(
                    chargeAmount(tier, "annual"),
                    CURRENCY,
                  )} / year`;
            return (
              <tr key={tier}>
                <th scope="row">{plan.name}</th>
                <td>{price}</td>
                <td>{plan.importsPerMonth === null ? "Unlimited" : formatNumber(plan.importsPerMonth)}</td>
                <td>{plan.aiRewritesPerMonth === 0 ? "Not included" : formatNumber(plan.aiRewritesPerMonth)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
