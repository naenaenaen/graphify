// Legal and support facts shared by /privacy, /terms, /support, the landing
// footer and the in-app Settings footer. Client-safe: no server imports.
//
// HONESTY RULE: every fact here is stated in the public legal pages. Change it
// here (and only here) when the owner changes it.

export const APP_NAME = "DropFlow";

/** Operator of the app, as named in the legal pages. */
export const OPERATOR_NAME = "DropFlow";
export const OPERATOR_COUNTRY = "the United States";

export const SUPPORT_EMAIL = "supportdropflow@proton.me";
export const SUPPORT_MAILTO = `mailto:${SUPPORT_EMAIL}`;
export const SUPPORT_RESPONSE_TIME = "within 2 business days";

/** Effective date of the current Privacy policy and Terms of service. */
export const LEGAL_EFFECTIVE_DATE = "December 15, 2026";

export interface LegalLink {
  href: string;
  /** Short label for footers. */
  label: string;
  /** Full page name, where there is room. */
  longLabel: string;
}

export const LEGAL_LINKS: LegalLink[] = [
  { href: "/privacy", label: "Privacy", longLabel: "Privacy policy" },
  { href: "/terms", label: "Terms", longLabel: "Terms of service" },
  { href: "/support", label: "Support", longLabel: "Help and support" },
];
