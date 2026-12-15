import { describe, expect, it } from "vitest";
import {
  DEFAULT_RULES,
  applyEnding,
  compareAtPrice,
  priceVariants,
  profit,
  sellingPrice,
  type PricingRules,
} from "../app/lib/pricing";
import type { ImportVariant } from "../app/lib/types";

const rules = (over: Partial<PricingRules> = {}): PricingRules => ({
  ...DEFAULT_RULES,
  ...over,
});

describe("applyEnding", () => {
  it("snaps up to the requested cents within the same dollar", () => {
    expect(applyEnding(12.3, 99)).toBe(12.99);
    expect(applyEnding(12.01, 95)).toBe(12.95);
    expect(applyEnding(7.2, 49)).toBe(7.49);
  });

  it("rolls to the next dollar instead of going below the raw price", () => {
    expect(applyEnding(12.996, 99)).toBe(13.99);
    expect(applyEnding(12.995, 99)).toBe(13.99);
    expect(applyEnding(12.6, 49)).toBe(13.49);
    expect(applyEnding(19.96, 95)).toBe(20.95);
  });

  it("keeps a price that already ends in the requested cents", () => {
    expect(applyEnding(12.99, 99)).toBe(12.99);
    expect(applyEnding(4.5, 50)).toBe(4.5);
  });

  it("supports whole-dollar endings (0 cents)", () => {
    expect(applyEnding(13, 0)).toBe(13);
    expect(applyEnding(13.01, 0)).toBe(14);
    expect(applyEnding(0.4, 0)).toBe(1);
  });

  it("handles prices under a dollar", () => {
    expect(applyEnding(0.35, 99)).toBe(0.99);
    expect(applyEnding(0.35, 25)).toBe(1.25);
  });

  it("only rounds to cents when the ending is disabled or out of range", () => {
    expect(applyEnding(12.345, -1)).toBe(12.35);
    expect(applyEnding(12.344, -1)).toBe(12.34);
    expect(applyEnding(12.345, 100)).toBe(12.35);
    expect(applyEnding(12.3, 150)).toBe(12.3);
  });

  it("never returns floating-point noise", () => {
    for (let cents = 0; cents <= 99; cents++) {
      for (const raw of [0.1, 1.07, 9.99, 10, 33.333, 249.5]) {
        const out = applyEnding(raw, cents);
        expect(out).toBeGreaterThanOrEqual(Math.round(raw * 100) / 100);
        expect(Math.round(out * 100) / 100).toBe(out);
        expect(Math.round((out % 1) * 100)).toBe(cents);
      }
    }
  });
});

describe("sellingPrice", () => {
  it("applies the default 2x multiplier with a .99 ending", () => {
    expect(sellingPrice(5, DEFAULT_RULES)).toBe(10.99);
    expect(sellingPrice(4.37, DEFAULT_RULES)).toBe(8.99);
  });

  it("adds the fixed amount after the multiplier", () => {
    expect(sellingPrice(10, rules({ priceMultiplier: 1.5, priceFixedAdd: 3 }))).toBe(18.99);
    expect(
      sellingPrice(10, rules({ priceMultiplier: 1.5, priceFixedAdd: 3, roundToCents: -1 })),
    ).toBe(18);
  });

  it("supports multipliers below 2 and fractional costs without rounding", () => {
    expect(sellingPrice(3.33, rules({ priceMultiplier: 1.3, roundToCents: -1 }))).toBe(4.33);
    expect(sellingPrice(19.99, rules({ priceMultiplier: 2.5, roundToCents: -1 }))).toBe(49.98);
  });

  it("returns 0 for zero, negative or non-finite costs", () => {
    expect(sellingPrice(0, DEFAULT_RULES)).toBe(0);
    expect(sellingPrice(-4.5, DEFAULT_RULES)).toBe(0);
    expect(sellingPrice(Number.NaN, DEFAULT_RULES)).toBe(0);
    expect(sellingPrice(Number.POSITIVE_INFINITY, DEFAULT_RULES)).toBe(0);
  });
});

describe("compareAtPrice", () => {
  it("is disabled at 0 and at multipliers of 1 or below", () => {
    expect(compareAtPrice(10.99, rules({ compareAtMultiplier: 0 }))).toBeNull();
    expect(compareAtPrice(10.99, rules({ compareAtMultiplier: 1 }))).toBeNull();
    expect(compareAtPrice(10.99, rules({ compareAtMultiplier: 0.8 }))).toBeNull();
  });

  it("multiplies the selling price and applies the same ending", () => {
    expect(compareAtPrice(10.99, rules({ compareAtMultiplier: 1.5 }))).toBe(16.99);
    expect(compareAtPrice(20, rules({ compareAtMultiplier: 1.4, roundToCents: 95 }))).toBe(28.95);
    expect(compareAtPrice(20, rules({ compareAtMultiplier: 1.25, roundToCents: -1 }))).toBe(25);
  });

  it("is always above the selling price when enabled", () => {
    const r = rules({ compareAtMultiplier: 1.1 });
    for (const price of [0.99, 4.99, 12.99, 99.99]) {
      expect(compareAtPrice(price, r)!).toBeGreaterThan(price);
    }
  });
});

describe("priceVariants and profit", () => {
  const variants: ImportVariant[] = [
    { sourceSkuId: "12000037", optionValues: ["Black"], cost: 6.2, price: 0, enabled: true },
    { sourceSkuId: "12000038", optionValues: ["White"], cost: 0, price: 0, enabled: false },
  ];

  it("prices every variant without mutating the input", () => {
    const out = priceVariants(variants, rules({ compareAtMultiplier: 1.6 }));
    expect(out[0]).toMatchObject({ price: 12.99, compareAtPrice: 20.99, sourceSkuId: "12000037" });
    expect(out[1]).toMatchObject({ price: 0, enabled: false });
    expect(variants[0].price).toBe(0);
    expect(out[0]).not.toBe(variants[0]);
  });

  it("sets compareAtPrice to null when the rule is off", () => {
    const out = priceVariants(variants, DEFAULT_RULES);
    expect(out[0].compareAtPrice).toBeNull();
  });

  it("computes profit rounded to cents", () => {
    expect(profit({ price: 12.99, cost: 6.2 })).toBe(6.79);
    expect(profit({ price: 0.3, cost: 0.1 })).toBe(0.2);
    expect(profit({ price: 5, cost: 7.25 })).toBe(-2.25);
  });
});
