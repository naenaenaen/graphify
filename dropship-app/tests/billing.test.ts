import { describe, expect, it } from "vitest";
import {
  BILLING_CONFIG,
  BILLING_PLANS,
  PLANS,
  aiRewriteLimit,
  canImport,
  canUseAiRewrite,
  chargeAmount,
  effectiveMonthlyPrice,
  hasFeature,
  importLimit,
} from "../app/lib/billing";

describe("plan prices", () => {
  it("charges the published monthly prices", () => {
    expect(chargeAmount("starter", "monthly")).toBe(0);
    expect(chargeAmount("pro", "monthly")).toBe(9.99);
    expect(chargeAmount("scale", "monthly")).toBe(18.99);
  });

  it("charges ten months for a year", () => {
    expect(chargeAmount("pro", "annual")).toBe(99.9);
    expect(chargeAmount("scale", "annual")).toBe(189.9);
  });

  it("floors the advertised annual per-month price", () => {
    expect(effectiveMonthlyPrice("pro", "annual")).toBe(8.32);
    expect(effectiveMonthlyPrice("scale", "annual")).toBe(15.82);
  });

  it("passes the same amounts to Shopify Billing", () => {
    expect(BILLING_CONFIG[BILLING_PLANS.PRO_MONTHLY].lineItems[0].amount).toBe(9.99);
    expect(BILLING_CONFIG[BILLING_PLANS.PRO_ANNUAL].lineItems[0].amount).toBe(99.9);
    expect(BILLING_CONFIG[BILLING_PLANS.SCALE_MONTHLY].lineItems[0].amount).toBe(18.99);
    expect(BILLING_CONFIG[BILLING_PLANS.SCALE_ANNUAL].lineItems[0].amount).toBe(189.9);
  });
});

describe("import allowance", () => {
  it("gives Starter 100, Pro 500 and Scale unlimited", () => {
    expect(importLimit(null)).toBe(100);
    expect(importLimit("Pro Monthly")).toBe(500);
    expect(importLimit("Scale Annual")).toBeNull();
    expect(canImport("starter", 99)).toBe(true);
    expect(canImport("starter", 100)).toBe(false);
    expect(canImport("scale", 1_000_000)).toBe(true);
  });
});

describe("AI rewrite allowance", () => {
  it("matches the plan table", () => {
    expect(aiRewriteLimit("starter")).toBe(0);
    expect(aiRewriteLimit("Pro Annual")).toBe(50);
    expect(aiRewriteLimit("Scale Monthly")).toBe(100);
    expect(PLANS.pro.highlights).toContain("50 AI rewrites a month");
    expect(PLANS.scale.highlights).toContain("100 AI rewrites a month");
  });

  it("stops at the monthly limit", () => {
    expect(canUseAiRewrite("starter", 0)).toBe(false);
    expect(canUseAiRewrite("pro", 49)).toBe(true);
    expect(canUseAiRewrite("pro", 50)).toBe(false);
    expect(canUseAiRewrite("scale", 99)).toBe(true);
    expect(canUseAiRewrite("scale", 100)).toBe(false);
  });

  it("only gives AI copy to plans with an allowance", () => {
    for (const tier of ["starter", "pro", "scale"] as const) {
      expect(hasFeature(tier, "aiCopy")).toBe(PLANS[tier].aiRewritesPerMonth > 0);
    }
  });
});
