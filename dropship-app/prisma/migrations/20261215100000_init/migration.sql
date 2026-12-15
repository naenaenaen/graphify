-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "isOnline" BOOLEAN NOT NULL DEFAULT false,
    "scope" TEXT,
    "expires" TIMESTAMP(3),
    "accessToken" TEXT NOT NULL,
    "userId" BIGINT,
    "firstName" TEXT,
    "lastName" TEXT,
    "email" TEXT,
    "accountOwner" BOOLEAN NOT NULL DEFAULT false,
    "locale" TEXT,
    "collaborator" BOOLEAN DEFAULT false,
    "emailVerified" BOOLEAN DEFAULT false,
    "refreshToken" TEXT,
    "refreshTokenExpires" TIMESTAMP(3),

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShopSettings" (
    "shop" TEXT NOT NULL,
    "priceMultiplier" DOUBLE PRECISION NOT NULL DEFAULT 2.0,
    "priceFixedAdd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "compareAtMultiplier" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "roundToCents" INTEGER NOT NULL DEFAULT 99,
    "defaultProductStatus" TEXT NOT NULL DEFAULT 'DRAFT',
    "defaultVendor" TEXT NOT NULL DEFAULT '',
    "shipToCountry" TEXT NOT NULL DEFAULT 'US',
    "targetCurrency" TEXT NOT NULL DEFAULT 'USD',
    "aliexpressAccessToken" TEXT,
    "aliexpressRefreshToken" TEXT,
    "aliexpressTokenExpiresAt" TIMESTAMP(3),
    "aliexpressAccount" TEXT,
    "extensionToken" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ShopSettings_pkey" PRIMARY KEY ("shop")
);

-- CreateTable
CREATE TABLE "ImportedProduct" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "sourceUrl" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "descriptionHtml" TEXT NOT NULL DEFAULT '',
    "vendor" TEXT NOT NULL DEFAULT '',
    "productType" TEXT NOT NULL DEFAULT '',
    "tags" TEXT NOT NULL DEFAULT '',
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "imagesJson" TEXT NOT NULL DEFAULT '[]',
    "optionsJson" TEXT NOT NULL DEFAULT '[]',
    "variantsJson" TEXT NOT NULL DEFAULT '[]',
    "status" TEXT NOT NULL DEFAULT 'draft',
    "shopifyProductId" TEXT,
    "lastSyncedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ImportedProduct_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierOrder" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "shopifyOrderId" TEXT NOT NULL,
    "orderName" TEXT NOT NULL,
    "customerName" TEXT NOT NULL DEFAULT '',
    "shippingJson" TEXT NOT NULL DEFAULT '{}',
    "linesJson" TEXT NOT NULL DEFAULT '[]',
    "status" TEXT NOT NULL DEFAULT 'pending',
    "supplierOrderIds" TEXT NOT NULL DEFAULT '',
    "trackingNumber" TEXT,
    "trackingCompany" TEXT,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SupplierOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiUsage" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "intent" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiUsage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ShopSettings_extensionToken_key" ON "ShopSettings"("extensionToken");

-- CreateIndex
CREATE INDEX "ImportedProduct_shop_status_idx" ON "ImportedProduct"("shop", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ImportedProduct_shop_source_sourceId_key" ON "ImportedProduct"("shop", "source", "sourceId");

-- CreateIndex
CREATE INDEX "SupplierOrder_shop_status_idx" ON "SupplierOrder"("shop", "status");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierOrder_shop_shopifyOrderId_key" ON "SupplierOrder"("shop", "shopifyOrderId");

-- CreateIndex
CREATE INDEX "AiUsage_shop_createdAt_idx" ON "AiUsage"("shop", "createdAt");

