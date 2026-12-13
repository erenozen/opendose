// Export a whole layout page: graphs from the live placeholders, pictures
// as stored, and the composer's own text, legend and letters.
import { encodeTiff } from "../lib/tiff";
import { isDarkMode } from "../lib/palette";
import { EXPORT_CHROME_DARK, EXPORT_CHROME_LIGHT } from "../lib/chrome";
import type { LegendEntry, ResolvedLayout } from "../project/layout";
import { pageDims, panelLetters, PX_PER_MM, readingOrder } from "../project/layout";
import type { ExportFormat, GraphSheet, LayoutItem, Project } from "../project/types";
import type { Margins } from "../project/layoutArrange";
import { composePage, mmPx, type PagePanel } from "../export/compose";
import {
  canvasToBlob, exportFigure, figureFontSizes, figureToSvg, svgToCanvas, toPaperColours,
  waitForPlot,
} from "../export/figure";
import { svgPagesToPdf } from "../export/pdf";
import { withPngDpi } from "../export/png";
import { CSS_DPI, MIME, rasterSize, smallestFontPt, tooLarge } from "../export/settings";

export interface PageExportOptions {
  format: ExportFormat;
  dpi: number;
  /** Dark theme: export in light print colours. */
  paper: boolean;
}

export function pagePixels(layout: ResolvedLayout, dpi: number) {
  const { w, h } = pageDims(layout.page);
  return rasterSize(w * PX_PER_MM, h * PX_PER_MM, dpi);
}

export function pageTooLarge(layout: ResolvedLayout, o: PageExportOptions): boolean {
  if (o.format === "svg" || o.format === "pdf") return false;
  const px = pagePixels(layout, o.dpi);
  return tooLarge(px.w, px.h);
}

type PlotDiv = Parameters<typeof exportFigure>[0];

const plotOf = (pageEl: HTMLElement, itemId: string) =>
  pageEl.querySelector<HTMLElement>(`[data-item-id="${CSS.escape(itemId)}"] .layout-graph`);

/** Smallest text on the page, in pt (the page is exported at its size). */
export function pageSmallestPt(pageEl: HTMLElement, layout: ResolvedLayout): number | null {
  const px: number[] = [];
  for (const it of layout.items) {
    if (it.kind === "graph" && it.graphId) {
      const gd = plotOf(pageEl, it.id)?.querySelector(".plot") as PlotDiv | null;
      if (gd?._fullLayout) px.push(...figureFontSizes(gd));
    }
    if (it.kind === "text" && it.text.trim()) px.push(it.fontSize * CSS_DPI / 72);
    if (it.kind === "legend") px.push(it.fontSize * CSS_DPI / 72);
  }
  if (layout.letters.show && layout.items.some((i) => i.kind === "picture"
    || (i.kind === "graph" && i.graphId))) px.push(layout.letters.fontSize * CSS_DPI / 72);
  return smallestFontPt(px);
}

type GraphItem = Extract<LayoutItem, { kind: "graph" }>;

/** A graph panel's SVG as the page exports it, drawn at `size` (mm; the
 *  item's own box by default). Null while the graph is not drawn. */
async function panelSvg(pageEl: HTMLElement, it: GraphItem, project: Project, paper: boolean,
  size: { w: number; h: number } = it): Promise<string | null> {
  const graph = project.sheets.find((s) => s.id === it.graphId) as GraphSheet | undefined;
  const host = plotOf(pageEl, it.id);
  const gd = host ? await waitForPlot(host) : null;
  if (!gd || !graph) return null;
  const fig = exportFigure(gd, { transparent: true, paper, scheme: graph.settings.scheme });
  if (it.hideLegend) fig.layout = { ...fig.layout, showlegend: false };
  return figureToSvg(fig, mmPx(size.w), mmPx(size.h));
}

/** The plot area of a Plotly SVG (the union of its subplots' clip
 *  rectangles), as margins in the px of a box `width` x `height` wide
 *  that the SVG is scaled into (the page's nested panel). */
export function plotAreaOf(svg: string, width: number, height: number): Margins | null {
  const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
  const root = doc.documentElement;
  const ow = Number.parseFloat(root.getAttribute("width") ?? "") || width;
  const oh = Number.parseFloat(root.getAttribute("height") ?? "") || height;
  let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
  // each subplot's data group: g.overplot > g.<subplot id>, clipped to its plot area
  for (const g of root.querySelectorAll(".cartesianlayer .overplot > g[clip-path]")) {
    const id = /url\(['"]?#([^'")]+)/.exec(g.getAttribute("clip-path") ?? "")?.[1];
    const rect = id ? root.querySelector(`clipPath[id="${CSS.escape(id)}"] rect`) : null;
    const at = /translate\(\s*([-\d.e]+)[ ,]+([-\d.e]+)/.exec(g.getAttribute("transform") ?? "");
    if (!rect || !at) continue;
    const x = Number(at[1]), y = Number(at[2]);
    l = Math.min(l, x);
    t = Math.min(t, y);
    r = Math.max(r, x + Number(rect.getAttribute("width")));
    b = Math.max(b, y + Number(rect.getAttribute("height")));
  }
  if (![l, t, r, b].every(Number.isFinite)) return null;
  const sx = width / ow, sy = height / oh;
  return { l: l * sx, t: t * sy, r: (ow - r) * sx, b: (oh - b) * sy };
}

/** A graph panel's plot-area margins in page px, exported at `size` (mm). */
export async function panelPlotArea(pageEl: HTMLElement, it: GraphItem, project: Project,
  size: { w: number; h: number }): Promise<Margins | null> {
  const svg = await panelSvg(pageEl, it, project, false, size);
  return svg === null ? null : plotAreaOf(svg, mmPx(size.w), mmPx(size.h));
}

export async function exportPage(pageEl: HTMLElement, layout: ResolvedLayout, project: Project,
  legend: LegendEntry[], o: PageExportOptions): Promise<Blob> {
  const dark = isDarkMode();
  const paper = !dark || o.paper;
  const chrome = paper ? EXPORT_CHROME_LIGHT : EXPORT_CHROME_DARK;
  const flat = o.format === "jpeg" || o.format === "tiff";
  const bgSetting = layout.page.background;
  const background = bgSetting === "transparent"
    ? (flat ? "#ffffff" : null)
    : (!paper && bgSetting.toLowerCase() === "#ffffff" ? chrome.surface : bgSetting);

  const panels: PagePanel[] = [];
  for (const it of readingOrder(layout.items)) {
    if (it.kind === "picture") panels.push({ item: it, svg: it.svg });
    if (it.kind !== "graph" || !it.graphId) continue;
    const svg = await panelSvg(pageEl, it, project, dark && o.paper);
    if (svg !== null) panels.push({ item: it, svg });
  }

  const page = composePage({
    page: layout.page, items: layout.items, panels,
    letters: layout.letters, letterMap: panelLetters(layout.items, layout.letters),
    legend: dark && o.paper ? toPaperColours(legend) : legend,
    ink: chrome.ink, outline: chrome.surface, background,
  });

  if (o.format === "svg") return new Blob([page.svg], { type: MIME.svg });
  if (o.format === "pdf") return svgPagesToPdf([{ svg: page.svg, width: page.width, height: page.height }]);
  const canvas = await svgToCanvas(page.svg, page.width, page.height, o.dpi / CSS_DPI,
    flat ? background ?? "#ffffff" : null);
  if (o.format === "tiff") {
    const ctx = canvas.getContext("2d")!;
    return encodeTiff(ctx.getImageData(0, 0, canvas.width, canvas.height), o.dpi);
  }
  const blob = await canvasToBlob(canvas, MIME[o.format], o.format === "png" ? undefined : 0.95);
  if (o.format !== "png") return blob;
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return new Blob([withPngDpi(bytes, o.dpi)], { type: MIME.png });
}
