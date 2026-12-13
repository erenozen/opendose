// SHA-256 of the example graph's PNG, SVG and PDF exports at the default
// settings, for comparing two builds byte for byte (ruling 10: P-112's
// figure recipe, unticked, must leave every export as it was).
//
//   node scripts/export-hashes.mjs http://localhost:5173/ [out.json]
//
// Run it against main and against a branch; the hashes must match. Two
// stamps no build controls are masked first: Plotly's fresh 6-hex uids in
// an SVG (defs, clip paths, traces) and jsPDF's /CreationDate and /ID.
import { chromium } from "playwright";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const base = new URL(process.argv[2] ?? "http://localhost:5173/");
base.searchParams.set("example", "1");
const out = process.argv[3];

const svgMasked = (t) => {
  const uids = new Set([...t.matchAll(/<defs id="defs-([0-9a-f]{6})"|class="trace [a-z]+ trace([0-9a-f]{6})"/g)]
    .map((m) => m[1] ?? m[2]));
  [...uids].forEach((u, i) => { t = t.split(u).join(`UID${i}`); });
  return t;
};
const pdfMasked = (b) => Buffer.from(b.toString("latin1").replace(/\/CreationDate \(D:[^)]*\)/g, "/CreationDate ()")
  .replace(/\/ID \[[^\]]*\]/g, "/ID []"), "latin1");
const sha = (b) => createHash("sha256").update(b).digest("hex");

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } });
await page.goto(base.toString(), { waitUntil: "domcontentloaded" });
await page.waitForSelector('.pane-results[data-live="true"] .results-table', { timeout: 180000 });
await page.waitForSelector(".plot-card .plot.js-plotly-plot", { timeout: 30000 });
const panel = page.locator(".plot-card .export-panel");
const hashes = {};
for (const fmt of ["png", "svg", "pdf"]) {
  await panel.getByLabel("Export format").selectOption(fmt);
  const [d] = await Promise.all([page.waitForEvent("download", { timeout: 90000 }),
    panel.getByRole("button", { name: "Download" }).click()]);
  const buf = readFileSync(await d.path());
  const masked = fmt === "svg" ? Buffer.from(svgMasked(buf.toString("utf8"))) : fmt === "pdf" ? pdfMasked(buf) : buf;
  hashes[fmt] = { bytes: buf.length, sha256: sha(masked) };
}
await browser.close();
console.log(JSON.stringify(hashes, null, 2));
if (out) writeFileSync(out, `${JSON.stringify(hashes, null, 2)}\n`);
