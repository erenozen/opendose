// One graph -> one file, in any export format.
import type { SchemeId } from "../lib/palette";
import { encodeTiff, type TiffCompression } from "../lib/tiff";
import { fitSize, type TextRule } from "./journals";
import type { ExportPrefs } from "../project/types";
import {
  dataUrlToBytes, exportFigure, figureFontSizes, figureToRaster, figureToSvg,
  pngPixels, scaleFor, type ExportLook,
} from "./figure";
import { svgPagesToPdf } from "./pdf";
import { withPngDpi } from "./png";
import { pngWithRecipe, svgWithRecipe } from "./recipe";
import { CSS_DPI, MIME, smallestFontPt, supportsTransparency } from "./settings";

type PlotDiv = Parameters<typeof exportFigure>[0];

export interface GraphGeometry {
  /** Size the figure is laid out at (CSS px). */
  layoutW: number;
  layoutH: number;
  /** Exported size over laid-out size (1 unless text scales with the graph). */
  k: number;
}

/** How a graph is laid out for an export of W × H px. Scaling mode lays
 *  it out at its on-screen width (same aspect as the export) and then
 *  scales the result, so text changes size with the graph. */
export function geometry(gd: HTMLElement, s: ExportPrefs): GraphGeometry {
  if (!s.scaleText) return { layoutW: s.width, layoutH: s.height, k: 1 };
  const full = (gd as PlotDiv)._fullLayout as { width?: number } | undefined;
  const screenW = full?.width || gd.clientWidth || s.width;
  return { layoutW: screenW, layoutH: screenW * s.height / s.width, k: s.width / screenW };
}

/** What a journal preset (P-108) adds to an export: the text rule and
 *  the TIFF compression. Absent = the figure as drawn, Deflate. */
export interface JournalExport { text?: TextRule; tiff?: TiffCompression }

/** Smallest and largest text in the exported figure, in pt. */
export function graphTextPt(gd: HTMLElement, s: ExportPrefs, j?: JournalExport):
  { min: number | null; max: number | null } {
  const k = geometry(gd, s).k;
  const sizes = figureFontSizes(gd as PlotDiv).map((v) => (j?.text ? fitSize(v, j.text) : v));
  const pts = sizes.filter((v) => Number.isFinite(v) && v > 0)
    .map((v) => Math.round(v * k * 72 / CSS_DPI * 10) / 10);
  return { min: smallestFontPt(sizes, k), max: pts.length ? Math.max(...pts) : null };
}

/** Smallest text in the exported figure, in pt. */
export function graphSmallestPt(gd: HTMLElement, s: ExportPrefs, j?: JournalExport): number | null {
  return graphTextPt(gd, s, j).min;
}

export function lookFor(s: ExportPrefs, scheme?: SchemeId, j?: JournalExport): ExportLook {
  return { transparent: s.transparent && supportsTransparency(s.format), paper: s.paper, scheme,
    ...(j?.text ? { text: j.text } : {}) };
}

/** SVG markup of the graph at the export size. */
export async function graphSvg(gd: HTMLElement, s: ExportPrefs, scheme?: SchemeId,
  j?: JournalExport): Promise<string> {
  const g = geometry(gd, s);
  const fig = exportFigure(gd as PlotDiv, lookFor({ ...s, format: "svg" }, scheme, j));
  const svg = await figureToSvg(fig, g.layoutW, g.layoutH);
  return g.k === 1 ? svg : resizeSvg(svg, s.width, s.height, g.layoutW, g.layoutH);
}

/** Give an SVG a new outer size, scaling its content via viewBox. */
export function resizeSvg(svg: string, w: number, h: number, vw: number, vh: number): string {
  const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
  const root = doc.documentElement;
  root.setAttribute("viewBox", `0 0 ${vw} ${vh}`);
  root.setAttribute("width", String(w));
  root.setAttribute("height", String(h));
  return new XMLSerializer().serializeToString(root);
}

export async function graphPngBlob(gd: HTMLElement, s: ExportPrefs, scheme?: SchemeId,
  j?: JournalExport): Promise<Blob> {
  const g = geometry(gd, s);
  const fig = exportFigure(gd as PlotDiv, lookFor({ ...s, format: "png" }, scheme, j));
  const url = await figureToRaster(fig, "png", g.layoutW, g.layoutH, g.k * scaleFor(s.dpi));
  return new Blob([withPngDpi(await dataUrlToBytes(url), s.dpi)], { type: "image/png" });
}

/** The graph as a file in `s.format`. `recipe` (P-112) is added to an
 *  SVG, PNG or PDF after the figure is drawn (export/recipe.ts). */
export async function graphBlob(gd: HTMLElement, s: ExportPrefs, scheme?: SchemeId,
  j?: JournalExport, recipe?: string): Promise<Blob> {
  const g = geometry(gd, s);
  switch (s.format) {
    case "svg": {
      const svg = await graphSvg(gd, s, scheme, j);
      return new Blob([recipe === undefined ? svg : svgWithRecipe(svg, recipe)], { type: MIME.svg });
    }
    case "pdf":
      return svgPagesToPdf([{ svg: await graphSvg(gd, s, scheme, j), width: s.width, height: s.height }],
        recipe);
    case "png": {
      const png = await graphPngBlob(gd, s, scheme, j);
      if (recipe === undefined) return png;
      return new Blob([pngWithRecipe(new Uint8Array(await png.arrayBuffer()), recipe)], { type: "image/png" });
    }
    case "tiff": {
      // No browser encodes TIFF: render a PNG at the requested resolution,
      // read the pixels back and write the TIFF container ourselves.
      const fig = exportFigure(gd as PlotDiv, lookFor(s, scheme, j));
      const url = await figureToRaster(fig, "png", g.layoutW, g.layoutH, g.k * scaleFor(s.dpi));
      return encodeTiff(await pngPixels(url), s.dpi, j?.tiff ?? "deflate");
    }
    case "jpeg":
    case "webp": {
      const fig = exportFigure(gd as PlotDiv, lookFor(s, scheme, j));
      const url = await figureToRaster(fig, s.format, g.layoutW, g.layoutH, g.k * scaleFor(s.dpi));
      return new Blob([await dataUrlToBytes(url)], { type: MIME[s.format] });
    }
  }
}
