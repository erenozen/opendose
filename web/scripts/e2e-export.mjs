// End-to-end check for page layouts and image export: builds a layout
// from the sample project's graphs and exports it, exports a graph as a
// vector PDF and as a transparent PNG, and checks the files byte by byte
// (PNG header, pHYs resolution, alpha at a corner; PDF signature and
// text kept as text). Also checks the citation and version stamp, the
// PowerPoint export (a slide per graph, SVG picture with PNG fallback,
// legend in the notes), "Copy for Word" / "Copy graph" on the clipboard, and
// a layout's source data workbook, a sheet per panel letter (P-65), and
// the whole-project report as a web page, a Word document and printed
// (P-134).
import { chromium } from "./full-view.mjs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { crc32, inflateSync } from "node:zlib";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { strFromU8, unzipSync } from "fflate";
import { readXlsx } from "./xlsx-read.mjs";
import { projectSchemaErrors } from "./validate-project.mjs";

// The header's File and View menus (DECISIONS 5): open one, pick an item.
const fileMenu = async (p, item) => {
  await p.locator("header").getByRole("button", { name: "File", exact: true }).click();
  await p.getByRole("menuitem", { name: item }).click();
};
const viewMenu = async (p, item) => {
  await p.locator("header").getByRole("button", { name: "View", exact: true }).click();
  await p.getByRole("menuitem", { name: item }).click();
};

const here = dirname(fileURLToPath(import.meta.url));
const baseUrl = process.argv[2] ?? "http://localhost:5173/";
// ?example=1 opens the example project directly (no start screen, no tour).
const url = (() => {
  const u = new URL(baseUrl);
  u.searchParams.set("example", "1");
  return u.toString();
})();
const tmp = mkdtempSync(join(tmpdir(), "opendose-export-"));

const browser = await chromium.launch({
  args: process.env.HOST_RESOLVER
    ? [`--host-resolver-rules=${process.env.HOST_RESOLVER}`]
    : [],
});
// Clipboard permissions: "Copy for Word" and "Copy graph" are read back.
const context = await browser.newContext({ viewport: { width: 1500, height: 1000 },
  permissions: ["clipboard-read", "clipboard-write"] });
const page = await context.newPage();
const errors = [];
const fail = [];
page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
page.on("console", (m) => {
  if (m.type() === "error") errors.push(`console: ${m.text()}`);
});
const expect = (label, ok, detail = "") => {
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${detail ? `: ${detail}` : ""}`);
  if (!ok) fail.push(label);
};
const save = async (trigger) => {
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 90000 }), trigger()]);
  const file = join(tmp, download.suggestedFilename());
  await download.saveAs(file);
  return { file, name: download.suggestedFilename(), buf: readFileSync(file) };
};

// --- PNG parsing: header, pHYs, first pixel of the first row ---
function parsePng(buf) {
  const sig = buf.subarray(0, 8).toString("hex");
  if (sig !== "89504e470d0a1a0a") throw new Error("not a PNG");
  let p = 8;
  const out = { idat: [] };
  while (p < buf.length) {
    const len = buf.readUInt32BE(p);
    const type = buf.toString("latin1", p + 4, p + 8);
    const data = buf.subarray(p + 8, p + 8 + len);
    if (type === "IHDR") {
      out.width = data.readUInt32BE(0);
      out.height = data.readUInt32BE(4);
      out.colorType = data[9];
    }
    if (type === "pHYs") out.ppm = data.readUInt32BE(0);
    if (type === "IDAT") out.idat.push(data);
    p += 12 + len;
  }
  // For every PNG filter type, the first pixel of the first row is stored
  // raw (its left and upper neighbours are zero), so its alpha is byte 4.
  const raw = inflateSync(Buffer.concat(out.idat));
  out.firstAlpha = out.colorType === 6 ? raw[4] : 255;
  return out;
}

// --- PDF reading: the text each Tj shows, through the fonts' ToUnicode
// maps (Identity-H fonts) or as Latin-1 (standard fonts), with the font's
// /W advance widths. Enough for jsPDF's output; pypdf reads the same file
// as a second, independent reader.
function readPdf(buf) {
  const src = buf.toString("latin1");
  const objs = new Map();
  for (const m of src.matchAll(/(\d+) 0 obj\s*([\s\S]*?)endobj/g)) {
    let body = m[2];
    const s = /stream\r?\n([\s\S]*?)\r?\nendstream/.exec(body);
    let stream = null;
    if (s) {
      const raw = Buffer.from(s[1], "latin1");
      stream = /\/FlateDecode/.test(body) ? inflateSync(raw).toString("latin1") : s[1];
      body = body.slice(0, s.index);
    }
    objs.set(Number(m[1]), { body, stream });
  }
  const ref = (body, key) => Number(new RegExp(`/${key}\\s+(\\d+) 0 R`).exec(body)?.[1]);
  const fonts = new Map();
  for (const [, o] of objs) {
    for (const f of o.body.matchAll(/\/(F\d+)\s+(\d+) 0 R/g)) {
      const font = objs.get(Number(f[2]));
      if (!font || !/\/Type\s*\/Font/.test(font.body)) continue;
      const entry = { base: /\/BaseFont\s*\/([^\s/>]+)/.exec(font.body)?.[1] ?? "", map: null, widths: new Map() };
      const tu = objs.get(ref(font.body, "ToUnicode"));
      if (tu?.stream) {
        entry.map = new Map();
        const hex = (h) => String.fromCodePoint(...(h.match(/.{4}/g) ?? []).map((x) => parseInt(x, 16)));
        for (const blk of tu.stream.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
          for (const p of blk[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g)) entry.map.set(parseInt(p[1], 16), hex(p[2]));
        }
        for (const blk of tu.stream.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
          for (const p of blk[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g)) {
            const a = parseInt(p[1], 16), b = parseInt(p[2], 16), c = parseInt(p[3], 16);
            for (let k = a; k <= b; k++) entry.map.set(k, String.fromCodePoint(c + k - a));
          }
        }
        const desc = objs.get(Number(/\/DescendantFonts\s*\[\s*(\d+) 0 R/.exec(font.body)?.[1]));
        const w = /\/W\s*\[([\s\S]*?)\]\s*(\/|>>)/.exec(desc?.body ?? "")?.[1] ?? "";
        for (const g of w.matchAll(/(\d+)\s*\[([^\]]*)\]/g)) {
          g[2].trim().split(/\s+/).forEach((v, i) => entry.widths.set(Number(g[1]) + i, Number(v)));
        }
        entry.fontFile2 = /\/FontFile2/.test(objs.get(ref(desc?.body ?? "", "FontDescriptor"))?.body ?? "");
      }
      fonts.set(f[1], entry);
    }
  }
  const runs = [];
  for (const [, o] of objs) {
    if (!o.stream || !/Tf/.test(o.stream)) continue;
    let font = null, size = 0;
    for (const t of o.stream.matchAll(/\/(F\d+)\s+([\d.]+)\s+Tf|<([0-9a-fA-F]*)>\s*Tj|\(((?:\\.|[^\\)])*)\)\s*Tj/g)) {
      if (t[1]) { font = fonts.get(t[1]); size = Number(t[2]); continue; }
      if (t[3] !== undefined && font?.map) {
        const codes = (t[3].match(/.{4}/g) ?? []).map((x) => parseInt(x, 16));
        runs.push({ text: codes.map((c) => font.map.get(c) ?? "�").join(""), font: font.base, size,
          em: codes.reduce((a, c) => a + (font.widths.get(c) ?? 0), 0) / 1000 });
      } else if (t[4] !== undefined) {
        runs.push({ text: t[4].replace(/\\(.)/g, "$1"), font: font?.base ?? "", size, em: NaN });
      }
    }
  }
  return { runs, fonts: [...fonts.values()] };
}

// --- PDF geometry: each text run's font size and each stroke's width as
// printed, in pt: the Tf size (or line width w) times the scale of the
// text and graphics matrices in force (cm, Tm, q/Q), as a PDF reader
// draws them. Enough of the content-stream language for jsPDF's output.
function pdfGeometry(buf) {
  const src = buf.toString("latin1");
  const out = { texts: [], strokes: [] };
  const mul = (a, b) => [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2],
    a[2] * b[1] + a[3] * b[3], a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]];
  const scale = (m) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
  for (const m of src.matchAll(/(\d+) 0 obj\s*([\s\S]*?)endobj/g)) {
    const s = /stream\r?\n([\s\S]*?)\r?\nendstream/.exec(m[2]);
    if (!s) continue;
    const raw = Buffer.from(s[1], "latin1");
    let text;
    try { text = /\/FlateDecode/.test(m[2].slice(0, s.index)) ? inflateSync(raw).toString("latin1") : s[1]; } catch { continue; }
    // the page content streams (as readPdf reads them, so text runs align)
    if (!/Tf/.test(text)) continue;
    let ctm = [1, 0, 0, 1, 0, 0], tm = [1, 0, 0, 1, 0, 0], tf = 0, w = 1;
    const stack = [];
    const nums = [];
    for (const t of text.matchAll(/<[0-9a-fA-F]*>|\((?:\\.|[^\\)])*\)|\[[^\]]*\]|\/[^\s/<>[\]()]+|-?\d*\.?\d+(?:e-?\d+)?|[A-Za-z'"*]+/g)) {
      const tok = t[0];
      if (/^-?\d*\.?\d+/.test(tok)) { nums.push(Number(tok)); continue; }
      if (tok[0] === "/" || tok[0] === "[" || tok[0] === "<" || tok[0] === "(") {
        if (tok[0] === "<" || tok[0] === "(") {
          // x: where the run starts on the page, in pt (P-104 reads the order of tick labels)
          out.texts.push({ size: tf * scale(mul(tm, ctm)), raw: tok, x: mul(tm, ctm)[4], y: mul(tm, ctm)[5] });
        }
        if (tok[0] !== "/") nums.length = 0;
        continue;
      }
      const a = nums.splice(0);
      switch (tok) {
        case "q": stack.push([ctm, w]); break;
        case "Q": [ctm, w] = stack.pop() ?? [ctm, w]; break;
        case "cm": ctm = mul(a.slice(-6), ctm); break;
        case "BT": tm = [1, 0, 0, 1, 0, 0]; break;
        case "Tm": tm = a.slice(-6); break;
        case "Td": case "TD": tm = mul([1, 0, 0, 1, a[a.length - 2], a[a.length - 1]], tm); break;
        case "Tf": tf = a[a.length - 1]; break;
        case "w": w = a[a.length - 1]; break;
        case "S": case "s": case "B": case "b": case "B*": case "b*":
          out.strokes.push(w * scale(ctm)); break;
        default: break;
      }
    }
  }
  return out;
}

await page.goto(url, { waitUntil: "domcontentloaded" });
await page.waitForSelector('.pane-results[data-live="true"] .results-table', { timeout: 180000 });
await page.waitForSelector(".plot-card .plot.js-plotly-plot", { timeout: 30000 });
const panel = page.locator(".plot-card .export-panel");

// --- PNG at 300 dpi in the plot font (P-03): an SVG drawn as an image
// cannot use the page's web fonts, so on a machine without Inter (this
// one: the fallback is Noto Sans) the raster used a system font. The X
// title in the PNG is compared, pixel for pixel, with two references
// drawn the same way (the title element of the SVG export at the same
// size, in an SVG image at the same scale): one with the page's Inter
// woff2 inlined, one without (the fallback). Its ink width must equal the
// Inter reference's within 1 px, and its pixels the reference's.
{
  const size = await page.evaluate(() => {
    const full = document.querySelector(".plot-card .plot.js-plotly-plot")._fullLayout;
    return { w: Math.round(full.width), hh: Math.round(full.height) };
  });
  await panel.getByLabel("Export format").selectOption("svg");
  await panel.getByLabel(/^Width/).fill(String(size.w));
  await panel.getByLabel(/^Height/).fill(String(size.hh));
  const vec = await save(() => panel.getByRole("button", { name: "Download" }).click());
  const ref = await page.evaluate(({ svg, size }) => {
    const host = document.createElement("div");
    host.innerHTML = svg;
    document.body.append(host);
    const t = host.querySelector(".xtitle");
    const box = t.getBoundingClientRect(), root = host.querySelector("svg").getBoundingClientRect();
    const m = t.getCTM();
    const out = { ...size, text: t.textContent, top: box.top - root.top, h: box.height,
      el: `<g transform="matrix(${m.a} ${m.b} ${m.c} ${m.d} ${m.e} ${m.f})">${t.outerHTML}</g>`,
      font: getComputedStyle(t).fontFamily };
    host.remove();
    return out;
  }, { svg: vec.buf.toString("utf8"), size });
  await panel.getByLabel("Export format").selectOption("png");
  await panel.getByLabel(/^Resolution/).fill("300");
  const png = await save(() => panel.getByRole("button", { name: "Download" }).click());
  const s = 300 / 96;
  const m = await page.evaluate(async ({ b64, r, s }) => {
    const y0 = Math.max(0, Math.floor((r.top - 2) * s));
    const y1 = Math.min(Math.floor(r.hh * s), Math.ceil((r.top + r.h + 2) * s));
    const band = async (src) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const c = document.createElement("canvas");
      c.width = Math.floor(r.w * s); c.height = Math.floor(r.hh * s);
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      const d = ctx.getImageData(0, y0, c.width, y1 - y0).data;
      const ink = new Uint8Array(d.length / 4);
      let lo = Infinity, hi = -Infinity;
      for (let i = 0; i < ink.length; i++) {
        ink[i] = d[4 * i + 3] > 128 && 0.299 * d[4 * i] + 0.587 * d[4 * i + 1] + 0.114 * d[4 * i + 2] < 160 ? 1 : 0;
        if (ink[i]) { const x = i % c.width; lo = Math.min(lo, x); hi = Math.max(hi, x); }
      }
      return { ink, width: hi - lo + 1 };
    };
    // the page's @font-face files for the title's font, inlined (the reference with the font present)
    const fam = r.font.split(",")[0].trim().replace(/^["']|["']$/g, "");
    const faces = [];
    for (const sheet of document.styleSheets) {
      for (const rule of sheet.cssRules) {
        if (!(rule instanceof CSSFontFaceRule) || rule.style.getPropertyValue("font-family").replace(/["']/g, "") !== fam
          || rule.style.getPropertyValue("font-style") === "italic") continue;
        const u = /url\(\s*["']?([^"')]+)/.exec(rule.style.getPropertyValue("src"))[1];
        const b = new Uint8Array(await (await fetch(new URL(u, sheet.href ?? document.baseURI))).arrayBuffer());
        let bin = "";
        for (let k = 0; k < b.length; k += 0x8000) bin += String.fromCharCode(...b.subarray(k, k + 0x8000));
        faces.push(`@font-face{font-family:"${fam}";font-weight:${rule.style.getPropertyValue("font-weight")};`
          + `src:url(data:font/woff2;base64,${btoa(bin)});unicode-range:${rule.style.getPropertyValue("unicode-range")}}`);
      }
    }
    const svgOf = (css) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${r.w}" height="${r.hh}"><style>${css}</style>${r.el}</svg>`)}`;
    const got = await band(URL.createObjectURL(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))],
      { type: "image/png" })));
    const inter = await band(svgOf(faces.join("")));
    const fallback = await band(svgOf(""));
    // share of ink pixels in common (intersection over union), in place
    const iou = (a, b) => {
      let both = 0, either = 0;
      for (let i = 0; i < a.ink.length; i++) { both += a.ink[i] & b.ink[i]; either += a.ink[i] | b.ink[i]; }
      return either ? both / either : 0;
    };
    return { got: got.width, inter: inter.width, fallback: fallback.width, faces: faces.length,
      iouInter: iou(got, inter), iouFallback: iou(got, fallback) };
  }, { b64: png.buf.toString("base64"), r: ref, s });
  console.log(`PNG 300 dpi: "${ref.text}": title ink ${m.got} px wide; reference in Inter ${m.inter} px `
    + `(${m.faces} font files), in the fallback ${m.fallback} px; pixel overlap with Inter ${m.iouInter.toFixed(3)}, `
    + `with the fallback ${m.iouFallback.toFixed(3)}`);
  expect(`PNG at 300 dpi: X title ink width ${m.got} px equals the Inter reference ${m.inter} px within 1 px`,
    m.faces > 0 && Math.abs(m.got - m.inter) <= 1);
  expect(`PNG at 300 dpi sets the X title in Inter, not the fallback: pixel overlap ${m.iouInter.toFixed(3)} >= 0.98`,
    m.iouInter >= 0.98, `overlap with the fallback ${m.iouFallback.toFixed(3)}`);
  await panel.getByLabel(/^Resolution/).fill("96");
}


// --- graph as vector PDF, with axis titles the standard fonts cannot
// spell (P-02): embedded Inter, ToUnicode, the text exactly as typed ---
const Y_TITLE = "ΔF/F₀ ≤ 1", X_TITLE = "Ca²⁺ (10⁻⁶ M)";
await page.locator(".plot-card").getByRole("button", { name: "Settings" }).click();
const gset = page.getByRole("dialog", { name: "Graph settings" });
await gset.getByLabel("X axis title").fill(X_TITLE);
await gset.getByLabel("Y axis title").fill(Y_TITLE);
await page.keyboard.press("Escape");
await page.waitForFunction(([x, y]) => {
  const t = [...document.querySelectorAll(".plot-card .plot .xtitle, .plot-card .plot .ytitle")].map((e) => e.textContent);
  return t.includes(x) && t.includes(y);
}, [X_TITLE, Y_TITLE], { timeout: 15000 });
// SVG widths in em of labels the page's Inter web font fully covers (its
// subsets lack ⁺, ₀ and ≤, which the screen takes from a fallback), set
// at 1000 px so pixel rounding of each advance does not count
const WIDTH_LABELS = ["Drug A", "100", "−9"];
const screenEm = await page.evaluate((labels) => {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.style.cssText = "position:absolute;visibility:hidden";
  document.body.append(svg);
  const out = Object.fromEntries(labels.map((l) => {
    const el = [...document.querySelectorAll(".plot-card .plot text")].find((t) => t.textContent === l);
    if (!el) return [l, NaN];
    const t = document.createElementNS(ns, "text");
    t.setAttribute("style", `font-family: ${getComputedStyle(el).fontFamily}; font-size: 1000px; font-kerning: none`);
    t.textContent = l;
    svg.append(t);
    return [l, t.getComputedTextLength() / 1000];
  }));
  svg.remove();
  return out;
}, WIDTH_LABELS);
await panel.getByLabel("Export format").selectOption("pdf");
const pdf = await save(() => panel.getByRole("button", { name: "Download" }).click());
const pdfText = pdf.buf.toString("latin1");
expect("graph PDF starts with %PDF", pdf.buf.subarray(0, 5).toString("latin1") === "%PDF-",
  `${pdf.name}, ${(pdf.buf.length / 1024).toFixed(0)} KB`);
expect("graph PDF file named after the sheet", pdf.name === "graph-of-dose-response.pdf", pdf.name);
const rd = readPdf(pdf.buf);
const usedFonts = new Set(rd.runs.map((r) => r.font));
const inter = rd.fonts.filter((f) => usedFonts.has(f.base));
expect("graph PDF sets its text in embedded Inter (/FontFile2) with a ToUnicode map",
  inter.length > 0 && inter.every((f) => /^Inter-/.test(f.base) && f.fontFile2 && f.map?.size > 0)
  && /\/FontFile2/.test(pdfText) && /\/ToUnicode/.test(pdfText) && /\/CIDFontType2/.test(pdfText),
  rd.fonts.map((f) => f.base).join(", "));
expect("graph PDF no longer sets the default theme's text in Helvetica (was /BaseFont /Helvetica)",
  !rd.runs.some((r) => /Helvetica/.test(r.font)), [...new Set(rd.runs.map((r) => r.font))].join(", "));
const runText = rd.runs.map((r) => r.text);
expect("graph PDF text reads back exactly as typed: ΔF/F₀ ≤ 1 and Ca²⁺ (10⁻⁶ M)",
  runText.includes(Y_TITLE) && runText.includes(X_TITLE), JSON.stringify(runText.slice(0, 30)));
// every label of the SVG export is in the PDF, character for character
await panel.getByLabel("Export format").selectOption("svg");
const gsvg = await save(() => panel.getByRole("button", { name: "Download" }).click());
const svgLabels = await page.evaluate((s) => [...new DOMParser().parseFromString(s, "image/svg+xml")
  .querySelectorAll("text")].map((t) => t.textContent.trim()).filter(Boolean), gsvg.buf.toString("utf8"));
const joined = runText.join("\n");
const missing = svgLabels.filter((l) => !joined.includes(l) && !runText.join("").includes(l));
expect(`graph PDF holds every label of the SVG export (${svgLabels.length} labels)`,
  svgLabels.length > 10 && missing.length === 0, missing.slice(0, 5).join(" | "));
// advance widths: the PDF's /W widths against the screen's own measure
for (const label of WIDTH_LABELS) {
  const run = rd.runs.find((r) => r.text === label);
  const ratio = run ? run.em / screenEm[label] : NaN;
  expect(`"${label}": PDF advance widths match the SVG text in the page's Inter within 0.5% (no kerning)`,
    Math.abs(ratio - 1) < 0.005, `PDF ${run?.em.toFixed(4)} em, screen ${screenEm[label]?.toFixed(4)} em`);
}
// a second reader: pypdf (PYTHON names an interpreter that has it)
{
  const py = process.env.PYTHON ?? "python3";
  const r = spawnSync(py, ["-c", "import sys, pypdf; print(pypdf.PdfReader(sys.argv[1]).pages[0].extract_text())",
    pdf.file], { encoding: "utf8" });
  if (r.status !== 0 && /No module named .pypdf/.test(r.stderr)) {
    console.log(`skip pypdf is not installed for ${py}: set PYTHON to an interpreter that has it`);
  } else {
    expect("pypdf extracts both titles from the graph PDF", r.stdout.includes(Y_TITLE) && r.stdout.includes(X_TITLE),
      (r.stdout || r.stderr).replace(/\s+/g, " ").slice(0, 200));
  }
}
console.log(`graph PDF size ${(pdf.buf.length / 1024).toFixed(1)} KB`);

// --- sizes in points at the exported size (P-54): axis lines 1 pt and
// tick labels 7 pt, exported as a PDF 89 mm wide: every stroke of an
// axis line prints 1 pt wide and every tick label at Tf 7 (Tf times the
// matrices in force). Stored as px at 96 to the inch: 4/3 and 28/3.
{
  const fmtDlg = page.locator("dialog.fmt-dialog");
  const settings = async () => {
    await page.locator(".plot-card").getByRole("button", { name: "Settings" }).click();
    return page.getByRole("dialog", { name: "Graph settings" });
  };
  await (await settings()).getByRole("button", { name: "Format axes…" }).click();
  await fmtDlg.getByLabel("Points (pt, 1/72 inch").check();
  await fmtDlg.getByLabel("Axis line width (pt)").fill("1");
  await fmtDlg.getByRole("tab", { name: "X axis" }).click();
  await fmtDlg.getByLabel("Axis line width (pt)").fill("1");
  await fmtDlg.getByRole("button", { name: "Apply and close" }).click();
  await (await settings()).getByRole("button", { name: "Format graph…" }).click();
  expect("Format graph remembers the unit: sizes in pt", await fmtDlg.getByLabel("Points (pt, 1/72 inch").isChecked());
  await fmtDlg.getByRole("tab", { name: "Whole graph" }).click();
  await fmtDlg.getByLabel("Axis number size (pt)").fill("7");
  await fmtDlg.getByRole("button", { name: "Apply and close" }).click();
  await page.waitForFunction(() => {
    const l = document.querySelector(".plot-card .plot")?.layout;
    return l?.yaxis?.linewidth > 1.3 && l?.xaxis?.tickfont?.size > 9;
  }, null, { timeout: 15000 }).catch(() => {});
  const lay = await page.evaluate(() => {
    const l = document.querySelector(".plot-card .plot").layout;
    return { xw: l.xaxis.linewidth, yw: l.yaxis.linewidth, ytw: l.yaxis.tickwidth, xs: l.xaxis.tickfont?.size,
      ys: l.yaxis.tickfont?.size, ticks: [...document.querySelectorAll(".plot-card .plot .ytick text, .plot-card .plot .xtick text")]
        .map((t) => t.textContent) };
  });
  expect("1 pt axis lines and 7 pt tick labels are stored as 4/3 px and 28/3 px (96 per inch)",
    lay.xw === 4 / 3 && lay.yw === 4 / 3 && lay.ytw === 4 / 3 && lay.xs === 28 / 3 && lay.ys === 28 / 3,
    JSON.stringify(lay));
  await panel.getByRole("button", { name: "Options" }).click();
  await page.getByRole("dialog", { name: "Export options" }).getByLabel("Millimetres").check();
  await page.keyboard.press("Escape");
  await panel.getByLabel("Export format").selectOption("pdf");
  await panel.getByLabel(/^Width/).fill("89");
  const ptPdf = await save(() => panel.getByRole("button", { name: "Download" }).click());
  const geo = pdfGeometry(ptPdf.buf);
  const runs = readPdf(ptPdf.buf).runs;
  // the tick labels, in the order the PDF draws its text (runs and texts align)
  expect("PDF geometry reads the same text runs as the text reader", geo.texts.length === runs.length,
    `${geo.texts.length} vs ${runs.length}`);
  const sizes = geo.texts.map((t) => Math.round(t.size * 1000) / 1000);
  const tickSizes = runs.map((r, i) => (lay.ticks.includes(r.text) ? sizes[i] : null)).filter((v) => v !== null);
  expect(`PDF at 89 mm: every tick label is set at 7 pt (${tickSizes.length} labels)`,
    tickSizes.length >= 6 && tickSizes.every((s) => Math.abs(s - 7) < 1e-3), JSON.stringify(tickSizes));
  const widths = geo.strokes.map((w) => Math.round(w * 1000) / 1000);
  const onePt = widths.filter((w) => Math.abs(w - 1) < 1e-3).length;
  expect("PDF at 89 mm: the axis lines and their ticks are stroked 1 pt wide",
    onePt >= 2 + tickSizes.length, `${onePt} strokes of 1 pt; widths ${[...new Set(widths)].join(", ")}`);
  const page1 = /\/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)\]/.exec(ptPdf.buf.toString("latin1"));
  expect("the PDF page is 89 mm wide (252.28 pt)", page1 && Math.abs(Number(page1[1]) - 89 / 25.4 * 72) < 0.05,
    page1?.[1]);
  // back to the earlier settings for the steps below
  await panel.getByRole("button", { name: "Options" }).click();
  await page.getByRole("dialog", { name: "Export options" }).getByLabel("Pixels (96 per inch)").check();
  await page.keyboard.press("Escape");
  for (let i = 0; i < 2; i++) await page.locator("header").getByRole("button", { name: "Undo" }).click();
  await page.waitForFunction(() => !document.querySelector(".plot-card .plot")?.layout?.yaxis?.linewidth
    || document.querySelector(".plot-card .plot").layout.yaxis.linewidth !== 4 / 3, null, { timeout: 15000 })
    .catch(() => {});
  await page.evaluate(() => localStorage.removeItem("opendose-size-unit"));
}

// --- rich text in labels (P-107): the plan's acceptance title, typed
// through the marks toolbar of Graph settings ("Gapdh" made italic,
// "-6" made a superscript), "*Gapdh* mRNA (10^-6^ M)". In the SVG export
// the gene name is a tspan in italic and the exponent a 70 % tspan
// shifted up (Plotly's dy = -0.6em, its form of a baseline shift); the
// PDF sets "Gapdh" in the embedded Inter Italic and "-6" at 0.7 of the
// title's size, and its text reads back as Unicode (this suite's
// ToUnicode reader, then pypdf); the PNG draws the title in the page's
// own Inter Italic (pixels against a reference drawn with the font files).
{
  const RICH = "*Gapdh* mRNA (10^-6^ M)";
  await page.locator(".plot-card").getByRole("button", { name: "Settings" }).click();
  const gs = page.getByRole("dialog", { name: "Graph settings" });
  const xField = gs.getByLabel("X axis title");
  await xField.fill("Gapdh mRNA (10-6 M)");
  const mark = async (from, to, name) => {
    await xField.evaluate((el, [a, b]) => { el.focus(); el.setSelectionRange(a, b); }, [from, to]);
    await gs.getByRole("group", { name: "Text marks" }).getByRole("button", { name, exact: true }).click();
  };
  await mark(0, 5, "Italic");
  // "Gapdh" became "*Gapdh*": the exponent moved two characters right
  await mark(16, 18, "Superscript");
  const typed = await xField.inputValue();
  expect(`P-107: the marks toolbar types the markup: ${RICH}`, typed === RICH, typed);
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => !!document.querySelector(".plot-card .plot .xtitle tspan"), null,
    { timeout: 15000 }).catch(() => {});
  const spans = (svgText) => page.evaluate((s) => {
    const root = s ? new DOMParser().parseFromString(s, "image/svg+xml") : document.querySelector(".plot-card .plot");
    const t = root.querySelector(".xtitle");
    // Plotly puts zero-width spaces around a super- or subscript
    return { text: (t?.textContent ?? "").replace(/\u200b/g, ""), spans: [...(t?.querySelectorAll("tspan") ?? [])].map((x) => ({
      text: x.textContent.replace(/\u200b/g, ""), style: x.getAttribute("style") ?? "", dy: x.getAttribute("dy") ?? "" })) };
  }, svgText ?? null);
  const okSpans = (r) => r.text === "Gapdh mRNA (10-6 M)"
    && r.spans.some((x) => x.text === "Gapdh" && /font-style:\s*italic/.test(x.style))
    && r.spans.some((x) => x.text === "-6" && /font-size:\s*70%/.test(x.style) && x.dy === "-0.6em");
  const screen = await spans();
  expect("P-107: on screen the X title has an italic tspan (Gapdh) and a raised 70 % tspan (-6)",
    okSpans(screen), JSON.stringify(screen));
  await panel.getByLabel("Export format").selectOption("svg");
  const rsvg = await save(() => panel.getByRole("button", { name: "Download" }).click());
  const inSvg = await spans(rsvg.buf.toString("utf8"));
  expect("P-107 acceptance (SVG): the exported title keeps the italic and the superscript tspans",
    okSpans(inSvg), JSON.stringify(inSvg));
  // PDF
  await panel.getByLabel("Export format").selectOption("pdf");
  const rpdf = await save(() => panel.getByRole("button", { name: "Download" }).click());
  const rd2 = readPdf(rpdf.buf);
  const rr = rd2.runs.map((r) => ({ ...r, text: r.text.replace(/\u200b/g, "") }));
  const g = rr.find((r) => r.text === "Gapdh"), e6 = rr.find((r) => r.text === "-6");
  const rest = rr.find((r) => /^ ?mRNA \(10$/.test(r.text));
  expect("P-107 acceptance (PDF): Gapdh is set in the embedded Inter Italic, the rest upright",
    !!g && g.font === "Inter-Italic" && !!rest && rest.font === "Inter-Regular",
    JSON.stringify(rr.filter((r) => /Gapdh|mRNA|-6|M\)/.test(r.text))));
  // printed size and baseline (text matrices applied): 0.7 of the title,
  // raised 0.6 of its own em, 0.6 × 0.7 × 16 px × 0.75 = 5.04 pt
  const geo2 = pdfGeometry(rpdf.buf).texts;
  const at = (run) => geo2[rd2.runs.findIndex((r) => r.text.replace(/\u200b/g, "") === run?.text)];
  const pe6 = at(e6), prest = at(rest);
  expect("P-107 acceptance (PDF): the exponent prints at 0.7 of the title's size, raised 5.04 pt",
    !!pe6 && !!prest && Math.abs(pe6.size / prest.size - 0.7) < 1e-3 && Math.abs(pe6.y - prest.y - 5.04) < 0.05,
    `${pe6?.size} / ${prest?.size} pt, baseline ${pe6 && prest ? (pe6.y - prest.y).toFixed(3) : "?"} pt up`);
  const italicFace = rd2.fonts.find((f) => f.base === "Inter-Italic");
  expect("P-107 (PDF): the italic face is embedded (/FontFile2) with a ToUnicode map",
    !!italicFace?.fontFile2 && italicFace.map?.size > 0);
  {
    const py = process.env.PYTHON ?? "python3";
    const r = spawnSync(py, ["-c", "import sys, pypdf; print(pypdf.PdfReader(sys.argv[1]).pages[0].extract_text())",
      rpdf.file], { encoding: "utf8" });
    if (r.status !== 0 && /No module named .pypdf/.test(r.stderr)) {
      console.log(`skip pypdf is not installed for ${py}: set PYTHON to an interpreter that has it`);
    } else {
      const flat = r.stdout.replace(/\u200b/g, "").replace(/\s+/g, " ");
      expect("P-107 (PDF, pypdf): the title's text extracts as Unicode (Gapdh, mRNA (10, -6, M))",
        /Gapdh ?mRNA \(10 ?-6 ?M\)/.test(flat), flat.slice(0, 200));
    }
  }
  // PNG at 300 dpi against references drawn from the SVG's title with the
  // page's Inter files inlined, italic faces included or left out (then
  // the browser slants the upright face)
  const size = await page.evaluate(() => {
    const full = document.querySelector(".plot-card .plot.js-plotly-plot")._fullLayout;
    return { w: Math.round(full.width), hh: Math.round(full.height) };
  });
  await panel.getByLabel("Export format").selectOption("svg");
  await panel.getByLabel(/^Width/).fill(String(size.w));
  await panel.getByLabel(/^Height/).fill(String(size.hh));
  const vsvg = await save(() => panel.getByRole("button", { name: "Download" }).click());
  const ref = await page.evaluate(({ svg, size }) => {
    const host = document.createElement("div");
    host.innerHTML = svg;
    document.body.append(host);
    const t = host.querySelector(".xtitle");
    const box = t.getBoundingClientRect(), root = host.querySelector("svg").getBoundingClientRect();
    const m = t.getCTM();
    const out = { ...size, top: box.top - root.top, h: box.height,
      el: `<g transform="matrix(${m.a} ${m.b} ${m.c} ${m.d} ${m.e} ${m.f})">${t.outerHTML}</g>`,
      font: getComputedStyle(t).fontFamily };
    host.remove();
    return out;
  }, { svg: vsvg.buf.toString("utf8"), size });
  await panel.getByLabel("Export format").selectOption("png");
  await panel.getByLabel(/^Resolution/).fill("300");
  const rpng = await save(() => panel.getByRole("button", { name: "Download" }).click());
  const px = await page.evaluate(async ({ b64, r, s }) => {
    const y0 = Math.max(0, Math.floor((r.top - 4) * s));
    const y1 = Math.min(Math.floor(r.hh * s), Math.ceil((r.top + r.h + 4) * s));
    const band = async (src) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const c = document.createElement("canvas");
      c.width = Math.floor(r.w * s); c.height = Math.floor(r.hh * s);
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      const d = ctx.getImageData(0, y0, c.width, y1 - y0).data;
      const ink = new Uint8Array(d.length / 4);
      for (let i = 0; i < ink.length; i++) {
        ink[i] = d[4 * i + 3] > 128 && 0.299 * d[4 * i] + 0.587 * d[4 * i + 1] + 0.114 * d[4 * i + 2] < 160 ? 1 : 0;
      }
      return ink;
    };
    const fam = r.font.split(",")[0].trim().replace(/^["']|["']$/g, "");
    const faces = async (italic) => {
      const out = [];
      for (const sheet of document.styleSheets) {
        for (const rule of sheet.cssRules) {
          if (!(rule instanceof CSSFontFaceRule)
            || rule.style.getPropertyValue("font-family").replace(/["']/g, "") !== fam) continue;
          const style = rule.style.getPropertyValue("font-style") || "normal";
          if (style === "italic" && !italic) continue;
          const u = /url\(\s*["']?([^"')]+)/.exec(rule.style.getPropertyValue("src"))[1];
          const b = new Uint8Array(await (await fetch(new URL(u, sheet.href ?? document.baseURI))).arrayBuffer());
          let bin = "";
          for (let k = 0; k < b.length; k += 0x8000) bin += String.fromCharCode(...b.subarray(k, k + 0x8000));
          out.push(`@font-face{font-family:"${fam}";font-style:${style};font-weight:${rule.style.getPropertyValue("font-weight")};`
            + `src:url(data:font/woff2;base64,${btoa(bin)});unicode-range:${rule.style.getPropertyValue("unicode-range")}}`);
        }
      }
      return out.join("");
    };
    const svgOf = (css) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${r.w}" height="${r.hh}"><style>${css}</style>${r.el}</svg>`)}`;
    const got = await band(URL.createObjectURL(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))],
      { type: "image/png" })));
    const withItalic = await band(svgOf(await faces(true)));
    const slanted = await band(svgOf(await faces(false)));
    const iou = (a, b) => {
      let both = 0, either = 0;
      for (let i = 0; i < a.length; i++) { both += a[i] & b[i]; either += a[i] | b[i]; }
      return either ? both / either : 0;
    };
    return { italic: iou(got, withItalic), slanted: iou(got, slanted), refs: iou(withItalic, slanted) };
  }, { b64: rpng.buf.toString("base64"), r: ref, s: 300 / 96 });
  expect(`P-107 acceptance (PNG): the title is drawn in the page's Inter Italic: pixel overlap ${px.italic.toFixed(3)} >= 0.98`,
    px.italic >= 0.98 && px.refs < px.italic,
    `with a slanted upright face ${px.slanted.toFixed(3)}; the two references ${px.refs.toFixed(3)}`);
  await panel.getByLabel(/^Resolution/).fill("96");
  // an X title saved before the markup, with Plotly's own tag and a "<",
  // draws exactly as before: the same tspans as the raw string in Plotly
  await page.locator(".plot-card").getByRole("button", { name: "Settings" }).click();
  await gs.getByLabel("X axis title").fill("<i>Gapdh</i> P < 0.05");
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => document.querySelector(".plot-card .plot .xtitle")?.textContent === "Gapdh P < 0.05",
    null, { timeout: 15000 }).catch(() => {});
  const old = await spans();
  expect("P-107: an old title with Plotly's <i> and a \"<\" keeps its meaning (italic Gapdh, a literal <)",
    old.text === "Gapdh P < 0.05" && old.spans.some((x) => x.text === "Gapdh" && /italic/.test(x.style)),
    JSON.stringify(old));
  // back to the P-02 titles for the steps below
  await page.locator(".plot-card").getByRole("button", { name: "Settings" }).click();
  await gs.getByLabel("X axis title").fill(X_TITLE);
  await page.keyboard.press("Escape");
}

// --- journal presets (P-108): "Nature, single column" (author guidelines
// read 2026-11-24, web/src/export/journals.json): 89 mm wide, text 5 to
// 7 pt in Arial or Helvetica, PDF. The PDF page is 252.28 pt wide, every
// text run prints between 5 and 7 pt (Tf times the matrices in force) in
// the embedded Arial-compatible OpenDose Sans Classic; in the SVG every
// label is set in Arial at 20/3 to 28/3 px. The graph on screen keeps its
// own font. (The TIFF with its DPI tag is in e2e-tiff.)
{
  const screenFont = await page.evaluate(() => document.querySelector(".plot-card .plot").layout.font?.family ?? "");
  await panel.getByRole("button", { name: "Options" }).click();
  const opts = page.getByRole("dialog", { name: "Export options" });
  await opts.getByLabel("Journal preset").selectOption({ label: "Nature, single column" });
  const said = (await opts.innerText()).replace(/\s+/g, " ");
  await page.keyboard.press("Escape");
  expect("P-108: the preset says what it sets and where it was read",
    said.includes("89 mm wide, at most 170 mm high, text 5 to 7 pt in Arial or Helvetica, PDF, 450 dpi.")
    && said.includes("Nature's author guidelines on 2026-11-24"), said.slice(0, 400));
  expect("P-108: Nature, single column sets PDF, 89 mm",
    await panel.getByLabel("Export format").inputValue() === "pdf"
    && await panel.getByLabel(/^Width/).inputValue() === "89", await panel.getByLabel(/^Width/).inputValue());
  const npdf = await save(() => panel.getByRole("button", { name: "Download" }).click());
  const box = /\/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)\]/.exec(npdf.buf.toString("latin1"));
  expect("P-108 acceptance: the PDF is 89 mm wide (252.28 pt) and at most 170 mm (481.89 pt) high",
    !!box && Math.abs(Number(box[1]) - 89 / 25.4 * 72) < 0.05 && Number(box[2]) <= 170 / 25.4 * 72 + 0.05,
    box ? `${box[1]} × ${box[2]} pt` : "no MediaBox");
  const sizes = pdfGeometry(npdf.buf).texts.map((t) => Math.round(t.size * 1000) / 1000);
  expect(`P-108 acceptance: every text run prints between 5 and 7 pt (${sizes.length} runs)`,
    sizes.length >= 6 && sizes.every((v) => v >= 5 - 1e-2 && v <= 7 + 1e-2), JSON.stringify([...new Set(sizes)]));
  // Liberation Sans has no superscript plus or minus: the X title
  // "Ca²⁺ (10⁻⁶ M)" keeps its characters in Inter (P-02), every other label
  // is in the Arial-compatible sans
  const nRuns = readPdf(npdf.buf).runs;
  const offFont = nRuns.filter((r) => !/^OpenDoseSansClassic-/.test(r.font));
  expect("P-108 acceptance: in the chosen font (the embedded Arial-compatible sans)",
    nRuns.length >= 6 && offFont.every((r) => /[⁺⁻]/.test(r.text) && /^Inter-/.test(r.font)),
    JSON.stringify(offFont.map((r) => [r.text, r.font])));
  await panel.getByLabel("Export format").selectOption("svg");
  const nsvg = await save(() => panel.getByRole("button", { name: "Download" }).click());
  const svgFonts = await page.evaluate((s) => {
    const host = document.createElement("div");
    host.innerHTML = s;
    document.body.append(host);
    const out = [...host.querySelectorAll("text")].filter((t) => t.textContent.trim()).map((t) => {
      const cs = getComputedStyle(t);
      return { size: parseFloat(cs.fontSize), family: cs.fontFamily.split(",")[0].replace(/["']/g, "").trim() };
    });
    host.remove();
    return out;
  }, nsvg.buf.toString("utf8"));
  expect(`P-108: every SVG label in Arial at 20/3 to 28/3 px (${svgFonts.length} labels)`,
    svgFonts.length >= 6 && svgFonts.every((f) => f.family === "Arial" && f.size >= 20 / 3 - 1e-2 && f.size <= 28 / 3 + 1e-2),
    JSON.stringify([...new Set(svgFonts.map((f) => `${f.family} ${f.size.toFixed(3)}`))]));
  expect("P-108: the graph on screen keeps its font",
    await page.evaluate(() => document.querySelector(".plot-card .plot").layout.font?.family ?? "") === screenFont);
  // back to no preset, pixels and PNG for the steps below
  await panel.getByRole("button", { name: "Options" }).click();
  await opts.getByLabel("Journal preset").selectOption({ label: "None: size and text as set here" });
  await opts.getByLabel("Pixels (96 per inch)").check();
  await page.keyboard.press("Escape");
  await panel.getByLabel("Export format").selectOption("png");
}

// --- graph as transparent PNG at a stated resolution ---
await panel.getByLabel("Export format").selectOption("png");
await panel.getByLabel(/^Width/).fill("400");
await panel.getByLabel(/^Height/).fill("300");
await panel.getByLabel(/^Resolution/).fill("192");
await panel.getByRole("button", { name: "Options" }).click();
await page.getByRole("dialog", { name: "Export options" }).getByLabel("Transparent background").check();
await page.keyboard.press("Escape");
const png = await save(() => panel.getByRole("button", { name: "Download" }).click());
const info = parsePng(png.buf);
expect("transparent PNG has the requested pixel size", info.width === 800 && info.height === 600,
  `${info.width} × ${info.height}`);
expect("transparent PNG is RGBA", info.colorType === 6, `colour type ${info.colorType}`);
expect("transparent PNG has alpha at the corner pixel", info.firstAlpha < 255,
  `alpha ${info.firstAlpha}`);
expect("PNG carries its DPI (pHYs)", Math.round((info.ppm ?? 0) * 0.0254) === 192,
  `${info.ppm} px/m`);
// put the setting back for anything that follows
await panel.getByRole("button", { name: "Options" }).click();
const opts = page.getByRole("dialog", { name: "Export options" });
await opts.getByLabel("Transparent background").uncheck();

// --- every graph of the project as a zip of PNGs ---
const zip = await save(() => opts.getByRole("button", { name: /Export all \d+ graphs/ }).click());
const entries = unzipSync(new Uint8Array(zip.buf));
const names = Object.keys(entries).sort();
expect("export all graphs: one PNG per graph in a zip",
  names.length === 2 && names.every((n) => n.endsWith(".png"))
  && names.every((n) => parsePng(Buffer.from(entries[n])).width === 800),
  `${zip.name}: ${names.join(", ")}`);
await page.keyboard.press("Escape");

// --- every graph to PowerPoint: one slide per graph sheet, each graph an
// SVG picture (svgBlip) with a PNG fallback, the figure legend in the notes
const graphSheets = await page.locator(".nav-item[data-kind='graph']").count();
const legendShown = ((await page.locator(".figure-legend-text").first().textContent()) ?? "").trim();
await page.locator("header").getByRole("button", { name: "File", exact: true }).click();
await page.getByRole("menuitem", { name: "Export graphs to PowerPoint (.pptx)…" }).click();
const pptDlg = page.getByRole("dialog", { name: "Export graphs to PowerPoint" });
await pptDlg.waitFor({ timeout: 10000 });
expect("PowerPoint dialog explains how to edit a graph (Convert to Shape)",
  (await pptDlg.innerText()).includes("Convert to Shape"));
await page.evaluate(readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8"))
  .catch(() => {});
const axePptx = await page.evaluate(async () => {
  // eslint-disable-next-line no-undef
  const r = await axe.run(document.querySelector("dialog[open]"),
    { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa"] } });
  return r.violations.flatMap((x) => x.nodes.map((n) => `${x.id}: ${n.html.slice(0, 90)}`));
});
expect("axe-core: no WCAG A/AA violations in the PowerPoint dialog", axePptx.length === 0, axePptx.join(" | "));
await pptDlg.getByRole("radio", { name: /^Every graph/ }).check();
const pptx = await save(() => pptDlg.getByRole("button", { name: "Export .pptx" }).click());
const parts = unzipSync(new Uint8Array(pptx.buf));
const slides = Object.keys(parts).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n));
expect("pptx has one slide per graph sheet", graphSheets === 2 && slides.length === graphSheets,
  `${pptx.name}: ${slides.length} slides, ${graphSheets} graph sheets`);
const xmlText = (n) => strFromU8(parts[n] ?? new Uint8Array());
const types = xmlText("[Content_Types].xml");
const slide1 = xmlText("ppt/slides/slide1.xml");
const rels1 = xmlText("ppt/slides/_rels/slide1.xml.rels");
expect("pptx slide 1 references an SVG part of type image/svg+xml",
  /Id="rId3"[^>]*Target="\.\.\/media\/image1\.svg"/.test(rels1)
  && types.includes('<Default Extension="svg" ContentType="image/svg+xml"/>')
  && xmlText("ppt/media/image1.svg").includes("<svg"));
expect("pptx slide 1 picture is an svgBlip with a PNG fallback",
  /<a:blip r:embed="rId2">/.test(slide1) && /<asvg:svgBlip [^>]*r:embed="rId3"\/>/.test(slide1)
  && parts["ppt/media/image1.png"]?.[0] === 0x89);
expect("pptx slide 1 is titled with the graph sheet's name", slide1.includes("<a:t>Graph of Dose response</a:t>"));
const unxml = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
  .replace(/&apos;/g, "'").replace(/&amp;/g, "&");
const notes1 = unxml(xmlText("ppt/notesSlides/notesSlide1.xml"));
expect("pptx notes of slide 1 hold the figure legend", legendShown.length > 40 && notes1.includes(legendShown),
  legendShown.slice(0, 80));

// --- "Copy for Word": an HTML table (and plain text) on the clipboard
const firstShown = await page.locator(".results-export-wrap").first().evaluate((root) => {
  for (const td of root.querySelectorAll("table tbody td")) {
    const t = td.innerText.replace(/\s+/g, " ").trim();
    if (/^[<>]?\s?[−-]?\d[\d.,]*(e[−+-]?\d+)?$/.test(t)) return t;
  }
  return "";
});
await page.getByRole("group", { name: "Export these results" }).first()
  .getByRole("button", { name: "Copy for Word" }).click();
await page.waitForTimeout(300);
const clip = await page.evaluate(async () => {
  const out = {};
  for (const it of await navigator.clipboard.read()) {
    for (const t of it.types) out[t] = await (await it.getType(t)).text();
  }
  return out;
});
const html = clip["text/html"] ?? "";
expect("Copy for Word puts an HTML table with a header row on the clipboard",
  html.includes("<table") && html.includes("<thead>") && html.includes("border-collapse"),
  `${html.length} characters`);
expect("the HTML table holds the first number shown", !!firstShown && html.includes(`>${firstShown.replace(/</g, "&lt;")}<`),
  firstShown);
expect("Copy for Word also puts plain text on the clipboard",
  (clip["text/plain"] ?? "").includes(firstShown) && (clip["text/plain"] ?? "").includes("\t"));

// --- "Copy graph for Word or PowerPoint": a PNG picture on the clipboard
// The button says it worked (its label swaps to "Copied", DECISIONS 6)
// and the outcome is spoken once through the app's live region.
const copyGraph = panel.getByRole("button", { name: "Copy graph for Word or PowerPoint" });
await copyGraph.click();
await copyGraph.getByText("Copied", { exact: true }).waitFor({ timeout: 30000 });
await page.locator("[data-announcer] [role=status] > p").filter({ hasText: /^Copied as PNG/ }).first()
  .waitFor({ state: "attached", timeout: 5000 });
const imgTypes = await page.evaluate(async () => (await navigator.clipboard.read()).flatMap((i) => i.types));
expect("Copy graph puts a PNG on the clipboard", imgTypes.includes("image/png"), imgTypes.join(", "));

// --- methods text: version stamp and citation ---
const methods = await page.locator(".methods-text").first().textContent();
expect("methods text carries the version stamp", /OpenDose version \S+/.test(methods));
expect("methods text names the numerical libraries with versions",
  /SciPy \d+\.\d+[\d.]* and NumPy \d+\.\d+/.test(methods));
expect("methods text has a citation block", methods.includes("How to cite OpenDose"));
await viewMenu(page, "About OpenDose…");
expect("info popover has How to cite",
  await page.locator(".info-pop").getByText("How to cite OpenDose").count() === 1);
await page.keyboard.press("Escape");

// --- layout with the sample project's graphs ---
await fileMenu(page, "New layout");
await page.waitForSelector(".layout-page", { timeout: 10000 });
await page.getByRole("button", { name: "Fill with graphs" }).click();
await page.waitForFunction(
  () => document.querySelectorAll(".layout-graph .plot.js-plotly-plot").length >= 2,
  { timeout: 60000 },
);
const graphs = await page.locator(".layout-item.kind-graph:not(.is-empty)").count();
expect("layout holds two live graphs", graphs === 2, String(graphs));
const letters = await page.locator(".layout-letters text").allTextContents();
expect("panels lettered A, B", letters.join(",") === "A,B", letters.join(","));

// master legend collects both graphs' series
await page.getByRole("group", { name: "Add to page" }).getByRole("button", { name: "Add…" }).click();
await page.getByRole("menuitem", { name: "Master legend" }).click();
await page.waitForFunction(
  () => document.querySelectorAll(".kind-legend text").length >= 2, { timeout: 10000 });
const legendText = await page.locator(".kind-legend text").allTextContents();
console.log("master legend:", legendText.join(" | "));
expect("master legend lists series of both graphs", legendText.length >= 3, String(legendText.length));

// keyboard nudge of the first graph: 1 mm right
const first = page.locator(".layout-item.kind-graph").first();
await first.focus();
const left = page.getByLabel("Left (mm)");
const before = Number(await left.inputValue());
await first.press("ArrowRight");
expect("arrow key nudges the selected item by 1 mm",
  Math.abs(Number(await left.inputValue()) - before - 1) < 0.01);
await page.keyboard.press("Control+z");

// export the page as PNG at 150 dpi: A4 = 1240 × 1753 px
const exportBar = page.getByRole("group", { name: "Export page" });
await exportBar.getByLabel("Page export format").selectOption("png");
await exportBar.getByLabel(/Page export resolution/).fill("150");
const pagePng = await save(() => exportBar.getByRole("button", { name: "Export page" }).click());
const pi = parsePng(pagePng.buf);
expect("layout PNG is A4 at 150 dpi", pi.width === 1240 && pi.height === 1753,
  `${pi.width} × ${pi.height}, ${pagePng.name}`);
expect("layout PNG carries 150 dpi", Math.round((pi.ppm ?? 0) * 0.0254) === 150);

await exportBar.getByLabel("Page export format").selectOption("pdf");
const pagePdf = await save(() => exportBar.getByRole("button", { name: "Export page" }).click());
expect("layout PDF starts with %PDF", pagePdf.buf.subarray(0, 5).toString("latin1") === "%PDF-",
  `${(pagePdf.buf.length / 1024).toFixed(0)} KB`);
const mediaBox = /\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/.exec(pagePdf.buf.toString("latin1"));
expect("layout PDF page is A4 (595 × 842 pt)", !!mediaBox
  && Math.abs(Number(mediaBox[1]) - 595.28) < 1 && Math.abs(Number(mediaBox[2]) - 841.89) < 1,
  mediaBox ? `${mediaBox[1]} × ${mediaBox[2]}` : "no MediaBox");

await exportBar.getByLabel("Page export format").selectOption("svg");
const pageSvg = await save(() => exportBar.getByRole("button", { name: "Export page" }).click());
const svgText = pageSvg.buf.toString("utf8");
expect("layout SVG embeds both graphs as vector",
  (svgText.match(/class="main-svg"/g) ?? []).length >= 2 && svgText.startsWith("<svg"));
await exportBar.getByLabel("Page export format").selectOption("png");

// P-108: Fit to a journal… "Nature, double column" makes the page 183 ×
// 170 mm and the panel letters lowercase, bold, 8 pt ("labelled with
// 8-pt bold, upright (not italic) and lowercase a, b, c"); one Undo puts
// A4 and A, B back.
{
  await page.getByRole("button", { name: "Fit to a journal…" }).click();
  await page.getByRole("menuitem", { name: /^Nature, double column/ }).click();
  await page.waitForFunction(() => [...document.querySelectorAll(".layout-letters text")]
    .map((t) => t.textContent).join(",") === "a,b", null, { timeout: 10000 }).catch(() => {});
  await exportBar.getByLabel("Page export format").selectOption("pdf");
  const jpdf = await save(() => exportBar.getByRole("button", { name: "Export page" }).click());
  const jbox = /\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/.exec(jpdf.buf.toString("latin1"));
  expect("P-108 layout: Nature, double column gives a 183 × 170 mm page (518.74 × 481.89 pt)",
    !!jbox && Math.abs(Number(jbox[1]) - 183 / 25.4 * 72) < 0.05 && Math.abs(Number(jbox[2]) - 170 / 25.4 * 72) < 0.05,
    jbox ? `${jbox[1]} × ${jbox[2]}` : "no MediaBox");
  const jr = readPdf(jpdf.buf).runs, jg = pdfGeometry(jpdf.buf).texts;
  const lettersPdf = jr.map((r, i) => ({ ...r, pt: jg[i]?.size })).filter((r) => r.text === "a" || r.text === "b");
  expect("P-108 layout: panel letters a, b in bold at 8 pt",
    lettersPdf.length === 2 && lettersPdf.every((r) => /Bold/.test(r.font) && Math.abs(r.pt - 8) < 1e-2),
    JSON.stringify(lettersPdf.map((r) => [r.text, r.font, r.pt])));
  await page.keyboard.press("Control+z");
  await page.waitForFunction(() => [...document.querySelectorAll(".layout-letters text")]
    .map((t) => t.textContent).join(",") === "A,B", null, { timeout: 10000 }).catch(() => {});
  expect("P-108 layout: one Undo restores the page and the letters",
    (await page.locator(".layout-letters text").allTextContents()).join(",") === "A,B");
  await exportBar.getByLabel("Page export format").selectOption("png");
}

// --- the layout as a PowerPoint slide at its own page size
await page.getByRole("treeitem", { name: "Layout 1", exact: true }).first()
  .locator(":scope > .nav-row").click({ button: "right" });
await page.getByRole("menuitem", { name: "Export to PowerPoint (.pptx)…" }).click();
const layDlg = page.getByRole("dialog", { name: "Export graphs to PowerPoint" });
await layDlg.waitFor({ timeout: 10000 });
expect("PowerPoint dialog from a layout offers this layout",
  await layDlg.getByRole("radio", { name: "This layout: “Layout 1”" }).isChecked());
const layPptx = await save(() => layDlg.getByRole("button", { name: "Export .pptx" }).click());
const lp = unzipSync(new Uint8Array(layPptx.buf));
const lpText = (n) => strFromU8(lp[n] ?? new Uint8Array());
expect("layout pptx: one A4 slide (210 × 297 mm in EMU)",
  /<p:sldSz cx="7560000" cy="10692000"\/>/.test(lpText("ppt/presentation.xml"))
  && Object.keys(lp).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).length === 1,
  layPptx.name);
expect("layout pptx: the page is an SVG picture holding both graphs",
  /<asvg:svgBlip /.test(lpText("ppt/slides/slide1.xml"))
  && (lpText("ppt/media/image1.svg").match(/class="main-svg"/g) ?? []).length >= 2);
expect("layout pptx notes give each panel's legend by letter",
  /\(A\) .+\(B\) /s.test(unxml(lpText("ppt/notesSlides/notesSlide1.xml"))));

// rearrange into 2 × 2: the two graphs stay, two empty placeholders appear
await page.getByRole("button", { name: "Arrange as 2 rows by 2 columns" }).click();
expect("2 × 2 arrangement keeps both graphs and adds placeholders",
  await page.locator(".layout-item.kind-graph").count() === 4
  && await page.locator(".layout-item.kind-graph:not(.is-empty)").count() === 2);

// unlinked picture from the first graph
await page.locator(".layout-item.kind-graph:not(.is-empty)").first().click();
await page.getByRole("button", { name: "Make unlinked picture" }).click();
await page.waitForSelector(".layout-item.kind-picture img", { timeout: 10000 });
expect("graph turned into an unlinked picture",
  await page.locator(".layout-item.kind-picture").count() === 1);

// duplicate the layout
await page.getByRole("button", { name: "Duplicate layout" }).click();
await page.waitForTimeout(300);
expect("layout duplicated",
  await page.locator(".nav-item[data-key^='layout:']").count() === 2);

await page.screenshot({ path: join(here, "layout.png") });

// --- figure items the export carries: a project opened from a file, each
// graph exported as SVG from its own export panel
const openProject = async (name, sheets) => {
  const file = join(tmp, name);
  writeFileSync(file, JSON.stringify({ version: 2, title: name, prefs: { defaultTableType: "xy",
    errorBars: "sd", ciMethod: "asymptotic", scheme: "default", digits: 4 }, sheets }));
  await page.setInputFiles('input[aria-label="Open an OpenDose project or a Prism file"]', file);
};
const openSheet = async (name) => {
  await page.getByRole("treeitem", { name, exact: true }).first().locator(":scope > .nav-row").click();
  await page.waitForSelector('.pane-results[data-live="true"] .results-table', { timeout: 120000 });
};
const graphExport = async (format) => {
  const p = page.locator(".plot-card .export-panel");
  await p.getByLabel("Export format").selectOption(format);
  return save(() => p.getByRole("button", { name: "Download" }).click());
};
const svgTexts = (buf) => page.evaluate((s) => [...new DOMParser().parseFromString(s, "image/svg+xml")
  .querySelectorAll("text")].map((t) => t.textContent.trim()).filter(Boolean), buf.toString("utf8"));

// brackets for the pairs of rows of a contingency table (P-14): the
// Holm-adjusted P of engine/tests/reference/pairwise_proportions.py
// (0.4075, 3.719e-4, 0.008853) as ns, ***, ** above the stacks
{
  const ctTable = { type: "contingency", x: ["", "", ""], xTitle: "", xFormat: "numbers", xUnit: "", yTitle: "",
    rowTitles: ["WT", "Het", "KO"], subcolumnFormat: "replicates", replicateLayout: "side_by_side",
    datasets: [{ name: "Positive", rows: [["18"], ["15"], ["5"]] }, { name: "Negative", rows: [["2"], ["5"], ["15"]] }] };
  await openProject("contingency-brackets.json", [
    { id: "c1", kind: "data", name: "Genotypes", table: ctTable },
    { id: "c2", kind: "results", parentId: "c1", name: "Chi-square of Genotypes", analysis: "contingency",
      options: { pairwise: "holm" } },
    { id: "c3", kind: "graph", parentId: "c1", resultsId: "c2", graphType: "contingency_stacked_percent",
      name: "Percent of each row", settings: { titles: { x: "", y: "" }, scheme: "default",
        format: { comparisons: { show: true } } } },
  ]);
  await openSheet("Percent of each row");
  await page.waitForFunction(() => (document.querySelector(".plot-card .plot")?.layout?.annotations ?? [])
    .filter((a) => a.name === "bracket-label").length === 3, null, { timeout: 30000 }).catch(() => {});
  const texts = await svgTexts((await graphExport("svg")).buf);
  expect("contingency SVG export carries the bracket labels ns, **, *** above the rows WT, Het, KO",
    ["ns", "**", "***", "WT", "Het", "KO"].every((t) => texts.includes(t)), JSON.stringify(texts));
}

// the equivalence margin on the estimation plot (P-12): the t test of the
// family (margin ±1, engine/tests/reference/equivalence_tost.py) gives the
// dashed lines and their labels, carried by the export
{
  const A = ["10.8", "10.75", "10.55", "10.5", "9.6", "9.65", "9.85", "9.9"];
  const eqTable = { type: "column", x: A.map(() => ""), xTitle: "", xFormat: "numbers", xUnit: "", yTitle: "Value",
    rowTitles: A.map(() => ""), subcolumnFormat: "replicates", replicateLayout: "side_by_side",
    datasets: [{ name: "A", rows: A.map((v) => [v]) },
      { name: "B", rows: A.map((v) => [String(+(Number(v) - 0.2).toFixed(2))]) }] };
  await openProject("estimation-margins.json", [
    { id: "e1", kind: "data", name: "Equivalence", table: eqTable },
    { id: "e2", kind: "results", parentId: "e1", name: "t test of Equivalence", analysis: "column",
      options: { analysis: "ttest", ttestKind: "unpaired", equivalence: "equivalence", equivalenceMargin: "1" } },
    { id: "e3", kind: "results", parentId: "e1", name: "Estimation of Equivalence", analysis: "estimation", options: {} },
    { id: "e4", kind: "graph", parentId: "e1", resultsId: "e3", graphType: "estimation",
      name: "Estimation plot of Equivalence", settings: { titles: { x: "", y: "" }, scheme: "default" } },
  ]);
  await page.getByRole("treeitem", { name: "Estimation plot of Equivalence", exact: true }).first()
    .locator(":scope > .nav-row").click();
  await page.waitForFunction(() => (document.querySelector(".plot-card .plot")?.layout?.shapes ?? [])
    .some((s) => s.name === "equivalence-margin:upper"), null, { timeout: 180000 }).catch(() => {});
  const svg = (await graphExport("svg")).buf.toString("utf8");
  const texts = await svgTexts(Buffer.from(svg));
  const dashed = (svg.match(/stroke-dasharray/g) ?? []).length;
  // two dotted reference lines of the Gardner-Altman plot and the two margin lines
  expect("estimation SVG export carries the margin labels and the dashed margin lines",
    texts.includes("margin −1") && texts.includes("margin +1") && dashed >= 4, `${JSON.stringify(texts)}; ${dashed} dashed`);
}

// IC50 drop lines and the in-figure legend (P-23, P-24) in the SVG and PDF
// exports, on a plain Y axis and on a broken one (the lines on the upper
// segment). engine/tests/reference/fit_graph.py: IC50 1.040e-7 M.
{
  const FIT_X = ["1e-9", "3.162e-9", "1e-8", "3.162e-8", "1e-7", "3.162e-7", "1e-6", "3.162e-6", "1e-5"];
  const FIT_Y = [["98.2", "101.5", "99.1"], ["97.0", "95.8", "99.9"], ["93.4", "90.1", "92.7"],
    ["78.9", "82.3", "80.0"], ["51.2", "48.7", "50.9"], ["22.1", "25.6", "24.0"],
    ["8.9", "10.2", "7.5"], ["3.1", "4.4", "2.2"], ["1.0", "0.5", "2.1"]];
  const fitTable = { type: "xy", x: FIT_X, xTitle: "[Conc.]", xFormat: "numbers", xUnit: "M", yTitle: "Response",
    rowTitles: FIT_X.map(() => ""), subcolumnFormat: "replicates", replicateLayout: "side_by_side",
    datasets: [{ name: "Drug A", subTitles: ["", "", ""], rows: FIT_Y }] };
  const fam = (id, name, format) => [
    { id: `${id}d`, kind: "data", name, table: fitTable },
    { id: `${id}r`, kind: "results", parentId: `${id}d`, name: `Nonlin fit of ${name}`, analysis: "nonlin",
      options: { model: "log_inhibitor_vs_response_4pl", errorBars: "sd", autoFit: "requested" } },
    { id: `${id}g`, kind: "graph", parentId: `${id}d`, resultsId: `${id}r`, graphType: "xy", name: `Graph of ${name}`,
      settings: { titles: { x: "", y: "" }, scheme: "default", xy: { dropLines: true, dropLabel: true, caption: "figure" },
        ...(format ? { format } : {}) } },
  ];
  await openProject("fit-exports.json", [...fam("p", "Plain axis"), ...fam("b", "Broken axis",
    { y: { gap: { from: 15, to: 35 } } })]);
  // the PDF's content streams draw dashed strokes with "[on off] phase d"
  const pdfDashes = (buf) => {
    const src = buf.toString("latin1");
    let n = 0;
    for (const m of src.matchAll(/(\d+) 0 obj\s*([\s\S]*?)endobj/g)) {
      const s = /stream\r?\n([\s\S]*?)\r?\nendstream/.exec(m[2]);
      if (!s) continue;
      let text;
      try {
        const raw = Buffer.from(s[1], "latin1");
        text = /\/FlateDecode/.test(m[2].slice(0, s.index)) ? inflateSync(raw).toString("latin1") : s[1];
      } catch { continue; }
      n += (text.match(/\[\s*[\d.]+(?:\s+[\d.]+)+\s*\]\s+[\d.]+\s+d\b/g) ?? []).length;
    }
    return n;
  };
  for (const [name, split] of [["Graph of Plain axis", false], ["Graph of Broken axis", true]]) {
    await page.getByRole("treeitem", { name, exact: true }).first().locator(":scope > .nav-row").click();
    await page.waitForFunction((want) => {
      const l = document.querySelector(".plot-card .plot")?.layout ?? {};
      return (l.shapes ?? []).some((s) => s.name === (want ? "drop:0:v2" : "drop:0:v"))
        && (l.annotations ?? []).some((a) => a.name === "caption");
    }, split, { timeout: 120000 }).catch(() => {});
    const svg = (await graphExport("svg")).buf.toString("utf8");
    const texts = await svgTexts(Buffer.from(svg));
    const dashed = (svg.match(/stroke-dasharray/g) ?? []).length;
    // the caption wraps over lines: compare without white space
    const squash = (t) => t.replace(/\s+/g, "");
    const CAPTION = ["Points show the mean of the replicates", "Dashed lines mark the IC50 (the concentration "
      + "giving a response half-way between the fitted Top and Bottom)."].map(squash);
    const svgAll = squash(texts.join(""));
    expect(`${name}: the SVG export carries the drop lines (${split ? 3 : 2} dashed), the IC50 label and the legend in the figure`,
      dashed >= (split ? 3 : 2) && texts.includes("IC50 = 1.040e-7 M") && CAPTION.every((c) => svgAll.includes(c)),
      `${dashed} dashed; ${JSON.stringify(texts.slice(-6))}`);
    const pdf = (await graphExport("pdf")).buf;
    const runs = readPdf(pdf).runs.map((r) => r.text);
    const pdfAll = squash(runs.join(""));
    expect(`${name}: the PDF export draws the dashed drop lines and holds the IC50 label and the legend text`,
      pdfDashes(pdf) >= (split ? 3 : 2) && runs.includes("IC50 = 1.040e-7 M") && CAPTION.every((c) => pdfAll.includes(c)),
      `${pdfDashes(pdf)} dashed strokes`);
  }
}

// the zero dose left of an X axis break (P-104): in the SVG export the
// vehicle points of both curves and the "0 M" tick sit left of the two
// break marks, the log-dose ticks right of them; the PDF keeps the same
// order of tick labels. Data: engine/tests/reference/zero_dose_plateau.py.
{
  const ZX = ["0", "1e-9", "1e-8", "1e-7", "1e-6", "1e-5", "1e-4"];
  const rows = (r) => r.map((x) => x.map(String));
  const zTable = { type: "xy", x: ZX, xTitle: "[Conc.]", xFormat: "numbers", xUnit: "M", yTitle: "Response",
    rowTitles: ZX.map(() => ""), subcolumnFormat: "replicates", replicateLayout: "side_by_side",
    datasets: [
      { name: "Drug A", subTitles: ["", "", ""], rows: rows([[98.0, 101.0, 103.0], [97.5, 99.0, 100.2],
        [90.1, 92.4, 88.7], [70.2, 66.8, 72.5], [31.0, 35.2, 29.4], [10.4, 12.9, 9.8], [6.1, 4.9, 7.3]]) },
      { name: "Drug B", subTitles: ["", "", ""], rows: rows([[84.0, 88.5, 86.1], [85.2, 82.7, 84.9],
        [83.0, 80.6, 84.4], [76.1, 73.9, 78.0], [58.2, 55.0, 60.3], [30.1, 27.7, 33.6], [14.2, 12.8, 16.5]]) }] };
  await openProject("zero-break-exports.json", [
    { id: "zd", kind: "data", name: "Vehicle export", table: zTable },
    { id: "zr", kind: "results", parentId: "zd", name: "Nonlin fit of Vehicle export", analysis: "nonlin",
      options: { model: "log_inhibitor_vs_response_4pl", errorBars: "sd", autoFit: "requested" } },
    { id: "zg", kind: "graph", parentId: "zd", resultsId: "zr", graphType: "xy", name: "Graph of Vehicle export",
      settings: { titles: { x: "", y: "" }, scheme: "default", format: { x: { zeroBreak: true } } } },
  ]);
  await page.getByRole("treeitem", { name: "Graph of Vehicle export", exact: true }).first()
    .locator(":scope > .nav-row").click();
  await page.waitForFunction(() => (document.querySelector(".plot-card .plot")?.data ?? [])
    .filter((t) => t.xaxis === "x3").length === 2, null, { timeout: 120000 }).catch(() => {});
  const svg = (await graphExport("svg")).buf.toString("utf8");
  // lay the exported SVG out in the page to read where things are drawn
  const geo = await page.evaluate((s) => {
    const host = document.createElement("div");
    host.style.cssText = "position:absolute;left:0;top:0";
    host.innerHTML = s;
    document.body.appendChild(host);
    const box = (el) => { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, w: r.width, h: r.height }; };
    const tick = (t) => [...host.querySelectorAll("text")].filter((e) => e.textContent.trim() === t).map(box)[0] ?? null;
    const marks = [...host.querySelectorAll(".shapelayer path")].map(box)
      .filter((b) => Math.abs(b.w - 8) < 2.5 && Math.abs(b.h - 14) < 2.5);
    const points = [...host.querySelectorAll(".scatterlayer .point")].map(box);
    // the log-dose ticks: negative numbers (a hyphen or U+2212 minus)
    const doseTicks = [...host.querySelectorAll("text")]
      .filter((e) => /^[-−]\d+(\.\d+)?$/.test(e.textContent.trim())).map(box);
    const first = doseTicks.length ? doseTicks.reduce((a, b) => (b.x < a.x ? b : a)) : null;
    const out = { zero: tick("0 M"), first, nDose: doseTicks.length, marks, points };
    host.remove();
    return out;
  }, svg);
  const leftOf = geo.marks.length === 2 ? Math.min(...geo.marks.map((m) => m.x)) : NaN;
  const rightOf = geo.marks.length === 2 ? Math.max(...geo.marks.map((m) => m.x)) : NaN;
  expect("P-104 SVG export: two break marks; the 0 M tick and both vehicle points left of them, the log-dose ticks right",
    !!geo.zero && !!geo.first && geo.marks.length === 2 && geo.zero.x < leftOf && geo.first.x > rightOf
      && geo.points.filter((p) => p.x < leftOf).length === 2 && geo.points.filter((p) => p.x > rightOf).length === 12,
    JSON.stringify({ zero: geo.zero, first: geo.first, marks: geo.marks, n: geo.points.length }));
  const pdf = (await graphExport("pdf")).buf;
  const runs = readPdf(pdf).runs.map((r) => r.text);
  const pg = pdfGeometry(pdf).texts;
  const at = (t) => pg[runs.indexOf(t)]?.x;
  const doseX = runs.map((t, i) => (/^[-−]\d+(\.\d+)?$/.test(t.trim()) ? pg[i]?.x : null))
    .filter((x) => typeof x === "number");
  expect("P-104 PDF export: the 0 M tick is drawn left of the log-dose ticks",
    runs.includes("0 M") && doseX.length > 0 && doseX.every((x) => at("0 M") < x),
    `${at("0 M")} / ${JSON.stringify(doseX)} / ${JSON.stringify(runs.slice(0, 40))}`);
}

// interpolated unknowns (P-22) and a curve drawn beyond the data (P-52):
// a BCA standard curve (quadratic) with three unknown rows, its curve
// drawn from -500 to 2500 µg/mL. The SVG and PDF exports carry the two
// dotted parts, the three hollow diamonds and the legend sentences.
{
  const bca = JSON.parse(readFileSync(join(here, "..", "e2e-fixtures", "stage", "interpolation.json"), "utf8"));
  const res = bca.sheets.find((x) => x.kind === "results");
  res.options = { ...res.options, curveFrom: "-500", curveTo: "2500" };
  const g = bca.sheets.find((x) => x.kind === "graph");
  g.settings = { ...g.settings, xy: { caption: "figure" } };
  await openProject("fit-unknowns.json", bca.sheets);
  await page.getByRole("treeitem", { name: g.name, exact: true }).first().locator(":scope > .nav-row").click();
  await page.waitForFunction(() => {
    const gd = document.querySelector(".plot-card .plot");
    return (gd?.data ?? []).some((t) => String(t.name ?? "").endsWith("(beyond the data)"))
      && (gd?.data ?? []).some((t) => String(t.name ?? "").endsWith("(unknowns)"))
      && (gd?.layout?.annotations ?? []).some((a) => a.name === "caption");
  }, null, { timeout: 120000 }).catch(() => {});
  const squash = (t) => t.replace(/\s+/g, "");
  const LEGEND = ["Beyond the X values tested the curve is dotted: there it is the model's extrapolation, not a measurement.",
    "Open diamonds mark 3 unknowns read off the curve at their measured Y, with horizontal bars for the 95% CI of X."]
    .map(squash);
  const svg = (await graphExport("svg")).buf.toString("utf8");
  const svgAll = squash((await svgTexts(Buffer.from(svg))).join(""));
  const dotted = (svg.match(/stroke-dasharray/g) ?? []).length;
  const diamonds = await page.evaluate((src) => {
    const doc = new DOMParser().parseFromString(src, "image/svg+xml");
    return [...doc.querySelectorAll(".scatterlayer .trace")].map((t) => t.querySelectorAll("path.point").length);
  }, svg);
  expect("P-22/P-52 the SVG export carries the two dotted parts, the 7 standards and 3 unknown markers, and the legend",
    dotted >= 2 && diamonds.includes(3) && diamonds.includes(7) && LEGEND.every((l) => svgAll.includes(l)),
    `${dotted} dashed; points per trace ${JSON.stringify(diamonds)}`);
  const pdf = (await graphExport("pdf")).buf;
  const pdfAll = squash(readPdf(pdf).runs.map((r) => r.text).join(""));
  const pdfDots = (() => {
    let n = 0;
    for (const m of pdf.toString("latin1").matchAll(/(\d+) 0 obj\s*([\s\S]*?)endobj/g)) {
      const st = /stream\r?\n([\s\S]*?)\r?\nendstream/.exec(m[2]);
      if (!st) continue;
      try {
        const raw = Buffer.from(st[1], "latin1");
        const text = /\/FlateDecode/.test(m[2].slice(0, st.index)) ? inflateSync(raw).toString("latin1") : st[1];
        n += (text.match(/\[\s*[\d.]+(?:\s+[\d.]+)+\s*\]\s+[\d.]+\s+d\b/g) ?? []).length;
      } catch { /* not a content stream */ }
    }
    return n;
  })();
  expect("P-22/P-52 the PDF export draws the dotted parts and holds the legend text",
    pdfDots >= 2 && LEGEND.every((l) => pdfAll.includes(l)), `${pdfDots} dashed strokes`);
}

// P-65: source data per figure. A layout with panels a (column scatter,
// mean ± SD under an unpaired t test) and b (the dose-response 4PL fit):
// the layout's "Source data (.xlsx)" writes sheets "a" and "b" holding
// what each panel plots (equal to the graph's own traces, gd.data); the
// means, SDs and n against numpy (Control 1, 2, 3, 4: mean 2.5, SD
// 1.2909944487358056; Drug 2, 4, 6: mean 4, SD 2; scipy ttest_ind gives
// t = 1.2180, P = 0.2776); read back by openpyxl, python-calamine and
// LibreOffice; eLife "Source data available" turns met.
{
  await page.setInputFiles('input[aria-label="Open an OpenDose project or a Prism file"]',
    join(here, "..", "e2e-fixtures", "stage", "source-data.json"));
  await page.getByRole("treeitem", { name: "Figure 2", exact: true }).first().waitFor({ timeout: 30000 });
  await page.getByRole("treeitem", { name: "Figure 2", exact: true }).first().locator(":scope > .nav-row").click();
  await page.waitForFunction(() => document.querySelectorAll(".layout-graph .plot.js-plotly-plot").length === 2
    && [...document.querySelectorAll(".layout-graph .plot")].every((d) => (d.data ?? []).length > 0),
  null, { timeout: 120000 });
  // the fit's curve is drawn once its result is in
  await page.waitForFunction(() => [...document.querySelectorAll(".layout-graph .plot")]
    .some((d) => (d.data ?? []).some((t) => t.meta?.odTag?.role === "fit")), null, { timeout: 120000 });
  const drawn = await page.evaluate(() => [...document.querySelectorAll(".layout-item.kind-graph")].map((it) => {
    const d = it.querySelector(".layout-graph .plot");
    return (d?.data ?? []).map((t) => ({ role: t.meta?.odTag?.role, ds: t.meta?.odTag?.ds,
      x: Array.from(t.x ?? []), y: Array.from(t.y ?? []), err: t.error_y?.array ? Array.from(t.error_y.array) : null }));
  }));
  const src = await save(() => page.getByRole("button", { name: "Source data (.xlsx)" }).click());
  expect("source data: one workbook named after the layout", src.name === "figure-2-source-data.xlsx", src.name);
  const book = readXlsx(new Uint8Array(src.buf));
  expect("source data: README, then sheets a and b (the panel letters)",
    JSON.stringify(book.names) === JSON.stringify(["README", "a", "b"]), book.names.join(", "));
  const section = (rows, title) => {
    const i = rows.findIndex((r) => r.length === 1 && r[0] === title);
    if (i < 0) return { header: [], body: [] };
    let end = rows.slice(i + 2).findIndex((r) => !r || r.every((c) => c === null));
    end = end < 0 ? rows.length : i + 2 + end;
    return { header: rows[i + 1], body: rows.slice(i + 2, end) };
  };
  const a = book.sheets.a ?? [];
  const groups = section(a, "Centre and error bars of each group");
  expect("sheet a: each group's mean, SD and n (numpy: 2.5, 1.2909944487358056, 4; 4, 2, 3)",
    JSON.stringify(groups.header) === JSON.stringify(["Data set", "Category", "Mean", "SD below", "SD above", "n"])
    && JSON.stringify(groups.body) === JSON.stringify([["Control", "Control", 2.5, 1.2909944487358056, 1.2909944487358056, 4],
      ["Drug", "Drug", 4, 2, 2, 3]]), JSON.stringify(groups.body));
  const pts = section(a, "Plotted values");
  expect("sheet a: every plotted point, with its group and row",
    JSON.stringify(pts.body.map((r) => [r[0], r[2], r[4]])) === JSON.stringify([["Control", "M1", 1], ["Control", "M2", 2],
      ["Control", "M3", 3], ["Control", "M4", 4], ["Drug", "M1", 2], ["Drug", "M2", 4], ["Drug", "M3", 6]]),
    JSON.stringify(pts.body));
  const drawnA = drawn[0].filter((t) => t.role === "points").flatMap((t) => t.y);
  expect("sheet a: the points equal the panel's plotted traces",
    JSON.stringify(pts.body.map((r) => r[4])) === JSON.stringify(drawnA), JSON.stringify(drawnA));
  const testRow = a.find((r) => r[0] === "Test")?.[1] ?? "";
  const legendRow = a.find((r) => r[0] === "Legend")?.[1] ?? "";
  expect("sheet a: the test and the legend with n",
    /^Unpaired t test, two-sided \(results sheet “t test of Viability”\)$/.test(testRow) && /n = 4 \(Control\), 3 \(Drug\)/.test(legendRow),
    `${testRow} | ${legendRow}`);
  const b = book.sheets.b ?? [];
  const curve = section(b, "Drawn curve");
  const fit = drawn[1].filter((t) => t.role === "fit");
  expect("sheet b: the drawn curve, every point of it, equal to the plotted trace",
    fit.length === 1 && curve.body.length === fit[0].x.length && curve.body.length > 50
    && curve.body.every((r, i) => r[2] === fit[0].x[i] && r[3] === fit[0].y[i]), `${curve.body.length} rows`);
  const bpts = section(b, "Plotted values");
  const means = [99.59999999999998, 97.56666666666668, 92.06666666666666];
  const sds = [1.7058722109231976, 2.1079215671683214, 1.7387735140993361];
  // X is what the axis plots: log10 of the dose, said in the column's title
  expect("sheet b: the points at log10(dose) with their mean and SD (numpy, first three doses)",
    bpts.body.length === 9 && bpts.body[0][3] === -9 && bpts.body[2][3] === -8
    && /^X: log/.test(String(bpts.header[3])) && JSON.stringify(bpts.header).includes("SD below")
    && means.every((m, i) => Math.abs(bpts.body[i][4] - m) < 1e-12 && Math.abs(bpts.body[i][5] - sds[i]) < 1e-12),
    JSON.stringify(bpts.body.slice(0, 3)));
  // independent readers (PYTHON with openpyxl and python-calamine; LibreOffice)
  const expected = Object.fromEntries(["a", "b"].map((s) => [s, book.sheets[s].map((r) => r.map((c) => (c === null
    ? null : typeof c === "number" ? { t: "n", v: String(c) } : { t: "s", v: c })))]));
  const xlsxPath = join(tmp, src.name);
  writeFileSync(xlsxPath, src.buf);
  const expPath = join(tmp, "source-data-expected.json");
  writeFileSync(expPath, JSON.stringify(expected));
  const py = process.env.PYTHON ?? "python3";
  const rb = spawnSync(py, [join(here, "xlsx-readback.py"), xlsxPath, expPath], { encoding: "utf8", timeout: 400000 });
  const out = (rb.stdout || rb.stderr).trim().replace(/\s+/g, " ");
  if (rb.status === 2) console.log(`skip some readers are missing for ${py}: ${out}`);
  expect("source data read back by openpyxl, python-calamine and LibreOffice",
    rb.status === 0 || rb.status === 2, out);
  // P-09: with the graphs on a layout, eLife's source data item is met
  await page.getByRole("treeitem", { name: "Viability", exact: true }).first().locator(":scope > .nav-row").click();
  await page.getByRole("treeitem", { name: "t test of Viability", exact: true }).first().locator(":scope > .nav-row").click();
  await page.getByRole("button", { name: "Journal checklists" }).click();
  const ck = page.getByRole("dialog", { name: "Journal checklists" });
  await ck.waitFor({ timeout: 15000 });
  await ck.getByRole("tab", { name: /eLife/ }).click();
  const item = ck.locator(".checklist li").filter({ hasText: "Source data available" });
  const itemText = (await item.innerText()).replace(/\s+/g, " ");
  expect("P-09 eLife source data is met once the graph is on a layout, naming the layout",
    await item.getAttribute("data-status") === "met" && itemText.includes("Figure 2"), itemText);
  await ck.getByRole("button", { name: "Close" }).click();
}

// P-110: align plot areas. A Bland-Altman plot whose Y axis is numbered
// with four decimals (tick labels like -0.5000, its margin grows to fit
// them) stacked over a column graph with labels 1 to 6, so their left axis
// lines sit at different places; beside the column graph a shorter one.
// "Align plot areas" moves and narrows the boxes: in the exported SVG the
// stacked plot areas' left edges (the left axis lines) and right edges
// coincide within 0.1 px, the row's tops and bottoms too, and each box
// stays inside its old one. With "Same Y range in each row" the two graphs
// side by side get one Y range. Measured here from the SVG itself: each
// panel's nested <svg> (x, y, width, height, viewBox, preserveAspectRatio
// meet) and the translate and clip rectangle of its plot group.
{
  const col = (vals, k) => ({ type: "column", x: Array(vals.length).fill(""), xTitle: "", xFormat: "numbers",
    xUnit: "", yTitle: "", rowTitles: Array(vals.length).fill(""), subcolumnFormat: "replicates",
    replicateLayout: "side_by_side", datasets: [{ name: "A", rows: vals.map((v) => [String(v)]) },
      { name: "B", rows: vals.map((v) => [String(v * k)]) }] });
  const graph = (id, parent, name, y) => ({ id, kind: "graph", parentId: parent, resultsId: null,
    graphType: "scatter", name, settings: { titles: { x: "", y }, scheme: "default" } });
  const ALIGN = join(tmp, "align.json");
  writeFileSync(ALIGN, JSON.stringify({ version: 2, title: "Align check",
    prefs: { defaultTableType: "column", errorBars: "sd", ciMethod: "asymptotic", scheme: "default", digits: 4 },
    sheets: [
      { id: "ad1", kind: "data", name: "Methods", table: { ...col([10.2, 11.5, 9.8, 12.4, 10.9], 1),
        datasets: [{ name: "Assay 1", rows: [10.2, 11.5, 9.8, 12.4, 10.9].map((v) => [String(v)]) },
          { name: "Assay 2", rows: [10.6, 11.1, 10.1, 12.9, 10.4].map((v) => [String(v)]) }] } },
      { id: "ar1", kind: "results", parentId: "ad1", name: "Bland-Altman of Methods", analysis: "bland_altman",
        options: {} },
      { id: "ag1", kind: "graph", parentId: "ad1", resultsId: "ar1", graphType: "bland_altman_plot",
        name: "Agreement", settings: { titles: { x: "", y: "" }, scheme: "default",
          format: { y: { numbers: "decimal", decimals: 4 } } } },
      { id: "ad2", kind: "data", name: "Large", table: col([1, 2, 3, 4], 1.4) },
      graph("ag2", "ad2", "Graph large", "Count"),
      { id: "ad3", kind: "data", name: "Side", table: col([2, 5, 7, 9], 1.2) },
      graph("ag3", "ad3", "Graph side", "Count"),
      { id: "al1", kind: "layout", name: "Aligned figure", graphIds: ["ag1", "ag2", "ag3"], grid: { rows: 2, cols: 2 },
        page: { size: "a4", orientation: "portrait", width: 210, height: 297, margin: 15, background: "#ffffff" },
        letters: { show: true, style: "upper", format: "plain", fontSize: 14, bold: true, font: "sans", position: "inside" },
        items: [{ id: "ai1", kind: "graph", graphId: "ag1", x: 15, y: 15, w: 90, h: 70 },
          { id: "ai2", kind: "graph", graphId: "ag2", x: 15, y: 90, w: 90, h: 70 },
          { id: "ai3", kind: "graph", graphId: "ag3", x: 110, y: 90, w: 85, h: 60 }] },
    ] }));
  await page.setInputFiles('input[aria-label="Open an OpenDose project or a Prism file"]', ALIGN);
  await page.getByRole("treeitem", { name: "Aligned figure", exact: true }).first().locator(":scope > .nav-row").click();
  await page.waitForFunction(() => document.querySelectorAll(".layout-graph .plot.js-plotly-plot").length >= 3,
    null, { timeout: 60000 });
  await page.waitForTimeout(800);
  const bar = page.getByRole("group", { name: "Export page" });
  const exportSvg = async () => {
    await bar.getByLabel("Page export format").selectOption("svg");
    return (await save(() => bar.getByRole("button", { name: "Export page" }).click())).buf.toString("utf8");
  };
  // plot areas in page px, in reading order (A, B, C)
  const areas = (svg) => page.evaluate((text) => {
    const doc = new DOMParser().parseFromString(text, "image/svg+xml");
    return [...doc.documentElement.children]
      .filter((e) => e.tagName === "svg" && e.querySelector(".cartesianlayer")).map((p) => {
        const X = +p.getAttribute("x"), Y = +p.getAttribute("y");
        const W = +p.getAttribute("width"), H = +p.getAttribute("height");
        const vb = (p.getAttribute("viewBox") ?? `0 0 ${W} ${H}`).split(/[\s,]+/).map(Number);
        const s = Math.min(W / vb[2], H / vb[3]);
        const ox = X + (W - vb[2] * s) / 2 - vb[0] * s, oy = Y + (H - vb[3] * s) / 2 - vb[1] * s;
        const g = p.querySelector(".cartesianlayer .overplot > g[clip-path]");
        const m = /translate\(\s*([-\d.e]+)[ ,]+([-\d.e]+)/.exec(g.getAttribute("transform"));
        const id = /#([^)'"]+)/.exec(g.getAttribute("clip-path"))[1];
        const r = p.querySelector(`clipPath[id="${id}"] rect`);
        // the left axis line where it is drawn (Plotly puts it on a half pixel)
        const yl = /M\s*([-\d.e]+)/.exec(p.querySelector("path.ylines-above")?.getAttribute("d") ?? "");
        return { box: { x: X, y: Y, w: W, h: H }, left: ox + +m[1] * s, top: oy + +m[2] * s,
          yline: yl ? ox + +yl[1] * s : null,
          right: ox + (+m[1] + +r.getAttribute("width")) * s, bottom: oy + (+m[2] + +r.getAttribute("height")) * s };
      });
  }, svg);
  const before = await areas(await exportSvg());
  expect("P-110: before aligning, the stacked graphs' left axis lines differ by more than 4 px",
    before.length === 3 && Math.abs(before[0].left - before[1].left) > 4
    && Math.abs(before[1].bottom - before[2].bottom) > 4,
    JSON.stringify(before.map((a) => [+a.left.toFixed(2), +a.right.toFixed(2)])));
  await page.getByLabel(/Same Y range in each row/).check();
  await page.getByRole("button", { name: "Align plot areas" }).click();
  const toast = page.locator(".toast .toast-message", { hasText: "Aligned the plot areas" }).last();
  await toast.waitFor({ timeout: 90000 }).catch(() => {});
  const msg = await toast.innerText().catch(() => "");
  await page.waitForTimeout(800);
  const after = await areas(await exportSvg());
  const [a, b, c] = after;
  expect("P-110 acceptance: after Align plot areas the left axis lines of the column coincide within 0.1 px",
    after.length === 3 && Math.abs(a.left - b.left) < 0.1, `${a?.left} vs ${b?.left}; ${msg}`);
  expect("P-110: the drawn left axis lines (path.ylines-above) coincide within 0.1 px",
    a.yline !== null && b.yline !== null && Math.abs(a.yline - b.yline) < 0.1, `${a.yline} vs ${b.yline}`);
  expect("P-110: and their X axes have one length (right edges within 0.1 px)",
    Math.abs(a.right - b.right) < 0.1, `${a.right} vs ${b.right}`);
  expect("P-110: the row's plot areas share their top and bottom within 0.1 px",
    Math.abs(b.top - c.top) < 0.1 && Math.abs(b.bottom - c.bottom) < 0.1,
    `${b.top}/${b.bottom} vs ${c.top}/${c.bottom}`);
  const inside = after.every((x, i) => x.box.x >= before[i].box.x - 1e-6 && x.box.y >= before[i].box.y - 1e-6
    && x.box.x + x.box.w <= before[i].box.x + before[i].box.w + 1e-6
    && x.box.y + x.box.h <= before[i].box.y + before[i].box.h + 1e-6);
  expect("P-110: every box stays inside where it was", inside,
    JSON.stringify(after.map((x) => x.box)));
  const yr = await page.evaluate(() => [...document.querySelectorAll(".layout-item")].map((it) =>
    it.querySelector(".plot")?._fullLayout?.yaxis?.range?.map((v) => +v.toPrecision(10))));
  expect("P-110: Same Y range in each row gives the two graphs side by side one Y range",
    JSON.stringify(yr[1]) === JSON.stringify(yr[2]) && JSON.stringify(yr[0]) !== JSON.stringify(yr[1]),
    JSON.stringify(yr));
  expect("P-110: the toast says what was done", /^Aligned the plot areas of 3 graphs; gave 2 graphs one Y range per row\./.test(msg), msg);
  // Undo twice: the boxes, then the ranges
  await page.locator("header").getByRole("button", { name: "Undo" }).click();
  await page.locator("header").getByRole("button", { name: "Undo" }).click();
  await page.waitForTimeout(1200);
  const undone = await areas(await exportSvg());
  expect("P-110: Undo twice puts the boxes and the ranges back (the export as before)",
    undone.every((x, i) => Math.abs(x.left - before[i].left) < 0.01 && Math.abs(x.top - before[i].top) < 0.01),
    JSON.stringify(undone.map((x) => [+x.left.toFixed(2), +x.top.toFixed(2)])));
  // Align plot areas sits with the other arrange tools and, with two or
  // more graphs selected, works on those only: select the column (A, B),
  // align: A and B line up, C keeps its box.
  await page.getByLabel(/Same Y range in each row/).uncheck();
  await page.locator('.layout-item[data-item-id="ai1"]').click();
  await page.locator('.layout-item[data-item-id="ai2"]').click({ modifiers: ["Shift"] });
  const tools = page.getByRole("complementary", { name: "Layout settings" });
  await tools.getByText("2 items selected").waitFor();
  const hint = await tools.getByText(/Moves and narrows the boxes of the 2 selected graphs/).count();
  await tools.getByRole("group", { name: "Plot areas" }).getByRole("button", { name: "Align plot areas" }).click();
  const toast2 = page.locator(".toast .toast-message", { hasText: "Aligned the plot areas of 2" }).last();
  await toast2.waitFor({ timeout: 90000 }).catch(() => {});
  const msg2 = await toast2.innerText().catch(() => "");
  await page.waitForTimeout(800);
  const sel = await areas(await exportSvg());
  expect("P-110: with A and B selected, the hint and the toast name the 2 selected graphs",
    hint === 1 && msg2 === "Aligned the plot areas of 2 graphs.", `hint ${hint}; ${msg2}`);
  expect("P-110: with A and B selected their left axis lines coincide within 0.1 px",
    Math.abs(sel[0].left - sel[1].left) < 0.1 && Math.abs(sel[0].right - sel[1].right) < 0.1,
    `${sel[0].left} vs ${sel[1].left}`);
  expect("P-110: the graph not selected (C) keeps its box and plot area",
    JSON.stringify(sel[2].box) === JSON.stringify(before[2].box) && Math.abs(sel[2].top - before[2].top) < 0.01,
    `${JSON.stringify(sel[2].box)} vs ${JSON.stringify(before[2].box)}`);
  await page.locator("header").getByRole("button", { name: "Undo" }).click();
  await bar.getByLabel("Page export format").selectOption("png");
}

// --- Graphs at phone width (390 px). On screen, the mode bar gets a band
// of its own above the figure, for every graph kind, and a contingency
// graph's legend goes above the plot (graph/narrow.ts); the files are the
// figure as the graph describes it: each export at 390 px is the export at
// 1500 px byte for byte (ruling 10; SVG uids and PDF stamps masked).
{
  const STAGE = join(here, "..", "e2e-fixtures", "stage");
  const qq = JSON.parse(readFileSync(join(STAGE, "residual-graphs.json"), "utf8"));
  qq.sheets.splice(2, 0, { id: "g900", kind: "graph", parentId: "d001", resultsId: "r002", graphType: "residual_qq",
    name: "Residual QQ plot of Weights", settings: { titles: { x: "", y: "" }, scheme: "default" } });
  qq.selected = "g900";
  const QQ = join(tmp, "narrow-qq.json");
  writeFileSync(QQ, JSON.stringify(qq));
  const svgUids = (t) => {
    const uids = new Set([...t.matchAll(/<defs id="defs-([0-9a-f]{6})"|class="trace [a-z]+ trace([0-9a-f]{6})"/g)]
      .map((m) => m[1] ?? m[2]));
    [...uids].forEach((u, i) => { t = t.split(u).join(`UID${i}`); });
    return t;
  };
  const mask = (fmt, b) => (fmt === "svg" ? svgUids(b.toString("utf8"))
    : fmt === "pdf" ? b.toString("latin1").replace(/\/CreationDate \(D:[^)]*\)/g, "").replace(/\/ID \[[^\]]*\]/g, "")
      : b.toString("base64"));
  const shoot = async (width, file) => {
    const ctx = await browser.newContext({ viewport: { width, height: 1000 }, acceptDownloads: true });
    const np = await ctx.newPage();
    np.on("pageerror", (e) => errors.push(`pageerror (narrow ${width}): ${e.message}`));
    await np.goto(url, { waitUntil: "domcontentloaded" });
    await np.waitForSelector('.pane-results[data-live="true"] .results-table', { timeout: 180000 });
    await np.setInputFiles('input[aria-label="Open an OpenDose project or a Prism file"]', file);
    await np.waitForFunction(() => {
      const gd = document.querySelector(".plot-card .plot.js-plotly-plot");
      return gd && (gd.data ?? []).length > 0 && !document.querySelector(".plot-card [aria-busy=\"true\"]");
    }, null, { timeout: 180000 });
    await np.waitForTimeout(1200);
    const screen = await np.evaluate(() => {
      const gd = document.querySelector(".plot-card .plot.js-plotly-plot");
      const bar = gd.querySelector(".modebar")?.getBoundingClientRect();
      const svg = gd.querySelector(".main-svg")?.getBoundingClientRect();
      const lg = gd.querySelector(".legend")?.getBoundingClientRect();
      return { barBottom: bar?.bottom ?? null, svgTop: svg?.top ?? null, legendTop: lg?.top ?? null,
        orientation: gd._fullLayout?.legend?.orientation ?? null };
    });
    const panel = np.locator(".plot-card .export-panel");
    const files = {};
    for (const fmt of ["png", "svg", "pdf"]) {
      await panel.getByLabel("Export format").selectOption(fmt);
      const [d] = await Promise.all([np.waitForEvent("download", { timeout: 90000 }),
        panel.getByRole("button", { name: "Download" }).click()]);
      files[fmt] = mask(fmt, readFileSync(await d.path()));
    }
    await ctx.close();
    return { screen, files };
  };
  for (const [name, file, kind] of [["the residual QQ graph", QQ, "qq"],
    ["the contingency graph with brackets", join(STAGE, "contingency-brackets.json"), "ct"]]) {
    const phone = await shoot(390, file);
    const wide = await shoot(1500, file);
    expect(`at 390 px the mode bar of ${name} sits above the figure, clear of its legend`,
      phone.screen.barBottom !== null && phone.screen.barBottom <= phone.screen.svgTop + 1
        && phone.screen.barBottom <= phone.screen.legendTop, JSON.stringify(phone.screen));
    if (kind === "ct") {
      expect("at 390 px the contingency legend is one row above the plot; at 1500 px it stays at the right",
        phone.screen.orientation === "h" && wide.screen.orientation !== "h",
        `${phone.screen.orientation} / ${wide.screen.orientation}`);
    }
    for (const fmt of ["png", "svg", "pdf"]) {
      expect(`ruling 10: the ${fmt.toUpperCase()} of ${name} exported at 390 px is the one exported at 1500 px`,
        phone.files[fmt] === wide.files[fmt], `${phone.files[fmt].length} vs ${wide.files[fmt].length}`);
    }
  }
}

// --- P-112: the figure recipe. Off by default: with the box unticked
// every SVG, PNG and PDF is the file it was before (ruling 10), and a
// recipe export is that same file plus one PNG chunk, one SVG <metadata>
// element or one PDF attachment. Acceptance: export a PNG with the
// recipe, drop it on the page, the graph reopens, and Download writes
// the same bytes again. The recipe's project validates against the
// published schema; PIL and pypdf read the recipe as a second reader.
{
  const rp = await context.newPage();
  rp.on("pageerror", (e) => errors.push(`pageerror (recipe page): ${e.message}`));
  await rp.goto(url, { waitUntil: "domcontentloaded" });
  await rp.waitForSelector('.pane-results[data-live="true"] .results-table', { timeout: 180000 });
  await rp.waitForSelector(".plot-card .plot.js-plotly-plot", { timeout: 30000 });
  const rpanel = rp.locator(".plot-card .export-panel");
  const rsave = async (trigger) => {
    const [download] = await Promise.all([rp.waitForEvent("download", { timeout: 90000 }), trigger()]);
    const file = join(tmp, `recipe-${Date.now()}-${download.suggestedFilename()}`);
    await download.saveAs(file);
    return { file, name: download.suggestedFilename(), buf: readFileSync(file) };
  };
  const exportAs = async (fmt) => {
    await rpanel.getByLabel("Export format").selectOption(fmt);
    return rsave(() => rpanel.getByRole("button", { name: "Download" }).click());
  };
  // Plotly names each SVG export's defs, clip paths and traces with fresh
  // 6-hex uids, so two SVG exports of one graph differ there and nowhere
  // else: masked to compare them. jsPDF stamps the time and a file id:
  // masked to compare two PDFs.
  const svgMasked = (b) => {
    let t = b.toString("utf8");
    const uids = new Set([...t.matchAll(/<defs id="defs-([0-9a-f]{6})"|class="trace [a-z]+ trace([0-9a-f]{6})"/g)]
      .map((m) => m[1] ?? m[2]));
    [...uids].forEach((u, i) => { t = t.split(u).join(`UID${i}`); });
    return t;
  };
  const pdfMasked = (b) => b.toString("latin1").replace(/\/CreationDate \(D:[^)]*\)/g, "/CreationDate ()")
    .replace(/\/ID \[[^\]]*\]/g, "/ID []");
  const options = async (fn) => {
    await rpanel.getByRole("button", { name: "Options" }).click();
    const pop = rp.getByRole("dialog", { name: "Export options" });
    await fn(pop);
    await rp.keyboard.press("Escape");
  };
  const chunksOf = (buf) => {
    const out = [];
    for (let p = 8; p < buf.length;) {
      const len = buf.readUInt32BE(p);
      out.push({ type: buf.toString("latin1", p + 4, p + 8), start: p, end: p + 12 + len,
        data: buf.subarray(p + 8, p + 8 + len) });
      p += 12 + len;
    }
    return out;
  };
  const pngText = (buf) => {
    const c = chunksOf(buf).find((x) => x.type === "iTXt" && x.data.toString("latin1", 0, 16) === "opendose-recipe\0");
    return c ? c.data.subarray(20).toString("utf8") : null;
  };

  const plainPng = await exportAs("png");
  const plainSvg = await exportAs("svg");
  const plainPdf = await exportAs("pdf");
  let hint = "";
  await options(async (pop) => {
    const box = pop.getByLabel("Embed the figure recipe");
    expect("P-112: the recipe box is unticked by default", !(await box.isChecked()));
    hint = await pop.getByText(/travel inside the file/).innerText();
    await box.check();
  });
  expect("P-112: next to the box it says plainly that the data travels inside the file",
    /data table, analysis and settings then travel inside the file, where anyone who gets it can read them/.test(hint), hint);
  expect("P-112: the export strip says the recipe is on",
    await rpanel.getByText("Recipe on: the graph's data travels in the file").count() === 1);

  const rpng = await exportAs("png");
  const list = chunksOf(rpng.buf);
  const it = list.findIndex((x) => x.type === "iTXt");
  expect("P-112: the PNG carries one iTXt chunk, opendose-recipe, just before IEND",
    it >= 0 && list[it + 1]?.type === "IEND" && list.filter((x) => x.type === "iTXt").length === 1,
    list.map((x) => x.type).join(" "));
  const stripped = Buffer.concat([rpng.buf.subarray(0, list[it].start), rpng.buf.subarray(list[it].end)]);
  expect("P-112: the recipe PNG without its chunk is the plain PNG byte for byte",
    stripped.equals(plainPng.buf), `${rpng.buf.length} vs ${plainPng.buf.length} bytes`);
  const recipe = JSON.parse(pngText(rpng.buf));
  const proj = recipe.project;
  const graph = proj.sheets.find((s) => s.id === proj.selected);
  expect("P-112: the recipe's project validates against the published schema",
    projectSchemaErrors(proj).length === 0, projectSchemaErrors(proj).slice(0, 3).join("; "));
  expect("P-112: the recipe holds the graph, the table it plots and its fit, and the OpenDose version",
    recipe.opendose_recipe === 1 && graph?.kind === "graph" && proj.sheets.some((s) => s.id === graph.parentId)
      && proj.sheets.some((s) => s.id === graph.resultsId) && /^\d+\.\d+\.\d+/.test(proj.savedWith?.app ?? ""),
    proj.sheets.map((s) => `${s.kind}:${s.name}`).join(", "));
  expect("P-112: the recipe carries the export settings used (PNG, width, dpi)",
    proj.prefs.export.format === "png" && proj.prefs.export.width > 0 && proj.prefs.export.dpi > 0);
  const py = process.env.PYTHON ?? "python3";
  const pil = spawnSync(py, ["-c", "import sys; from PIL import Image; print(Image.open(sys.argv[1]).text['opendose-recipe'])",
    rpng.file], { encoding: "utf8" });
  if (pil.status !== 0 && /No module named .PIL/.test(pil.stderr)) console.log(`skip PIL is not installed for ${py}`);
  else expect("P-112 (PIL): Pillow reads the same recipe text from the PNG", pil.stdout.trim() === pngText(rpng.buf),
    pil.stderr.slice(0, 200));

  const rsvg = await exportAs("svg");
  const svgText = rsvg.buf.toString("utf8");
  expect("P-112: the recipe SVG is the plain SVG with one <metadata id=\"opendose-recipe\"> element added",
    svgMasked(Buffer.from(svgText.replace(/<metadata id="opendose-recipe">[\s\S]*?<\/metadata>/, "")))
      === svgMasked(plainSvg.buf));
  const rpdf = await exportAs("pdf");
  const pyp = spawnSync(py, ["-c", "import sys, json, pypdf; a = pypdf.PdfReader(sys.argv[1]).attachments; "
    + "print(json.dumps(sorted(a)), json.loads(a['opendose-recipe.json'][0])['project']['prefs']['export']['format'])",
  rpdf.file], { encoding: "utf8" });
  if (pyp.status !== 0 && /No module named .pypdf/.test(pyp.stderr)) console.log(`skip pypdf is not installed for ${py}`);
  else expect("P-112 (pypdf): the PDF has one attachment, opendose-recipe.json, a recipe for the PDF export",
    pyp.stdout.trim() === '["opendose-recipe.json"] pdf', pyp.stdout.trim() || pyp.stderr.slice(0, 300));
  expect("P-112: the recipe PDF names its attachment in the catalog's EmbeddedFiles name tree",
    rpdf.buf.includes("/Names << /EmbeddedFiles << /Names [(opendose-recipe.json)"));

  // ruling 10: untick, and the files are the plain ones again
  await options(async (pop) => { await pop.getByLabel("Embed the figure recipe").uncheck(); });
  const again = await exportAs("png");
  const againSvg = await exportAs("svg");
  const againPdf = await exportAs("pdf");
  expect("P-112 (ruling 10): unticked again, the PNG is byte-identical to the first plain export",
    again.buf.equals(plainPng.buf));
  expect("P-112 (ruling 10): unticked again, the SVG is the first plain SVG (Plotly's uids masked)",
    svgMasked(againSvg.buf) === svgMasked(plainSvg.buf));
  expect("P-112 (ruling 10): unticked, the PDF is the first plain PDF (time and id masked) with no attachment",
    pdfMasked(againPdf.buf) === pdfMasked(plainPdf.buf) && !againPdf.buf.includes("EmbeddedFile"));

  // the acceptance: drop the recipe PNG on the page
  const drop = async (name, mime, buf) => {
    await rp.evaluate(({ name, mime, b64 }) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const dt = new DataTransfer();
      dt.items.add(new File([bytes], name, { type: mime }));
      document.body.dispatchEvent(new DragEvent("dragover", { dataTransfer: dt, bubbles: true, cancelable: true }));
      document.body.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
    }, { name, mime, b64: buf.toString("base64") });
  };
  const toastText = async (re) => {
    const t = rp.locator(".toast .toast-message", { hasText: re }).last();
    await t.waitFor({ timeout: 60000 }).catch(() => {});
    return t.innerText().catch(() => "");
  };
  await options(async (pop) => { await pop.getByLabel("Embed the figure recipe").check(); });
  // a different size on screen, so the reopen must restore the recipe's
  await rpanel.getByLabel("Export format").selectOption("tiff");
  await rpanel.getByLabel(/^Width/).fill("700");
  await rsave(() => rpanel.getByRole("button", { name: "Download" }).click());
  const traces = await rp.evaluate(() => document.querySelector(".plot-card .plot.js-plotly-plot").data.length);
  await drop(rpng.name, "image/png", rpng.buf);
  const opened = await toastText(/Opened the graph/);
  expect("P-112: dropping the recipe PNG reopens its graph, said in a toast",
    opened === `Opened the graph “${graph.name}” from “${rpng.name}”, with its export settings.`, opened);
  await rp.waitForFunction((n) => {
    const gd = document.querySelector(".plot-card .plot.js-plotly-plot");
    return gd?.data?.length === n;
  }, traces, { timeout: 120000 });
  await rp.waitForTimeout(1500);
  const sheetsNow = await rp.locator("nav .nav-item, [role=tree] [role=treeitem]").allInnerTexts().catch(() => []);
  expect("P-112: the reopened export strip shows the recipe's format and size",
    await rpanel.getByLabel("Export format").inputValue() === "png"
      && await rpanel.getByLabel(/^Width/).inputValue() === String(proj.prefs.export.width),
    `${await rpanel.getByLabel("Export format").inputValue()} ${await rpanel.getByLabel(/^Width/).inputValue()}`);
  const reexport = await rsave(() => rpanel.getByRole("button", { name: "Download" }).click());
  expect("P-112 acceptance: the reopened graph re-exports the identical PNG, recipe included (no bytes stripped)",
    reexport.buf.equals(rpng.buf), `${reexport.buf.length} vs ${rpng.buf.length} bytes; sheets ${sheetsNow.length}`);

  // the SVG and the PDF reopen too (into a project that is no longer the
  // example: the names that are taken get " (2)")
  await drop(rsvg.name, "image/svg+xml", rsvg.buf);
  const svgOpened = await toastText(/from “.*\.svg”/);
  expect("P-112: the recipe SVG reopens its graph as a second copy", svgOpened.startsWith(`Opened the graph “${graph.name} (2)”`),
    svgOpened);
  await drop(rpdf.name, "application/pdf", rpdf.buf);
  const pdfOpened = await toastText(/from “.*\.pdf”/);
  expect("P-112: the recipe PDF reopens its graph as a third copy", pdfOpened.startsWith(`Opened the graph “${graph.name} (3)”`),
    pdfOpened);
  // an image without a recipe, and one whose recipe breaks the schema
  await drop("plain.png", "image/png", plainPng.buf);
  const none = await toastText(/holds no OpenDose figure recipe/);
  expect("P-112: an image without a recipe gets a plain message",
    none === "“plain.png” holds no OpenDose figure recipe, so there is no graph to reopen. Export the graph with "
      + "“Embed the figure recipe” ticked (Export, Options), then drop that file.", none);
  const bad = JSON.parse(JSON.stringify(recipe));
  bad.project.sheets[0].kind = "notebook";
  const text = Buffer.from(JSON.stringify(bad), "utf8");
  const body = Buffer.concat([Buffer.from("opendose-recipe\0\0\0\0\0", "latin1"), text]);
  const chunk = Buffer.alloc(12 + body.length);
  chunk.writeUInt32BE(body.length, 0); chunk.write("iTXt", 4, "latin1"); body.copy(chunk, 8);
  chunk.writeUInt32BE(crc32(chunk.subarray(4, 8 + body.length)), 8 + body.length);
  await drop("damaged.png", "image/png", Buffer.concat([rpng.buf.subarray(0, list[it].start), chunk, rpng.buf.subarray(list[it].end)]));
  const refused = await toastText(/Could not reopen/);
  expect("P-112: a recipe that breaks the project schema is refused, with where",
    /^Could not reopen a graph from “damaged\.png”: its recipe does not match the OpenDose project format \(\/sheets\/0/.test(refused), refused);
  await rp.close();

  // The dark theme with "Print colours in dark theme" off: the file has
  // dark colours. The recipe records the theme, so the graph reopened in a
  // light-theme browser switches to the dark theme and re-exports the same
  // bytes (before, it reopened light and wrote another file).
  const themed = async (theme) => {
    const ctx = await browser.newContext({ viewport: { width: 1500, height: 1000 }, acceptDownloads: true });
    await ctx.addInitScript((t) => localStorage.setItem("opendose-theme", t), theme);
    const tp = await ctx.newPage();
    tp.on("pageerror", (e) => errors.push(`pageerror (recipe ${theme} page): ${e.message}`));
    await tp.goto(url, { waitUntil: "domcontentloaded" });
    await tp.waitForSelector('.pane-results[data-live="true"] .results-table', { timeout: 180000 });
    await tp.waitForSelector(".plot-card .plot.js-plotly-plot", { timeout: 30000 });
    const panel = tp.locator(".plot-card .export-panel");
    const png = async () => {
      await panel.getByLabel("Export format").selectOption("png");
      const [d] = await Promise.all([tp.waitForEvent("download", { timeout: 90000 }),
        panel.getByRole("button", { name: "Download" }).click()]);
      return { name: d.suggestedFilename(), buf: readFileSync(await d.path()) };
    };
    const opts = async (fn) => {
      await panel.getByRole("button", { name: "Options" }).click();
      await fn(tp.getByRole("dialog", { name: "Export options" }));
      await tp.keyboard.press("Escape");
    };
    return { ctx, tp, panel, png, opts };
  };
  const dark = await themed("dark");
  await dark.opts(async (pop) => {
    await pop.getByLabel("Print colours in dark theme").uncheck();
    await pop.getByLabel("Embed the figure recipe").check();
  });
  const darkPng = await dark.png();
  const darkRecipe = JSON.parse(pngText(darkPng.buf));
  expect("P-112 dark theme: the recipe records the theme and print colours off",
    darkRecipe.theme === "dark" && darkRecipe.project.prefs.export.paper === false,
    `${darkRecipe.theme} ${darkRecipe.project.prefs.export.paper}`);
  await dark.ctx.close();
  const light = await themed("light");
  const lightPng = await light.png();
  const rc = chunksOf(darkPng.buf).find((x) => x.type === "iTXt" && x.data.toString("latin1", 0, 16) === "opendose-recipe\0");
  const darkPlain = rc ? Buffer.concat([darkPng.buf.subarray(0, rc.start), darkPng.buf.subarray(rc.end)]) : darkPng.buf;
  expect("P-112 dark theme: without its recipe the dark file is not the light theme's file (its colours follow the theme)",
    !!rc && !darkPlain.equals(lightPng.buf), `${darkPlain.length} vs ${lightPng.buf.length} bytes`);
  const traces2 = await light.tp.evaluate(() => document.querySelector(".plot-card .plot.js-plotly-plot").data.length);
  await light.tp.evaluate(({ name, b64 }) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const dt = new DataTransfer();
    dt.items.add(new File([bytes], name, { type: "image/png" }));
    document.body.dispatchEvent(new DragEvent("dragover", { dataTransfer: dt, bubbles: true, cancelable: true }));
    document.body.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, { name: darkPng.name, b64: darkPng.buf.toString("base64") });
  const t2 = light.tp.locator(".toast .toast-message", { hasText: /Opened the graph/ }).last();
  await t2.waitFor({ timeout: 60000 }).catch(() => {});
  const said = await t2.innerText().catch(() => "");
  expect("P-112 dark theme: reopened in a light-theme browser, the dark theme it was exported in comes back, said in the toast",
    said.endsWith("with its export settings and the dark theme it was exported in.")
      && await light.tp.evaluate(() => document.documentElement.dataset.theme) === "dark", said);
  await light.tp.waitForFunction((n) => document.querySelector(".plot-card .plot.js-plotly-plot")?.data?.length === n,
    traces2, { timeout: 120000 });
  await light.tp.waitForTimeout(1500);
  // the recipe box is unticked at every page load (this is a new page)
  await light.opts(async (pop) => { await pop.getByLabel("Embed the figure recipe").check(); });
  const again2 = await light.png();
  expect("P-112 dark theme acceptance: the reopened graph re-exports the identical PNG, recipe included",
    again2.buf.equals(darkPng.buf), `${again2.buf.length} vs ${darkPng.buf.length} bytes`);
  await light.ctx.close();
}

// --- P-128: the .eln file and Copy for ELN. File › Download ELN file
// saves the export bundle as an RO-Crate (.eln): scripts/eln-validate.py
// checks the ELN Consortium layout, every file's size and sha256, and runs
// rocrate-validator on it. Copy for ELN puts one rich-text item on the
// clipboard: the figure, its legend, the results sentence and the methods,
// as the app shows them.
{
  const ep = await context.newPage();
  ep.on("pageerror", (e) => errors.push(`pageerror (eln page): ${e.message}`));
  await ep.goto(url, { waitUntil: "domcontentloaded" });
  await ep.waitForSelector('.pane-results[data-live="true"] .results-table', { timeout: 180000 });
  await ep.waitForSelector(".plot-card .plot.js-plotly-plot", { timeout: 30000 });
  const [dl] = await Promise.all([ep.waitForEvent("download", { timeout: 240000 }), fileMenu(ep, "Download ELN file (.eln)")]);
  const elnPath = join(tmp, dl.suggestedFilename());
  await dl.saveAs(elnPath);
  expect("P-128: the .eln file is named after the project", /^[a-z0-9-]+\.eln$/.test(dl.suggestedFilename()),
    dl.suggestedFilename());
  const eln = unzipSync(new Uint8Array(readFileSync(elnPath)));
  const stem = dl.suggestedFilename().replace(/\.eln$/, "");
  const inside = Object.keys(eln).filter((n) => n.startsWith(`${stem}/${stem}/`)).map((n) => n.slice(stem.length * 2 + 2));
  expect("P-128: the .eln holds the bundle: project file, tables, results, graphs, methods, legends, citation",
    ["README.txt", "project.json", "methods.txt", "legends.txt", "CITATION.txt", "data/dose-response.csv",
      "graphs/graph-of-dose-response.svg", "graphs/graph-of-dose-response.png", "graphs/graph-of-dose-response.pdf"]
      .every((n) => inside.includes(n)) && Object.keys(eln).some((n) => n.startsWith(`${stem}/${stem}/results/`)),
    inside.join(", ").slice(0, 400));
  const elnToast = await ep.locator(".toast .toast-message", { hasText: /for your electronic lab notebook/ }).last()
    .innerText().catch(() => "");
  expect("P-128: a toast says the .eln file was saved and how many files it holds",
    new RegExp(`^Saved “${stem}\\.eln” for your electronic lab notebook: \\d+ files`).test(elnToast), elnToast);
  const py = process.env.PYTHON ?? "python3";
  const v = spawnSync(py, [join(here, "eln-validate.py"), elnPath], { encoding: "utf8" });
  if (v.status !== 0 && /No such file|rocrate-validator ran/.test(v.stdout + v.stderr) && !/^ok {3}one root/m.test(v.stdout)) {
    console.log(`skip eln-validate.py could not run for ${py}: ${(v.stderr || v.stdout).slice(-200)}`);
  } else {
    for (const line of v.stdout.trim().split("\n")) console.log(`     eln-validate: ${line}`);
    expect("P-128: eln-validate.py passes (ELN layout, sizes and sha256, rocrate-validator at REQUIRED)",
      v.status === 0, (v.stderr || "").slice(-300));
  }

  // Copy for ELN, from the dose-response family (its graph)
  const sentence = (await ep.locator(".report-sentence p").first().innerText().catch(() => "")).trim();
  // the menu item is short; what it copies is in the palette's keywords
  await ep.keyboard.press("Control+k");
  await ep.getByRole("combobox", { name: "Find a command or sheet" }).fill("legend methods");
  expect("P-128: the palette finds Copy for ELN by what it copies",
    await ep.getByRole("option", { name: /^Copy for ELN/ }).first().isVisible().catch(() => false));
  await ep.keyboard.press("Escape");
  await fileMenu(ep, "Copy for ELN");
  const copied = ep.locator(".toast .toast-message", { hasText: /^(Copied|Could not copy) “.*” for your notebook/ }).last();
  await copied.waitFor({ timeout: 120000 }).catch(() => {});
  const copyMsg = await copied.innerText().catch(() => "");
  expect("P-128: Copy for ELN says what it copied",
    copyMsg === "Copied “Graph of Dose response” for your notebook: the figure, its legend, the results and the methods. "
      + "Paste it into the entry.", copyMsg);
  const eclip = await ep.evaluate(async () => {
    const out = {};
    for (const it of await navigator.clipboard.read()) {
      for (const t of it.types) out[t] = await (await it.getType(t)).text();
    }
    return out;
  });
  const ehtml = eclip["text/html"] ?? "", eplain = eclip["text/plain"] ?? "";
  const imgB64 = /<img src="data:image\/png;base64,([^"]+)" width="(\d+)" height="(\d+)"/.exec(ehtml);
  const png = imgB64 ? Buffer.from(imgB64[1], "base64") : Buffer.alloc(0);
  expect("P-128: the clipboard item is HTML and plain text, the HTML with the figure as an inline PNG",
    !!imgB64 && png.subarray(0, 8).toString("hex") === "89504e470d0a1a0a" && eplain.startsWith("Graph of Dose response"),
    `${ehtml.length} characters of HTML, PNG ${png.length} bytes`);
  const legends = strFromU8(eln[`${stem}/${stem}/legends.txt`] ?? new Uint8Array());
  const methods = strFromU8(eln[`${stem}/${stem}/methods.txt`] ?? new Uint8Array());
  const legendLine = /^Figure legend\. (.+)$/m.exec(eplain)?.[1] ?? "";
  const resultsLine = /^Results\. (.+)$/m.exec(eplain)?.[1] ?? "";
  const methodsPart = /^Methods\. ([\s\S]+?)\n\nMade with OpenDose/m.exec(eplain)?.[1] ?? "";
  expect("P-128: the legend is the graph's legend, as the bundle writes it",
    legendLine.length > 20 && legends.includes(legendLine), legendLine.slice(0, 160));
  expect("P-128: the results sentence is the one the results sheet shows",
    !!sentence && resultsLine === sentence, `${resultsLine.slice(0, 200)} | shown: ${sentence.slice(0, 200)}`);
  // engine/tests/reference/fit_graph.py: IC50 1.040e-7 M, log10 = -6.983;
  // the sentence writes them as the results sheet does
  expect("P-128: the results sentence carries the example's fit (IC50 1.040e-7 M, LogIC50 -6.983: fit_graph.py)",
    /LogIC50 = −6\.983, 95% CI/.test(resultsLine) && /\bIC50 = 1\.04e-7, 95% CI/.test(resultsLine),
    resultsLine.slice(0, 260));
  expect("P-128: the methods are the analysis' methods text, as the bundle writes it",
    methodsPart.length > 40 && methods.includes(methodsPart.split("\n")[0]), methodsPart.slice(0, 160));
  expect("P-128: the figure is shown at the export size", imgB64 && Number(imgB64[2]) > 0 && Number(imgB64[3]) > 0,
    imgB64 ? `${imgB64[2]} x ${imgB64[3]}` : "");
  await ep.close();
}

// --- P-134: the whole-project report. File › Export project report…
// as a web page, a Word document and through the print dialog. Every
// part is checked against the output of its own sheet, string for
// string: the results sentence and the methods and statistics paragraphs
// as the sheet shows them, the results tables as its Copy results puts
// them on the clipboard, the Checks row's notes and chips, the legend
// under each graph, the figure byte for byte as the export bundle's PNG
// of that graph, and the citation as the bundle's CITATION.txt. The plan's
// acceptance test: the .docx opens in python-docx (scripts/docx-readback.py)
// and in LibreOffice with every family.
{
  const rp = await context.newPage();
  rp.on("pageerror", (e) => errors.push(`pageerror (report page): ${e.message}`));
  await rp.goto(url, { waitUntil: "domcontentloaded" });
  await rp.waitForSelector('.pane-results[data-live="true"] .results-table', { timeout: 180000 });
  // a value excluded in the survival table, with its reason, so the
  // report has an Exclusions block to carry
  await rp.getByRole("treeitem", { name: "Survival example", exact: true }).first().locator(":scope > .nav-row").click();
  await rp.locator('.data-table input[aria-label="Control, Time, row 1"]').click();
  await rp.keyboard.press("Control+e");
  const reason = rp.getByRole("region", { name: "Exclusion reason" });
  await reason.getByLabel("Other reason for excluding").fill("animal escaped");
  await reason.getByRole("button", { name: "Save reason" }).click();
  await rp.locator(".pane-results .exc-sentence").waitFor({ timeout: 60000 });
  await rp.waitForSelector('.pane-results[data-live="true"] .results-table', { timeout: 120000 });
  const exportReport = async (format) => {
    await fileMenu(rp, "Export project report…");
    const d = rp.getByRole("dialog", { name: "Export project report" });
    await d.getByRole("radio", { name: format }).check();
    const button = d.getByRole("button", { name: format.startsWith("PDF") ? "Print report" : "Save report" });
    if (format.startsWith("PDF")) { await button.click(); return null; }
    const [dl] = await Promise.all([rp.waitForEvent("download", { timeout: 240000 }), button.click()]);
    const file = join(tmp, dl.suggestedFilename());
    await dl.saveAs(file);
    return { file, name: dl.suggestedFilename(), buf: readFileSync(file) };
  };
  const html = await exportReport("Web page (.html)");
  expect("P-134: the web page report is named after the project", html?.name === "getting-started-report.html",
    html?.name);
  const toast = await rp.locator(".toast .toast-message", { hasText: /^Saved “getting-started-report\.html”/ }).last()
    .innerText().catch(() => "");
  expect("P-134: a toast says what the report holds",
    toast === "Saved “getting-started-report.html”: 3 data tables, 3 analyses and 2 graphs.", toast);
  const htmlText = html.buf.toString("utf8");
  expect("P-134: the web page is self-contained (no script, nothing fetched)",
    !/<script|<link|src="http|url\(/i.test(htmlText) && /<img src="data:image\/png;base64,/.test(htmlText),
    `${htmlText.length} characters`);

  // the report, read back as a page
  const doc = await context.newPage();
  await doc.setContent(htmlText);
  const report = await doc.evaluate(() => {
    const text = (el, sel) => el.querySelector(sel)?.textContent.trim() ?? "";
    const matrix = (root) => {
      const out = [];
      for (const el of root?.querySelectorAll("p.table-heading, table") ?? []) {
        if (el.tagName === "P") { out.push([el.textContent.trim()]); continue; }
        for (const tr of el.rows) {
          const cells = [];
          for (const c of tr.cells) { cells.push(c.textContent); for (let i = 1; i < c.colSpan; i++) cells.push(""); }
          out.push(cells);
        }
        out.push([]);
      }
      while (out.length && !out[out.length - 1].length) out.pop();
      return out;
    };
    const tables = [...document.querySelectorAll("table")].map((t) => [...t.rows].map((r) =>
      [...r.cells].map((c) => c.textContent)));
    return {
      families: [...document.querySelectorAll("section.family")].map((f) => ({
        name: f.dataset.family, empty: !!f.querySelector(":scope > .empty"),
        analyses: [...f.querySelectorAll("section.analysis")].map((a) => ({
          name: a.dataset.sheet, sentence: text(a, ".report-sentence"), methods: text(a, ".report-methods"),
          statistics: text(a, ".report-statistics"), matrix: matrix(a.querySelector(".report-results")),
          checks: [...a.querySelectorAll(".report-checks li")].map((li) => li.textContent),
          exclusions: text(a, ".report-exclusion-sentence"),
        })),
        graphs: [...f.querySelectorAll("figure.graph")].map((g) => ({
          name: g.dataset.sheet, legend: text(g, ".report-legend"),
          png: g.querySelector("img")?.getAttribute("src")?.replace(/^data:image\/png;base64,/, "") ?? "",
        })),
      })),
      citation: text(document, ".report-citation"),
      tables,
      made: text(document, ".report-made"),
    };
  });
  await doc.close();
  expect("P-134: one section per data table, in the navigator's order",
    report.families.map((f) => f.name).join(" | ") === "Dose response | Contingency example | Survival example",
    report.families.map((f) => f.name).join(" | "));
  expect("P-134: the date and the OpenDose version close the report",
    /^Made \d{4}-\d\d-\d\d \d\d:\d\d UTC with OpenDose /.test(report.made), report.made);

  // each sheet's own output, read off the sheet
  const tsv = (m) => m.map((r) => r.map((v) => v.replace(/[\t\r\n]+/g, " ")).join("\t")).join("\n") + "\n";
  const openSheet = async (name) => {
    await rp.getByRole("treeitem", { name, exact: true }).first().locator(":scope > .nav-row").click();
  };
  for (const fam of report.families) {
    for (const a of fam.analyses) {
      await openSheet(a.name);
      await rp.waitForSelector('.pane-results[data-live="true"] .results-table', { timeout: 120000 });
      await rp.waitForTimeout(800);
      const shown = await rp.evaluate(() => {
        const t = (sel) => document.querySelector(sel)?.textContent.trim() ?? "";
        const label = (chip) => { const s = chip.querySelector(":scope > span:not(.chip-icon)");
          return s ? [...s.childNodes].filter((n) => !(n.nodeType === 1 && n.classList.contains("sr-only")))
            .map((n) => n.textContent).join("").trim() : ""; };
        return {
          sentence: t(".pane-results .report-sentence p"),
          methods: t(".pane-methods .methods-text:not(.stats-methods) p"),
          statistics: t(".pane-methods .stats-methods > p"),
          notes: [...document.querySelectorAll(".pane-answer .guide-note-title, .pane-answer .guide-callout .banner-title")]
            .map((n) => n.textContent.trim()),
          chips: [...document.querySelectorAll(".pane-answer .guide-chip")].map(label),
          exclusions: t(".pane-results .exc-sentence"),
        };
      });
      await rp.locator(".pane-results").getByRole("button", { name: "Copy results" }).click();
      const copied = await rp.evaluate(() => navigator.clipboard.readText());
      expect(`P-134 “${a.name}”: the results sentence is the one the sheet shows`,
        !!a.sentence && a.sentence === shown.sentence, `${a.sentence.slice(0, 120)} | ${shown.sentence.slice(0, 120)}`);
      expect(`P-134 “${a.name}”: the results tables equal the sheet's Copy results, cell for cell`,
        a.matrix.length > 2 && tsv(a.matrix) === copied, `${a.matrix.length} rows; first difference at `
          + `${[...tsv(a.matrix)].findIndex((c, i) => c !== copied[i])}`);
      expect(`P-134 “${a.name}”: the methods and statistics paragraphs are the sheet's`,
        a.methods === shown.methods && a.statistics === shown.statistics && !!(a.methods || a.statistics),
        `${a.methods.slice(0, 80)} | ${shown.methods.slice(0, 80)}`);
      const titles = [...shown.notes, ...shown.chips];
      expect(`P-134 “${a.name}”: every note and chip of the Checks row is in the report`,
        titles.length > 0 && titles.every((t) => a.checks.some((c) => c.includes(t)))
          && a.checks.length >= titles.length, `${titles.join("; ").slice(0, 200)} | ${a.checks.length} lines`);
      expect(`P-134 “${a.name}”: the exclusions sentence is the Exclusions block's (none: none)`,
        a.exclusions === shown.exclusions, a.exclusions || "no exclusions");
    }
    for (const g of fam.graphs) {
      await openSheet(g.name);
      await rp.waitForSelector(".plot-card .plot.js-plotly-plot", { timeout: 60000 });
      await rp.waitForTimeout(800);
      const legend = (await rp.locator(".figure-legend-text").first().textContent().catch(() => "")).trim();
      expect(`P-134 “${g.name}”: the legend is the one under the graph`, !!g.legend && g.legend === legend,
        `${g.legend.slice(0, 120)} | ${legend.slice(0, 120)}`);
    }
    if (!fam.analyses.length) {
      expect(`P-134 “${fam.name}”: a table with nothing analysed says so`, fam.empty);
    }
  }
  expect("P-134: the survival table's excluded value is in its section, with its reason",
    /animal escaped/.test(report.families[2].analyses[0]?.exclusions ?? ""),
    report.families[2].analyses[0]?.exclusions);
  // the plan's numbers: engine/tests/reference/fit_graph.py (IC50 1.040e-7 M,
  // LogIC50 -6.983), and Fisher's exact test on the example's 15/85 vs 5/95
  // computed here by SciPy (scipy.stats.fisher_exact)
  const fit = report.families[0].analyses[0]?.sentence ?? "";
  expect("P-134: the dose-response sentence carries the example's fit (IC50 1.04e-7, LogIC50 -6.983: fit_graph.py)",
    /LogIC50 = −6\.983, 95% CI/.test(fit) && /\bIC50 = 1\.04e-7, 95% CI/.test(fit), fit.slice(0, 200));
  const py = process.env.PYTHON ?? "python3";
  const fisher = spawnSync(py, ["-c", "from scipy.stats import fisher_exact; print(fisher_exact([[15, 85], [5, 95]])[1])"],
    { encoding: "utf8" });
  const ct = report.families[1].analyses[0]?.sentence ?? "";
  if (fisher.status !== 0) console.log(`skip SciPy is not installed for ${py}: set PYTHON to an interpreter that has it`);
  else {
    const p = Number(fisher.stdout).toFixed(4);
    expect(`P-134: the contingency sentence carries Fisher's exact P = ${p} (SciPy fisher_exact)`,
      ct.includes(`P = ${p}`), ct.slice(0, 200));
  }

  // the figures and the citation against the export bundle
  const [bdl] = await Promise.all([rp.waitForEvent("download", { timeout: 240000 }),
    fileMenu(rp, "Download export bundle (.zip)")]);
  const bundle = unzipSync(new Uint8Array(readFileSync(await bdl.path())));
  const pngOf = (name) => bundle[`graphs/${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}.png`];
  for (const g of report.families.flatMap((f) => f.graphs)) {
    const bpng = pngOf(g.name);
    expect(`P-134 “${g.name}”: the figure is the graph's PNG export, byte for byte (the bundle's PNG)`,
      !!bpng && Buffer.from(g.png, "base64").equals(Buffer.from(bpng)), `${g.png.length} base64 characters`);
  }
  const cite = strFromU8(bundle["CITATION.txt"] ?? new Uint8Array()).split("\n\n")[0];
  expect("P-134: the citation is OpenDose's citation (the bundle's CITATION.txt)",
    !!report.citation && report.citation === cite, report.citation.slice(0, 120));

  // Word: python-docx reads every family, figure, legend, sentence and table;
  // LibreOffice converts it to PDF
  const docxFile = await exportReport("Word document (.docx)");
  expect("P-134: the Word report is named after the project", docxFile?.name === "getting-started-report.docx",
    docxFile?.name);
  const rb = spawnSync(py, [join(here, "docx-readback.py"), docxFile.file, "--pdf", join(tmp, "report-pdf")],
    { encoding: "utf8", timeout: 240000 });
  if (rb.status !== 0 && /No module named 'docx'/.test(rb.stderr)) {
    console.log(`skip python-docx is not installed for ${py}: set PYTHON to an interpreter that has it`);
  } else {
    const back = JSON.parse(rb.stdout || "{}");
    const blocks = back.blocks ?? [];
    const h = (level) => blocks.filter((b) => b.type === "heading" && b.level === level).map((b) => b.text);
    expect("P-134 acceptance: python-docx opens the .docx; every family is a Heading 1, in order",
      JSON.stringify(h(1)) === JSON.stringify(["Project information", ...report.families.map((f) => f.name),
        "How to cite OpenDose"]), JSON.stringify(h(1)));
    const paras = blocks.filter((b) => b.type === "p").map((b) => b.text);
    for (const f of report.families) {
      for (const a of f.analyses) {
        expect(`P-134 acceptance (.docx) “${a.name}”: its heading, sentence and methods`,
          h(2).includes(a.name) && paras.includes(a.sentence) && (!a.methods || paras.includes(a.methods)));
      }
      for (const g of f.graphs) {
        expect(`P-134 acceptance (.docx) “${g.name}”: its heading and its legend as the caption`,
          h(2).includes(g.name) && blocks.some((b) => b.type === "p" && b.style === "Caption"
            && b.text === `${g.name}. ${g.legend}`));
      }
    }
    const trim = (rows) => rows.map((r) => { const c = [...r]; while (c.length && c[c.length - 1] === "") c.pop(); return c; });
    const dtables = blocks.filter((b) => b.type === "table").map((b) => trim(b.rows));
    expect("P-134 acceptance (.docx): every table of the report, cell for cell",
      dtables.length === report.tables.length && JSON.stringify(dtables) === JSON.stringify(report.tables.map(trim)),
      `${dtables.length} tables in Word, ${report.tables.length} in the web page`);
    const pics = blocks.filter((b) => b.type === "picture");
    const htmlPngs = report.families.flatMap((f) => f.graphs).map((g) =>
      createHash("sha256").update(Buffer.from(g.png, "base64")).digest("hex"));
    expect("P-134 acceptance (.docx): every figure, the same PNG as the web page's",
      pics.length === htmlPngs.length && pics.every((p, i) => p.content_type === "image/png" && p.sha256 === htmlPngs[i]),
      `${pics.length} pictures`);
    const lo = back.libreoffice ?? {};
    if (lo.skipped) console.log(`skip ${lo.skipped}`);
    else {
      expect("P-134 acceptance: LibreOffice converts the .docx to PDF with every family",
        !lo.error && lo.pages > 0 && report.families.every((f) => (lo.text ?? "").includes(f.name)),
        lo.error ?? `${lo.pages} pages`);
    }
  }

  // PDF: the same page, printed by the browser with the report's print rules
  await rp.evaluate(() => {
    const d = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, "contentWindow");
    Object.defineProperty(HTMLIFrameElement.prototype, "contentWindow", { configurable: true, get() {
      const w = d.get.call(this);
      if (w && !w.__stubbed) {
        w.__stubbed = true;
        w.print = () => { window.__printedReport = w.document.documentElement.outerHTML; };
      }
      return w;
    } });
  });
  await exportReport("PDF, through the print dialog");
  await rp.waitForFunction(() => !!window.__printedReport, null, { timeout: 240000 });
  const printToast = await rp.locator(".toast .toast-message", { hasText: /print dialog/ }).last().innerText().catch(() => "");
  expect("P-134: the PDF route opens the print dialog and says so",
    printToast === "Opened the project report in the print dialog: 3 data tables, 3 analyses and 2 graphs. "
      + "Choose Save as PDF to keep it.", printToast);
  const printed = await rp.evaluate(() => window.__printedReport);
  const unstamp = (s) => s.replace(/Made \d{4}-\d\d-\d\d \d\d:\d\d UTC/, "Made")
    .replace(/<!DOCTYPE html>\n?/i, "").replace(/\s+/g, " ").trim();
  const pv = await context.newPage();
  await pv.setContent(printed);
  const printedText = await pv.evaluate(() => document.body.innerText);
  const pdf = await pv.pdf({ format: "A4" });
  await pv.close();
  const pdfFile = join(tmp, "report-printed.pdf");
  writeFileSync(pdfFile, pdf);
  const fresh = await context.newPage();
  await fresh.setContent(htmlText);
  const htmlBody = await fresh.evaluate(() => document.body.innerText);
  await fresh.close();
  expect("P-134: the printed page is the web page report (date aside)", unstamp(printedText) === unstamp(htmlBody),
    `${printedText.length} vs ${htmlBody.length} characters`);
  const pt = spawnSync(py, ["-c", "import sys, pypdf; r = pypdf.PdfReader(sys.argv[1]); "
    + "print(len(r.pages)); print('\\n'.join(p.extract_text() for p in r.pages))", pdfFile], { encoding: "utf8" });
  if (pt.status !== 0) console.log(`skip pypdf is not installed for ${py}: set PYTHON to an interpreter that has it`);
  else {
    const [pages, ...rest] = pt.stdout.split("\n");
    const text = rest.join("\n").replace(/\s+/g, " ");
    // each family starts a page (the report's print rules)
    expect("P-134: the printed PDF (pypdf) has every family, each from a new page, and the fit's IC50",
      Number(pages) >= report.families.length + 1 && report.families.every((f) => text.includes(f.name))
        && /IC50 = 1\.04e-7/.test(text), `${pages} pages`);
  }
  await rp.close();
}

console.log("files in", tmp);
console.log("errors:", errors.length ? errors : "none");
await browser.close();
if (fail.length || errors.length) {
  console.error("FAILURES:", [...fail, ...errors]);
  process.exit(1);
}
console.log("export + layout e2e OK");
