// Generates every brand asset from the one geometry in apps/web/src/brand/mark.ts. Run: node tools/brand/generate.mjs
// Drawing is done by Chromium (the same engine the audits use), so no image library and no raster source are needed.
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { MARK_GRID, MARK_PATH, MARK_REACH, MARK_STROKE } from "../../apps/web/src/brand/mark.ts";

const root = join(import.meta.dirname, "..", "..");
const web = join(root, "apps", "web");
const out = join(web, "public");
const { chromium } = createRequire(join(root, "tools", "e2e", "package.json"))("@playwright/test");

// Colours come from the tokens of the default palette (forest): a file icon cannot follow the palette the person picks.
const css = readFileSync(join(root, "packages", "tokens", "tokens.css"), "utf8");
const forest = css.slice(css.indexOf(':root[data-palette="forest"]'));
const role = (name) => forest.match(new RegExp(`--color-${name}:\\s*(#[0-9a-f]{6})`))?.[1] ?? (() => { throw new Error(`missing ${name}`); })();
const SURFACE = role("surface");
const PRIMARY = role("primary");
const ON_SURFACE = role("on-surface");

/** The mark scaled by `k` around the grid centre; `k` is chosen so that it stays inside the maskable safe zone (a circle of 80% of the side). */
const K = 0.4 * MARK_GRID / MARK_REACH;
const markAt = (stroke, k = K) => `<path d="${MARK_PATH}" transform="translate(32 32) scale(${k}) translate(-32 -32)" fill="none" stroke="${stroke}" stroke-width="${MARK_STROKE}" stroke-linecap="round" stroke-linejoin="round"/>`;
const svg = (body, size = 64, extra = "") => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${MARK_GRID} ${MARK_GRID}" width="${size}" height="${size}"${extra}>${body}</svg>`;

// Vector sources.
const tile = (radius) => `<rect width="64" height="64" rx="${radius}" fill="${SURFACE}"/>`;
const faviconSvg = svg(tile(14) + markAt(PRIMARY), 64);
const markColour = svg(markAt(PRIMARY, 1.35), 64);
const markMono = svg(markAt("currentColor", 1.35), 64);
writeFileSync(join(out, "icon.svg"), faviconSvg.replace(' width="64" height="64"', "") + "\n");
mkdirSync(join(root, "docs", "brand"), { recursive: true });
writeFileSync(join(root, "docs", "brand", "mark.svg"), markColour.replace(' width="64" height="64"', "") + "\n");
writeFileSync(join(root, "docs", "brand", "mark-mono.svg"), markMono.replace(' width="64" height="64"', "") + "\n");

const fonts = join(web, "node_modules", "@fontsource-variable", "roboto-flex", "files", "roboto-flex-latin-wght-normal.woff2");
const ogHtml = `<style>@font-face{font-family:RF;src:url(data:font/woff2;base64,${readFileSync(fonts).toString("base64")});font-weight:100 1000}
html,body{margin:0}body{width:1200px;height:630px;background:${SURFACE};display:flex;align-items:center;justify-content:center;gap:30px;font-family:RF}
.w{color:${ON_SURFACE};font-size:176px;font-weight:620;letter-spacing:-.02em;line-height:1}.t{color:${PRIMARY};opacity:.9;font-size:34px;font-weight:420;margin-top:18px;letter-spacing:.01em}</style>
${svg(markAt(PRIMARY, 1.35), 330)}<div><div class="w">Sinew</div><div class="t">Food, training and body in one place</div></div>`;

const browser = await chromium.launch();
const page = await browser.newPage();

async function shot(file, html, size, opts = {}) {
  const [w, h] = Array.isArray(size) ? size : [size, size];
  await page.setViewportSize({ width: w, height: h });
  await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block}</style>${html}`);
  await page.evaluate(() => document.fonts.ready);
  const buf = await page.screenshot({ omitBackground: true, ...opts });
  if (file !== null) writeFileSync(join(out, file), buf);
  return buf;
}

// any: a rounded tile (22% corners) on a transparent corner; maskable and apple-touch: opaque full bleed, the OS cuts the shape.
for (const size of [192, 512]) {
  await shot(`icon-${size}.png`, svg(tile(14) + markAt(PRIMARY), size), size);
  await shot(`icon-maskable-${size}.png`, svg(`<rect width="64" height="64" fill="${SURFACE}"/>` + markAt(PRIMARY), size), size);
}
await shot("apple-touch-icon.png", svg(`<rect width="64" height="64" fill="${SURFACE}"/>` + markAt(PRIMARY), 180), 180);
// Badge of a notification: a white shape on transparent (the OS tints it), larger than the tile version because it has no background.
await shot("badge-96.png", svg(markAt("#ffffff", 1.35), 96), 96);
// Favicon.ico: PNG entries at 16, 32 and 48.
const entries = [];
for (const size of [16, 32, 48]) entries.push({ size, buf: await shot(null, svg(tile(14) + markAt(PRIMARY, 1.1), size), size) });
const head = Buffer.alloc(6 + 16 * entries.length);
head.writeUInt16LE(1, 2);
head.writeUInt16LE(entries.length, 4);
let offset = head.length;
entries.forEach((e, i) => {
  const at = 6 + 16 * i;
  head.writeUInt8(e.size, at);
  head.writeUInt8(e.size, at + 1);
  head.writeUInt16LE(1, at + 4);
  head.writeUInt16LE(32, at + 6);
  head.writeUInt32LE(e.buf.length, at + 8);
  head.writeUInt32LE(offset, at + 12);
  offset += e.buf.length;
});
writeFileSync(join(out, "favicon.ico"), Buffer.concat([head, ...entries.map((e) => e.buf)]));
await shot("og-image.png", ogHtml, [1200, 630]);

// Check: in the maskable icon every drawn pixel lies inside the circle of 80% of the side (the guaranteed safe zone).
await page.setViewportSize({ width: 512, height: 512 });
await page.setContent(`<img id=i src="data:image/png;base64,${readFileSync(join(out, "icon-maskable-512.png")).toString("base64")}">`);
const worst = await page.evaluate(async () => {
  const img = document.getElementById("i");
  await img.decode();
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const g = c.getContext("2d");
  g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, 512, 512).data;
  const bg = [d[0], d[1], d[2]];
  let max = 0;
  for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) {
    const i = (y * 512 + x) * 4;
    if (Math.abs(d[i] - bg[0]) + Math.abs(d[i + 1] - bg[1]) + Math.abs(d[i + 2] - bg[2]) > 40) max = Math.max(max, Math.hypot(x + 0.5 - 256, y + 0.5 - 256));
  }
  return max / 512;
});
await browser.close();
console.log(`maskable safe zone: farthest drawn pixel at ${(worst * 100).toFixed(1)}% of the side from the centre (limit 40.0%)`);
if (worst > 0.4 + 0.004) process.exit(1);
