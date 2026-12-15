import type { ImportVariant } from "./types";

export interface PricingRules {
  priceMultiplier: number;
  priceFixedAdd: number;
  /** 0 disables compare-at prices. Applied to the final selling price. */
  compareAtMultiplier: number;
  /** -1 disables rounding; otherwise the cents every price ends in (e.g. 99). */
  roundToCents: number;
}

export const DEFAULT_RULES: PricingRules = {
  priceMultiplier: 2,
  priceFixedAdd: 0,
  compareAtMultiplier: 0,
  roundToCents: 99,
};

export function roundMoney(n: number) {
  // toPrecision strips binary noise first, so half-cents round up as a person
  // would expect (19.99 * 2.5 = 49.975 -> 49.98, not 49.97).
  return Math.round(Number((n * 100).toPrecision(12))) / 100;
}

/**
 * Snap a price so it ends in `.cents`, never going below the raw price
 * (12.30 with 99 -> 12.99, 12.995 -> 13.99).
 */
export function applyEnding(raw: number, cents: number): number {
  if (cents < 0 || cents > 99) return roundMoney(raw);
  const ending = cents / 100;
  let candidate = Math.floor(raw) + ending;
  if (candidate < roundMoney(raw)) candidate += 1;
  return roundMoney(candidate);
}

export function sellingPrice(cost: number, rules: PricingRules): number {
  if (!Number.isFinite(cost) || cost <= 0) return 0;
  const raw = cost * rules.priceMultiplier + rules.priceFixedAdd;
  return applyEnding(raw, rules.roundToCents);
}

export function compareAtPrice(
  price: number,
  rules: PricingRules,
): number | null {
  if (!rules.compareAtMultiplier || rules.compareAtMultiplier <= 1) return null;
  return applyEnding(price * rules.compareAtMultiplier, rules.roundToCents);
}

export function priceVariants(
  variants: ImportVariant[],
  rules: PricingRules,
): ImportVariant[] {
  return variants.map((v) => {
    const price = sellingPrice(v.cost, rules);
    return { ...v, price, compareAtPrice: compareAtPrice(price, rules) };
  });
}

export function profit(v: Pick<ImportVariant, "price" | "cost">): number {
  return roundMoney(v.price - v.cost);
}
