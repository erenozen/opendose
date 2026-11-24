// A lab house style (P-109): the fonts, text sizes, line widths, axis
// frame and palette of a graph, saved under a name in this browser (and in
// the lab kit), and applied to any graph of any kind as one explicit,
// undoable edit. Applying sets exactly what the style holds and clears
// what it leaves automatic, so two graphs with the same style export with
// the same fonts and widths. The classic theme stays the default look of
// a new graph (ruling 10): a style only acts when it is applied. Pure,
// apart from the guarded storage helpers.
import { isSchemeId, type SchemeId } from "../lib/palette.ts";
import {
  datasetFmt, normalizeFormat, withDatasetFormat, withField, type AxisFormat, type FontFormat,
  type GraphFormat,
} from "./format.ts";

export interface FigureStyle {
  id: string;
  name: string;
  savedAt: number;
  /** "classic", or absent for the app's default look. */
  theme?: "classic";
  font?: FontFormat;
  frame?: GraphFormat["frame"];
  /** X and Y axis lines and their ticks, px (1 pt = 4/3 px). */
  axisLineWidth?: number;
  ticks?: AxisFormat["ticks"];
  tickLen?: number;
  /** Every data set: fitted / connecting lines, error bars, borders, markers (px). */
  lineWidth?: number;
  errorWidth?: number;
  borderWidth?: number;
  symbolSize?: number;
  /** The colour scheme; absent = each graph keeps its own. */
  scheme?: SchemeId;
}

type Raw = Record<string, unknown>;
const num = (v: unknown, lo: number, hi: number) =>
  (typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? v : undefined);

function compact<T extends object>(o: T): T {
  const out: Raw = {};
  for (const [k, v] of Object.entries(o)) if (v !== undefined) out[k] = v;
  return out as T;
}

/** A stored or imported style, validated; null when it is not one. */
export function normalizeStyle(raw: unknown): FigureStyle | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Raw;
  const name = typeof r.name === "string" ? r.name.trim().slice(0, 80) : "";
  if (!name) return null;
  // the format's own validation for the parts that are format fields
  const f = normalizeFormat({ theme: r.theme, font: r.font, frame: r.frame,
    y: { ticks: r.ticks, tickLen: r.tickLen, lineWidth: r.axisLineWidth },
    datasets: { 0: { lineWidth: r.lineWidth, errorWidth: r.errorWidth, borderWidth: r.borderWidth,
      size: r.symbolSize } } });
  const d = datasetFmt(f, 0);
  return compact({
    id: typeof r.id === "string" && r.id ? r.id.slice(0, 60) : `style-${name}`,
    name,
    savedAt: num(r.savedAt, 0, 1e15) ?? 0,
    theme: f.theme === "classic" ? "classic" as const : undefined,
    font: f.font,
    frame: f.frame,
    axisLineWidth: f.y?.lineWidth,
    ticks: f.y?.ticks,
    tickLen: f.y?.tickLen,
    lineWidth: d.lineWidth,
    errorWidth: d.errorWidth,
    borderWidth: d.borderWidth,
    symbolSize: d.size,
    scheme: isSchemeId(r.scheme) ? r.scheme : undefined,
  });
}

type DatasetSize = "lineWidth" | "errorWidth" | "borderWidth" | "size";

/** The first data set's own value of a size, in data set order. */
function firstSet(f: GraphFormat, n: number, key: DatasetSize): number | undefined {
  for (let i = 0; i < n; i++) {
    const v = datasetFmt(f, i)[key];
    if (typeof v === "number") return v;
  }
  return undefined;
}

/** A style read from one graph: what its format sets, and its scheme. */
export function styleFromGraph(name: string, f: GraphFormat, scheme: SchemeId, datasets: number,
  now = Date.now()): FigureStyle {
  const n = Math.max(1, datasets);
  return compact({
    id: `style-${now.toString(36)}`,
    name: name.trim(),
    savedAt: now,
    theme: f.theme === "classic" ? "classic" as const : undefined,
    font: f.font && Object.keys(f.font).length ? { ...f.font } : undefined,
    frame: f.frame && f.frame !== "auto" ? f.frame : undefined,
    axisLineWidth: f.y?.lineWidth ?? f.x?.lineWidth,
    ticks: f.y?.ticks ?? f.x?.ticks,
    tickLen: f.y?.tickLen ?? f.x?.tickLen,
    lineWidth: firstSet(f, n, "lineWidth"),
    errorWidth: firstSet(f, n, "errorWidth"),
    borderWidth: firstSet(f, n, "borderWidth"),
    symbolSize: firstSet(f, n, "size"),
    scheme,
  });
}

/** An axis with the style's line and ticks; undefined when nothing is left. */
function styledAxis(a: AxisFormat | undefined, s: FigureStyle): AxisFormat | undefined {
  const out: Raw = { ...(a ?? {}), lineWidth: s.axisLineWidth, ticks: s.ticks, tickLen: s.tickLen };
  const c = compact(out);
  return Object.keys(c).length ? c as AxisFormat : undefined;
}

/**
 * A graph's format and scheme with a style applied: theme, fonts, frame,
 * the X, Y and right axes' lines and ticks, and every data set's line,
 * error-bar, border and marker sizes become the style's (cleared where
 * the style leaves them automatic); colours, titles, ranges and
 * everything else stay. The scheme changes only when the style has one.
 */
export function applyStyle(f: GraphFormat, scheme: SchemeId, s: FigureStyle, datasets: number):
  { format: GraphFormat; scheme: SchemeId } {
  let out = withField(f, "theme", s.theme);
  out = withField(out, "font", s.font ? { ...s.font } : undefined);
  out = withField(out, "frame", s.frame);
  for (const k of ["x", "y", "y2"] as const) {
    if (k === "y2" && !f.y2) continue;
    out = withField(out, k, styledAxis(out[k], s));
  }
  const all = Array.from({ length: Math.max(0, datasets) }, (_, i) => i);
  if (all.length) {
    out = withDatasetFormat(out, all, { lineWidth: s.lineWidth, errorWidth: s.errorWidth,
      borderWidth: s.borderWidth, size: s.symbolSize });
  }
  return { format: normalizeFormat(out), scheme: s.scheme ?? scheme };
}

/** One line saying what a style sets ("Arial 7 pt, axis lines 1 pt, …"). */
export function describeStyle(s: FigureStyle): string {
  const pt = (px: number) => `${Number((px * 72 / 96).toFixed(2))} pt`;
  const parts: string[] = [];
  if (s.theme === "classic") parts.push("classic theme");
  const fam = s.font?.family;
  const size = s.font?.size;
  if (fam || size !== undefined) {
    parts.push([fam ? FAMILY_LABEL[fam] : "", size !== undefined ? pt(size) : ""].filter(Boolean).join(" "));
  }
  if (s.axisLineWidth !== undefined) parts.push(`axis lines ${pt(s.axisLineWidth)}`);
  if (s.lineWidth !== undefined) parts.push(`data lines ${pt(s.lineWidth)}`);
  if (s.errorWidth !== undefined) parts.push(`error bars ${pt(s.errorWidth)}`);
  if (s.frame) parts.push(`${s.frame} frame`);
  if (s.scheme) parts.push(`${s.scheme} colours`);
  return parts.join(", ") || "the automatic look";
}

const FAMILY_LABEL: Record<NonNullable<FontFormat["family"]>, string> = {
  inter: "Inter", system: "System font", arial: "Arial", serif: "Serif", mono: "Monospace",
};

// ------------------------------------------------------------- storage

const KEY = "opendose-figure-styles";

export function loadStyles(): FigureStyle[] {
  try {
    const raw = JSON.parse(globalThis.localStorage?.getItem(KEY) ?? "[]");
    return Array.isArray(raw) ? raw.map(normalizeStyle).filter((s): s is FigureStyle => !!s) : [];
  } catch {
    return [];
  }
}

/** Store the list; false when the browser refuses. */
export function storeStyles(list: FigureStyle[]): boolean {
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify(list));
    if (typeof window !== "undefined") window.dispatchEvent(new Event(KEY));
    return true;
  } catch {
    return false;
  }
}

/** Run `fn` whenever the saved styles change (in this tab). */
export function onStylesChange(fn: () => void): () => void {
  window.addEventListener(KEY, fn);
  return () => window.removeEventListener(KEY, fn);
}
