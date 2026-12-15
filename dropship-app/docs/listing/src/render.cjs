#!/usr/bin/env node
// Renders the DropFlow brand PNGs and App Store feature images with Playwright.
//
//   node docs/listing/src/render.cjs            # everything
//   node docs/listing/src/render.cjs feature-2  # only files whose name contains "feature-2"
//
// Needs the `playwright` package with Chromium available (npx playwright install chromium).
// Inter is used if installed locally; otherwise the system UI font stands in.

const path = require("node:path");
const fs = require("node:fs");
const { chromium } = require("playwright");

const SRC = __dirname;
const LISTING = path.resolve(SRC, "..");
const ROOT = path.resolve(SRC, "../../..");
const BRAND = path.join(ROOT, "public/brand");

const JOBS = [
  // Rounded icon with transparent corners (for decks, docs, the landing page).
  { name: "icon-1200", file: path.join(BRAND, "icon.svg"), out: path.join(BRAND, "icon-1200.png"), w: 1200, h: 1200, transparent: true },
  // Full-bleed square: upload this one as the Shopify app icon (Shopify rounds the corners).
  { name: "icon-square-1200", file: path.join(BRAND, "icon-square.svg"), out: path.join(BRAND, "icon-square-1200.png"), w: 1200, h: 1200 },
  { name: "feature-1-import", file: path.join(SRC, "feature-1-import.html"), out: path.join(LISTING, "feature-1600x900-1-import.png"), w: 1600, h: 900 },
  { name: "feature-2-pricing", file: path.join(SRC, "feature-2-pricing.html"), out: path.join(LISTING, "feature-1600x900-2-pricing.png"), w: 1600, h: 900 },
  { name: "feature-3-orders", file: path.join(SRC, "feature-3-orders.html"), out: path.join(LISTING, "feature-1600x900-3-orders.png"), w: 1600, h: 900 },
  { name: "feature-4-sync", file: path.join(SRC, "feature-4-sync.html"), out: path.join(LISTING, "feature-1600x900-4-sync.png"), w: 1600, h: 900 },
];

async function main() {
  const filter = process.argv[2];
  const jobs = JOBS.filter((j) => !filter || j.name.includes(filter));
  if (jobs.length === 0) throw new Error(`No render job matches "${filter}".`);

  const browser = await chromium.launch();
  try {
    for (const job of jobs) {
      if (!fs.existsSync(job.file)) throw new Error(`Missing source file: ${job.file}`);
      const page = await browser.newPage({ viewport: { width: job.w, height: job.h }, deviceScaleFactor: 1 });
      if (job.file.endsWith(".svg")) {
        // The SVGs declare width/height 1200, so they paint the viewport 1:1.
        await page.goto("file://" + job.file);
      } else {
        await page.goto("file://" + job.file);
        await page.waitForSelector("html[data-ready='1']");
        await page.evaluate(() => document.fonts.ready);
        await page.waitForFunction(() => Array.from(document.images).every((i) => i.complete));
      }
      await page.waitForTimeout(150);
      await page.screenshot({ path: job.out, omitBackground: Boolean(job.transparent) });
      await page.close();
      console.log(`rendered ${path.relative(ROOT, job.out)}`);
    }
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
