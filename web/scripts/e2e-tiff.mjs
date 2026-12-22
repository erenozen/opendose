// End-to-end check for TIFF export: drives the real export panel, then
// parses the downloaded file back byte by byte. The TIFF container is
// hand-written (no browser can encode one), so this asserts the header,
// the IFD tags, and the resolution actually match what was asked for.
import { chromium } from "./full-view.mjs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { readFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";

const here = dirname(fileURLToPath(import.meta.url));
const baseUrl = process.argv[2] ?? "http://localhost:5173/";
// ?example=1 opens the example project directly (no start screen, no tour).
const url = (() => {
  const u = new URL(baseUrl);
  u.searchParams.set("example", "1");
  return u.toString();
})();
const WIDTH = 400, HEIGHT = 300, DPI = 150;
const EXPECT_W = Math.floor(WIDTH * DPI / 96);
const EXPECT_H = Math.floor(HEIGHT * DPI / 96);

// With --no-deflate the page loses CompressionStream, which exercises the
// encoder's uncompressed fallback for browsers that lack it.
const deflateOff = process.argv.includes("--no-deflate");

// HOST_RESOLVER="MAP example.com 1.2.3.4" points the browser straight at a
// host, so a site can be checked before local DNS has caught up.
const browser = await chromium.launch({
  args: process.env.HOST_RESOLVER
    ? [`--host-resolver-rules=${process.env.HOST_RESOLVER}`]
    : [],
});
const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } });
if (deflateOff) {
  await page.addInitScript(() => {
    // @ts-expect-error - deliberately removing a platform API
    delete window.CompressionStream;
  });
}
const errors = [];
page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
page.on("console", (m) => {
  if (m.type() === "error") errors.push(`console: ${m.text()}`);
});

await page.goto(url, { waitUntil: "domcontentloaded" });
await page.waitForSelector('.pane-results[data-live="true"] .results-table', { timeout: 180000 });
await page.waitForSelector(".plot.js-plotly-plot", { timeout: 30000 });

const panel = page.locator(".plot-card .export-panel");
await panel.locator("select").selectOption("tiff");
await panel.locator("input").nth(0).fill(String(WIDTH));
await panel.locator("input").nth(1).fill(String(HEIGHT));
await panel.locator("input").nth(2).fill(String(DPI));
console.log("hint:", (await panel.locator(".export-hint").innerText()));

const [download] = await Promise.all([
  page.waitForEvent("download", { timeout: 60000 }),
  panel.getByRole("button", { name: /Download/ }).click(),
]);
const file = join(mkdtempSync(join(tmpdir(), "opendose-tiff-")),
  download.suggestedFilename());
await download.saveAs(file);

// --- parse the TIFF back ---
const buf = readFileSync(file);
const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
const fail = [];
const check = (label, got, want) => {
  const ok = got === want;
  if (!ok) fail.push(`${label}: got ${got}, want ${want}`);
  console.log(`${ok ? "ok  " : "FAIL"} ${label} = ${got}`);
};

check("magic", buf.toString("latin1", 0, 2), "II");
check("version", view.getUint16(2, true), 42);

const ifd = view.getUint32(4, true);
const count = view.getUint16(ifd, true);
const tags = new Map();
let prevTag = 0;
for (let i = 0; i < count; i++) {
  const p = ifd + 2 + i * 12;
  const tag = view.getUint16(p, true);
  const type = view.getUint16(p + 2, true);
  const n = view.getUint32(p + 4, true);
  if (tag <= prevTag) fail.push(`tags out of order at ${tag}`);
  prevTag = tag;
  const inline = type === 3 && n === 1
    ? view.getUint16(p + 8, true)
    : view.getUint32(p + 8, true);
  tags.set(tag, { type, n, value: inline });
}
const rational = (off) =>
  view.getUint32(off, true) / view.getUint32(off + 4, true);

// Plotly's own rounding of the scaled canvas can differ by a pixel.
const near = (label, got, want) => {
  const ok = Math.abs(got - want) <= 1;
  if (!ok) fail.push(`${label}: got ${got}, want ~${want}`);
  console.log(`${ok ? "ok  " : "FAIL"} ${label} = ${got} (asked ~${want})`);
};

check("entries", count, 14);
near("ImageWidth", tags.get(256).value, EXPECT_W);
near("ImageLength", tags.get(257).value, EXPECT_H);
check("SamplesPerPixel", tags.get(277).value, 3);
check("BitsPerSample[0]", view.getUint16(tags.get(258).value, true), 8);
check("Photometric", tags.get(262).value, 2);
check("PlanarConfig", tags.get(284).value, 1);
check("ResolutionUnit", tags.get(296).value, 2);
check("XResolution", rational(tags.get(282).value), DPI);
check("YResolution", rational(tags.get(283).value), DPI);
check("RowsPerStrip", tags.get(278).value, tags.get(257).value);

const strip = tags.get(273).value;
const bytesInStrip = tags.get(279).value;
const raw = tags.get(256).value * tags.get(257).value * 3;
check("Compression", tags.get(259).value, deflateOff ? 1 : 8);
if (strip + bytesInStrip > buf.length) fail.push("strip runs past end of file");

let pixels;
if (deflateOff) {
  pixels = buf.subarray(strip, strip + bytesInStrip);
} else {
  console.log(`ok   strip = ${(bytesInStrip / 1024).toFixed(0)} KB `
    + `(${(raw / bytesInStrip).toFixed(1)}x smaller than raw)`);
  const { inflateSync } = await import("node:zlib");
  pixels = inflateSync(buf.subarray(strip, strip + bytesInStrip));
}
check("pixel bytes", pixels.length, raw);
// A rendered graph is neither blank nor uniform.
const distinct = new Set();
for (let i = 0; i < pixels.length; i += 3) {
  distinct.add((pixels[i] << 16) | (pixels[i + 1] << 8) | pixels[i + 2]);
  if (distinct.size > 20) break;
}
console.log(`ok   distinct colours sampled = ${distinct.size}`);
if (distinct.size < 3) fail.push("image looks blank");

// --- oversized request is refused up front, not by a browser crash ---
await panel.locator("input").nth(2).fill("2400");
await panel.getByRole("button", { name: /Download/ }).click();
// The refusal is an error toast (DECISIONS 6) naming the size it refused.
const guard = page.locator('.toast[data-tone="error"] .toast-message', { hasText: /too large to render/ });
await guard.waitFor({ timeout: 5000 });
console.log("ok   oversize guard:", await guard.innerText());

// --- journal presets (P-108). Nature, single column: the plan's
// acceptance in TIFF (Nature itself asks for PDF, which e2e-export
// checks): 89 mm at 450 dpi is floor(89 / 25.4 × 450) = 1576 px wide, the
// DPI tag says 450, Deflate as before (Nature states no compression).
// PLOS, full width: TIFF with LZW ("LZW compression is required"), 2250 px
// at 300 dpi ("Width: 789 – 2250 pixels (at 300 dpi)"), decoded by Pillow
// (libtiff's LZW, an independent decoder) and equal pixel for pixel to
// the PNG export of the same graph at the same settings.
const tiffTags = (b) => {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const at = v.getUint32(4, true);
  const out = new Map();
  for (let i = 0; i < v.getUint16(at, true); i++) {
    const p = at + 2 + i * 12;
    const type = v.getUint16(p + 2, true), n = v.getUint32(p + 4, true);
    out.set(v.getUint16(p, true), type === 3 && n === 1 ? v.getUint16(p + 8, true) : v.getUint32(p + 8, true));
  }
  const res = out.get(282);
  return { tags: out, dpi: v.getUint32(res, true) / v.getUint32(res + 4, true) };
};
const pick = async (label) => {
  await panel.getByRole("button", { name: "Options" }).click();
  await page.getByRole("dialog", { name: "Export options" }).getByLabel("Journal preset")
    .selectOption({ label });
  await page.keyboard.press("Escape");
};
const download2 = async (name) => {
  const [d] = await Promise.all([page.waitForEvent("download", { timeout: 90000 }),
    panel.getByRole("button", { name: /Download/ }).click()]);
  const f = join(mkdtempSync(join(tmpdir(), "opendose-tiff-")), name ?? d.suggestedFilename());
  await d.saveAs(f);
  return f;
};
await panel.locator("input").nth(2).fill("150");
await pick("Nature, single column");
await panel.getByLabel("Export format").selectOption("tiff");
const natHint = await panel.locator(".export-notes").innerText();
const nat = tiffTags(readFileSync(await download2()));
check("P-108 Nature, single column: TIFF 1576 px wide (89 mm at 450 dpi)", nat.tags.get(256), 1576);
check("P-108 Nature, single column: the DPI tag says 450", nat.dpi, 450);
check("P-108 Nature: Deflate (no compression stated)", nat.tags.get(259), deflateOff ? 1 : 8);
const said = /Nature, single column: text ([\d.]+)(?: to ([\d.]+))? pt/.exec(natHint);
const lo = Number(said?.[1]), hi = Number(said?.[2] ?? said?.[1]);
check(`P-108 the panel says the text prints within 5 to 7 pt (${natHint.replace(/\s+/g, " ")})`,
  !!said && lo >= 5 && hi <= 7 && lo <= hi, true);
if (!deflateOff) {
  await pick("PLOS, full width");
  const plosFile = await download2("plos.tif");
  const plos = tiffTags(readFileSync(plosFile));
  check("P-108 PLOS: LZW (compression 5)", plos.tags.get(259), 5);
  check("P-108 PLOS: 2250 px wide at 300 dpi", plos.tags.get(256), 2250);
  check("P-108 PLOS: DPI tag 300", plos.dpi, 300);
  await panel.getByLabel("Export format").selectOption("png");
  const pngFile = await download2("plos.png");
  const py = process.env.PYTHON ?? "python3";
  const { spawnSync } = await import("node:child_process");
  const r = spawnSync(py, ["-c", [
    "import sys", "from PIL import Image", "import numpy as np",
    "t = Image.open(sys.argv[1]); c = t.info.get('compression'); t.load()",
    "p = Image.open(sys.argv[2]).convert('RGBA')",
    "bg = Image.new('RGBA', p.size, (255, 255, 255, 255)); p = Image.alpha_composite(bg, p).convert('RGB')",
    "a = np.asarray(t.convert('RGB')).astype(int); b = np.asarray(p).astype(int)",
    "print(c, t.mode, t.size, round(t.info['dpi'][0]), a.shape == b.shape and int(np.abs(a - b).max()))",
  ].join("\n"), plosFile, pngFile], { encoding: "utf8" });
  if (r.status !== 0 && /No module named .(PIL|numpy)/.test(r.stderr)) {
    console.log(`skip Pillow is not installed for ${py}: set PYTHON to an interpreter that has it`);
  } else {
    check("P-108 Pillow decodes the PLOS TIFF: LZW, RGB, its size, 300 dpi, pixels equal the PNG's (max difference 0)",
      r.stdout.trim(), `tiff_lzw RGB (${plos.tags.get(256)}, ${plos.tags.get(257)}) 300 0`);
  }
}
await pick("None: size and text as set here");

console.log("file:", file, `(${(buf.length / 1024).toFixed(0)} KB)`);
console.log("errors:", errors.length ? errors : "none");
await page.screenshot({ path: join(here, "tiff-export.png") });
await browser.close();
if (fail.length || errors.length) {
  console.error("FAILURES:", [...fail, ...errors]);
  process.exit(1);
}
console.log("TIFF export OK");
