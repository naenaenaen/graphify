import crypto from "node:crypto";
import db from "../db.server";
import type { ShopSettings } from "@prisma/client";
import { refreshToken } from "./sources/aliexpress.server";
import type { PricingRules } from "./pricing";

export async function getSettings(shop: string): Promise<ShopSettings> {
  const existing = await db.shopSettings.findUnique({ where: { shop } });
  if (existing) return existing;
  return db.shopSettings.upsert({
    where: { shop },
    update: {},
    create: { shop, extensionToken: newExtensionToken() },
  });
}

export function newExtensionToken() {
  return `dfx_${crypto.randomBytes(24).toString("base64url")}`;
}

export function rulesFrom(s: ShopSettings): PricingRules {
  return {
    priceMultiplier: s.priceMultiplier,
    priceFixedAdd: s.priceFixedAdd,
    compareAtMultiplier: s.compareAtMultiplier,
    roundToCents: s.roundToCents,
  };
}

/**
 * Return a usable AliExpress access token for the shop, refreshing it when it
 * is within a day of expiring. Returns null when the shop hasn't connected.
 */
export async function aliexpressToken(s: ShopSettings): Promise<string | null> {
  if (!s.aliexpressAccessToken) return null;
  const soon = Date.now() + 24 * 3600 * 1000;
  if (
    s.aliexpressTokenExpiresAt &&
    s.aliexpressTokenExpiresAt.getTime() < soon &&
    s.aliexpressRefreshToken
  ) {
    try {
      const t = await refreshToken(s.aliexpressRefreshToken);
      await db.shopSettings.update({
        where: { shop: s.shop },
        data: {
          aliexpressAccessToken: t.accessToken,
          aliexpressRefreshToken: t.refreshToken ?? s.aliexpressRefreshToken,
          aliexpressTokenExpiresAt: t.expiresAt,
        },
      });
      return t.accessToken;
    } catch (e) {
      console.error("AliExpress token refresh failed", e);
    }
  }
  return s.aliexpressAccessToken;
}
