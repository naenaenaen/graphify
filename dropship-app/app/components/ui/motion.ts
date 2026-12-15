import type { Transition, Variants } from "motion/react";

/** Default "Claude motion" spring for controls and small surfaces. */
export const spring: Transition = { type: "spring", stiffness: 380, damping: 32, mass: 0.8 };

/** Gentle spring for large panels and page-level movement. */
export const gentleSpring: Transition = { type: "spring", stiffness: 220, damping: 28 };

/** Snappy spring for presses and pill indicators. */
export const snappySpring: Transition = { type: "spring", stiffness: 520, damping: 38, mass: 0.7 };

export const STAGGER_SECONDS = 0.04;

/** Page enter: fade + 8px rise + slight blur-to-sharp. */
export function pageVariants(reduced: boolean): Variants {
  return {
    hidden: reduced ? { opacity: 0 } : { opacity: 0, y: 8, filter: "blur(4px)" },
    show: {
      opacity: 1,
      // Always reset y and filter: SSR renders the non-reduced hidden state (useReducedMotion is
      // null on the server), so a reduced-motion client must still clear the 8px offset and blur.
      y: 0,
      filter: "blur(0px)",
      // A lingering `filter` on an ancestor would stop child glass from
      // blurring what is behind it (backdrop-filter root), so clear it.
      transitionEnd: { filter: "none" },
      transition: {
        ...gentleSpring,
        opacity: { duration: 0.28, ease: [0.16, 1, 0.3, 1] },
        filter: { duration: 0.32, ease: [0.16, 1, 0.3, 1] },
        staggerChildren: STAGGER_SECONDS,
        delayChildren: 0.02,
      },
    },
  };
}

export function staggerContainerVariants(stagger = STAGGER_SECONDS, delay = 0): Variants {
  return {
    hidden: {},
    show: { transition: { staggerChildren: stagger, delayChildren: delay } },
  };
}

/** Item enter, plus a height-collapsing exit for lists inside AnimatePresence. */
export function staggerItemVariants(reduced: boolean): Variants {
  return {
    hidden: reduced ? { opacity: 0 } : { opacity: 0, y: 8 },
    show: {
      opacity: 1,
      y: 0, // always reset: the server may have rendered the non-reduced offset
      transition: { ...spring, opacity: { duration: 0.24, ease: [0.16, 1, 0.3, 1] } },
    },
    exit: reduced
      ? { opacity: 0, transition: { duration: 0.15 } }
      : {
          opacity: 0,
          scale: 0.98,
          height: 0,
          marginTop: 0,
          marginBottom: 0,
          paddingTop: 0,
          paddingBottom: 0,
          transition: { ...spring, opacity: { duration: 0.16 } },
        },
  };
}
