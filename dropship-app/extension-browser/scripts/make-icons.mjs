#!/usr/bin/env node
// Render icons/icon.svg to icons/icon-{16,32,48,128}.png using only Node
// built-ins (fs, path, zlib). No canvas or image library needed.
//
//   node extension-browser/scripts/make-icons.mjs
//
// The rasteriser supports the small SVG subset the icon uses:
//   <linearGradient x1 y1 x2 y2> with <stop offset stop-color stop-opacity>
//   <rect x y width height rx fill opacity>
//   <circle cx cy r fill opacity>
//   <line x1 y1 x2 y2 stroke stroke-width>          (round caps)
//   <polyline points stroke stroke-width>            (round caps and joins)
// Every shape after the first is clipped to the first shape (the icon tile).
// Anti-aliasing comes from 5x5 supersampling per pixel.

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";

const here = dirname(fileURLToPath(import.meta.url));
const iconsDir = join(here, "..", "icons");
const SIZES = [16, 32, 48, 128];
const SUPERSAMPLE = 5;

// ---------------------------------------------------------------------------
// SVG parsing (attribute-level, for the subset above)
// ---------------------------------------------------------------------------

function attrs(tag) {
  const out = {};
  for (const m of tag.matchAll(/([\w:-]+)\s*=\s*"([^"]*)"/g)) out[m[1]] = m[2];
  return out;
}

function parseColor(hex, opacity = 1) {
  const h = hex.trim().replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  if (!/^[0-9a-f]{6}$/i.test(full)) throw new Error(`Unsupported colour: ${hex}`);
  return [
    parseInt(full.slice(0, 2), 16) / 255,
    parseInt(full.slice(2, 4), 16) / 255,
    parseInt(full.slice(4, 6), 16) / 255,
    opacity,
  ];
}

function parseSvg(svg) {
  const viewBox = (attrs(svg.match(/<svg[^>]*>/)[0]).viewBox || "0 0 128 128").split(/[\s,]+/).map(Number);
  const gradients = {};
  for (const m of svg.matchAll(/<linearGradient([^>]*)>([\s\S]*?)<\/linearGradient>/g)) {
    const a = attrs(m[1]);
    const stops = [...m[2].matchAll(/<stop([^>]*)\/?>/g)].map((s) => {
      const sa = attrs(s[1]);
      return {
        offset: parseFloat(sa.offset || "0"),
        color: parseColor(sa["stop-color"] || "#000", sa["stop-opacity"] != null ? parseFloat(sa["stop-opacity"]) : 1),
      };
    });
    gradients[a.id] = {
      x1: parseFloat(a.x1 ?? "0"),
      y1: parseFloat(a.y1 ?? "0"),
      x2: parseFloat(a.x2 ?? "1"),
      y2: parseFloat(a.y2 ?? "0"),
      stops: stops.sort((p, q) => p.offset - q.offset),
    };
  }

  const body = svg.replace(/<defs>[\s\S]*?<\/defs>/, "").replace(/<!--[\s\S]*?-->/g, "");
  const shapes = [];
  for (const m of body.matchAll(/<(rect|circle|line|polyline)\b([^>]*)\/?>/g)) {
    const kind = m[1];
    const a = attrs(m[2]);
    const opacity = a.opacity != null ? parseFloat(a.opacity) : 1;
    const paintRef = kind === "line" || kind === "polyline" ? a.stroke : a.fill;
    let paint;
    const ref = paintRef && paintRef.match(/^url\(#([\w-]+)\)$/);
    if (ref) {
      if (!gradients[ref[1]]) throw new Error(`Unknown gradient ${ref[1]}`);
      paint = { gradient: gradients[ref[1]] };
    } else {
      paint = { color: parseColor(paintRef || "#000") };
    }
    let geom;
    if (kind === "rect") {
      const x = parseFloat(a.x || "0");
      const y = parseFloat(a.y || "0");
      const w = parseFloat(a.width);
      const h = parseFloat(a.height);
      geom = { kind, x, y, w, h, rx: Math.min(parseFloat(a.rx || "0"), w / 2, h / 2) };
    } else if (kind === "circle") {
      geom = { kind, cx: parseFloat(a.cx), cy: parseFloat(a.cy), r: parseFloat(a.r) };
    } else {
      const pts =
        kind === "line"
          ? [
              [parseFloat(a.x1), parseFloat(a.y1)],
              [parseFloat(a.x2), parseFloat(a.y2)],
            ]
          : a.points
              .trim()
              .split(/\s+/)
              .map((p) => p.split(",").map(Number));
      const segments = [];
      for (let i = 0; i < pts.length - 1; i++) segments.push([pts[i], pts[i + 1]]);
      geom = { kind: "stroke", segments, half: parseFloat(a["stroke-width"] || "1") / 2 };
    }
    geom.bbox = bbox(geom);
    shapes.push({ geom, paint, opacity });
  }
  return { viewBox, shapes };
}

function bbox(g) {
  if (g.kind === "rect") return [g.x, g.y, g.x + g.w, g.y + g.h];
  if (g.kind === "circle") return [g.cx - g.r, g.cy - g.r, g.cx + g.r, g.cy + g.r];
  const xs = g.segments.flat().map((p) => p[0]);
  const ys = g.segments.flat().map((p) => p[1]);
  return [Math.min(...xs) - g.half, Math.min(...ys) - g.half, Math.max(...xs) + g.half, Math.max(...ys) + g.half];
}

// ---------------------------------------------------------------------------
// Geometry tests
// ---------------------------------------------------------------------------

function inside(g, x, y) {
  if (g.kind === "rect") {
    const cx = g.x + g.w / 2;
    const cy = g.y + g.h / 2;
    const qx = Math.abs(x - cx) - (g.w / 2 - g.rx);
    const qy = Math.abs(y - cy) - (g.h / 2 - g.rx);
    const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
    return outside + Math.min(Math.max(qx, qy), 0) - g.rx <= 0;
  }
  if (g.kind === "circle") return (x - g.cx) ** 2 + (y - g.cy) ** 2 <= g.r * g.r;
  for (const [[ax, ay], [bx, by]] of g.segments) {
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2));
    const px = ax + t * dx - x;
    const py = ay + t * dy - y;
    if (px * px + py * py <= g.half * g.half) return true;
  }
  return false;
}

function paintAt(paint, g, x, y) {
  if (paint.color) return paint.color;
  const { gradient } = paint;
  const [x0, y0, x1, y1] = g.bbox;
  const u = (x - x0) / (x1 - x0 || 1);
  const v = (y - y0) / (y1 - y0 || 1);
  const gx = gradient.x2 - gradient.x1;
  const gy = gradient.y2 - gradient.y1;
  let t = ((u - gradient.x1) * gx + (v - gradient.y1) * gy) / (gx * gx + gy * gy || 1);
  t = Math.max(0, Math.min(1, t));
  const stops = gradient.stops;
  if (t <= stops[0].offset) return stops[0].color;
  for (let i = 1; i < stops.length; i++) {
    if (t <= stops[i].offset) {
      const a = stops[i - 1];
      const b = stops[i];
      const k = (t - a.offset) / (b.offset - a.offset || 1);
      return a.color.map((c, j) => c + (b.color[j] - c) * k);
    }
  }
  return stops[stops.length - 1].color;
}

// ---------------------------------------------------------------------------
// Raster
// ---------------------------------------------------------------------------

function render({ viewBox, shapes }, size) {
  const [vx, vy, vw, vh] = viewBox;
  const out = Buffer.alloc(size * size * 4);
  const n = SUPERSAMPLE;
  const [tile, ...rest] = shapes;
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0;
      let gch = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < n; sy++) {
        for (let sx = 0; sx < n; sx++) {
          const x = vx + ((px + (sx + 0.5) / n) / size) * vw;
          const y = vy + ((py + (sy + 0.5) / n) / size) * vh;
          // Premultiplied source-over compositing.
          let cr = 0;
          let cg = 0;
          let cb = 0;
          let ca = 0;
          if (!inside(tile.geom, x, y)) continue;
          for (const s of [tile, ...rest]) {
            if (!inside(s.geom, x, y)) continue;
            const [sr, sg, sb, sa0] = paintAt(s.paint, s.geom, x, y);
            const sa = sa0 * s.opacity;
            cr = sr * sa + cr * (1 - sa);
            cg = sg * sa + cg * (1 - sa);
            cb = sb * sa + cb * (1 - sa);
            ca = sa + ca * (1 - sa);
          }
          r += cr;
          gch += cg;
          b += cb;
          a += ca;
        }
      }
      const total = n * n;
      const alpha = a / total;
      const i = (py * size + px) * 4;
      // Un-premultiply for PNG's straight alpha.
      out[i] = alpha ? Math.round(Math.min(1, r / total / alpha) * 255) : 0;
      out[i + 1] = alpha ? Math.round(Math.min(1, gch / total / alpha) * 255) : 0;
      out[i + 2] = alpha ? Math.round(Math.min(1, b / total / alpha) * 255) : 0;
      out[i + 3] = Math.round(alpha * 255);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// PNG encoding
// ---------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const typeAndData = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typeAndData));
  return Buffer.concat([len, typeAndData, crc]);
}

function encodePng(rgba, size) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const stride = size * 4;
  const raw = Buffer.alloc((stride + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (stride + 1)] = 0; // filter: none
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// ---------------------------------------------------------------------------

const scene = parseSvg(readFileSync(join(iconsDir, "icon.svg"), "utf8"));
mkdirSync(iconsDir, { recursive: true });
for (const size of SIZES) {
  const file = join(iconsDir, `icon-${size}.png`);
  writeFileSync(file, encodePng(render(scene, size), size));
  console.log(`wrote ${file}`);
}
