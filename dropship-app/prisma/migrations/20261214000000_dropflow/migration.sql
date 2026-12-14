-- CreateTable
CREATE TABLE "ShopSettings" (
    "shop" TEXT NOT NULL PRIMARY KEY,
    "priceMultiplier" REAL NOT NULL DEFAULT 2.0,
    "priceFixedAdd" REAL NOT NULL DEFAULT 0,
    "compareAtMultiplier" REAL NOT NULL DEFAULT 0,
    "roundToCents" INTEGER NOT NULL DEFAULT 99,
    "defaultProductStatus" TEXT NOT NULL DEFAULT 'DRAFT',
    "defaultVendor" TEXT NOT NULL DEFAULT '',
    "shipToCountry" TEXT NOT NULL DEFAULT 'US',
    "targetCurrency" TEXT NOT NULL DEFAULT 'USD',
    "aliexpressAccessToken" TEXT,
    "aliexpressRefreshToken" TEXT,
    "aliexpressTokenExpiresAt" DATETIME,
    "aliexpressAccount" TEXT,
    "extensionToken" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "ImportedProduct" (
    "id" TEXT NOT NULL PRIMARY KEY,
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
    "lastSyncedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "SupplierOrder" (
    "id" TEXT NOT NULL PRIMARY KEY,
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
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "ShopSettings_extensionToken_key" ON "ShopSettings"("extensionToken");
CREATE INDEX "ImportedProduct_shop_status_idx" ON "ImportedProduct"("shop", "status");
CREATE UNIQUE INDEX "ImportedProduct_shop_source_sourceId_key" ON "ImportedProduct"("shop", "source", "sourceId");
CREATE INDEX "SupplierOrder_shop_status_idx" ON "SupplierOrder"("shop", "status");
CREATE UNIQUE INDEX "SupplierOrder_shop_shopifyOrderId_key" ON "SupplierOrder"("shop", "shopifyOrderId");
