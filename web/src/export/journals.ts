// Journal figure presets (P-108). Each number comes from the journal's
// author guidelines, with the page and the guideline's own words, in
// journals.json (read on the date it gives); a number a guideline does
// not state is null and nothing is enforced for it. Choosing a journal
// sets the export's width, height (kept under the maximum), format and
// resolution, and at export time sets the figure's text in the journal's
// font, held between its smallest and largest size, and TIFF compression
// as asked. The graph on screen never changes. The choice is kept per
// browser (like the size unit), not in the project file. Pure, apart
// from the guarded storage helpers.
import data from "./journals.json" with { type: "json" };
import type { ExportFormat, ExportPrefs, PanelLetters } from "../project/types.ts";
import type { FontFamily } from "../graph/format.ts";
import type { TiffCompression } from "../lib/tiff.ts";
import { mmToPx } from "./settings.ts";
import { fontStack } from "../graph/apply.ts";

export interface Sourced<T> {
  value: T | null;
  source?: string;
  quote?: string;
  note?: string;
}

export interface JournalColumn {
  id: string;
  label: string;
  widthMm: number;
  source: string;
  quote: string;
}

export interface Journal {
  id: string;
  name: string;
  columns: JournalColumn[];
  maxHeightMm: Sourced<number>;
  font: Sourced<FontFamily> & { label?: string };
  minPt: Sourced<number>;
  maxPt: Sourced<number>;
  lineWeightPt: Sourced<number>;
  panelLetters: Sourced<{ case: "lower" | "upper"; bold: boolean; sizePt: number }>;
  format: Sourced<ExportFormat>;
  dpi: Sourced<number>;
  tiffCompression: Sourced<TiffCompression>;
}

export const JOURNALS_FETCHED: string = data.fetched;
export const JOURNALS_NOTE: string = data.note;
export const JOURNALS = data.journals as Journal[];

export interface JournalChoice { journal: string; column: string }

export function findJournal(c: JournalChoice | null):
  { journal: Journal; column: JournalColumn } | null {
  const journal = JOURNALS.find((j) => j.id === c?.journal);
  const column = journal?.columns.find((k) => k.id === c?.column);
  return journal && column ? { journal, column } : null;
}

/** "Nature, single column" */
export const choiceLabel = (j: Journal, c: JournalColumn) => `${j.name}, ${c.label}`;

/** The export settings a journal sets: its column width, the current
 *  aspect ratio kept unless the height would pass the journal's maximum,
 *  its format and resolution; laid out at that size (sizes in pt print at
 *  that size). */
export function journalPrefs(s: ExportPrefs, j: Journal, c: JournalColumn): ExportPrefs {
  const width = mmToPx(c.widthMm);
  let height = width * (s.height / Math.max(s.width, 1));
  if (j.maxHeightMm.value !== null) height = Math.min(height, mmToPx(j.maxHeightMm.value));
  return { ...s, width, height, unit: "mm", scaleText: false,
    format: j.format.value ?? s.format, dpi: j.dpi.value ?? s.dpi };
}

/** What an export applies to the figure's text: a font stack and the
 *  smallest and largest size, in CSS px (1 pt = 96/72 px). */
export interface TextRule { family?: FontFamily; minPx?: number; maxPx?: number }

export function textRule(j: Journal): TextRule {
  const px = (pt: number | null) => (pt === null ? undefined : pt * 96 / 72);
  return { family: j.font.value ?? undefined, minPx: px(j.minPt.value), maxPx: px(j.maxPt.value) };
}

/** A text size held inside the rule's range. */
export function fitSize(px: number, r: TextRule): number {
  let v = px;
  if (r.maxPx !== undefined) v = Math.min(v, r.maxPx);
  if (r.minPx !== undefined) v = Math.max(v, r.minPx);
  return v;
}

/** Panel letters as the journal asks for them (layout page setup), or
 *  null when its guidelines say nothing. */
export function journalLetters(j: Journal, current: PanelLetters): PanelLetters | null {
  const l = j.panelLetters.value;
  if (!l) return null;
  return { ...current, show: true, style: l.case, bold: l.bold, fontSize: l.sizePt,
    format: "plain", font: "sans" };
}

/** One line for the export panel: what the preset sets. */
export function journalSummary(j: Journal, c: JournalColumn): string {
  const parts = [`${c.widthMm} mm wide`];
  if (j.maxHeightMm.value !== null) parts.push(`at most ${j.maxHeightMm.value} mm high`);
  if (j.minPt.value !== null && j.maxPt.value !== null) {
    parts.push(`text ${j.minPt.value} to ${j.maxPt.value} pt${j.font.label ? ` in ${j.font.label}` : ""}`);
  }
  if (j.format.value) parts.push(j.format.value.toUpperCase());
  if (j.dpi.value !== null) parts.push(`${j.dpi.value} dpi`);
  if (j.tiffCompression.value === "lzw") parts.push("TIFF with LZW");
  return parts.join(", ");
}

const KEY = "opendose-export-journal";

export function readJournalChoice(): JournalChoice | null {
  try {
    const raw = globalThis.localStorage?.getItem(KEY);
    const c = raw ? JSON.parse(raw) as JournalChoice : null;
    return findJournal(c) ? { journal: c!.journal, column: c!.column } : null;
  } catch {
    return null;
  }
}

export function writeJournalChoice(c: JournalChoice | null): void {
  try {
    if (c) globalThis.localStorage?.setItem(KEY, JSON.stringify(c));
    else globalThis.localStorage?.removeItem(KEY);
  } catch { /* private mode */ }
}

// ------------------------------------------------- the figure's text

/* eslint-disable @typescript-eslint/no-explicit-any */
type Obj = Record<string, any>;

/**
 * A figure's layout and traces with the rule applied to every text: the
 * font family, and each size held in range, read from the drawn figure
 * (`full` and `fullData`, Plotly's _fullLayout and _fullData, which hold
 * the sizes it was drawn with where the layout leaves them to defaults).
 * Super- and subscripts stay at 70 % of their label.
 */
export function applyTextRule(data: Obj[], layout: Obj, full: Obj, fullData: Obj[], r: TextRule):
  { data: Obj[]; layout: Obj } {
  const family = r.family ? fontStack(r.family) : undefined;
  const font = (own: Obj | undefined, drawn: Obj | undefined): Obj => {
    const out: Obj = { ...(own ?? {}) };
    if (family) out.family = family;
    const size = typeof drawn?.size === "number" ? drawn.size : own?.size;
    if (typeof size === "number") out.size = fitSize(size, r);
    return out;
  };
  const lay: Obj = { ...layout, font: font(layout.font, full.font) };
  for (const k of Object.keys(full)) {
    if (!/^[xy]axis\d*$/.test(k) || !full[k] || typeof full[k] !== "object") continue;
    const ax: Obj = { ...(layout[k] ?? {}) };
    ax.tickfont = font(ax.tickfont, full[k].tickfont);
    if (full[k].title?.text) {
      const t = typeof ax.title === "string" ? { text: ax.title } : { ...(ax.title ?? {}) };
      ax.title = { ...t, font: font(t.font, full[k].title.font) };
    }
    lay[k] = ax;
  }
  if (full.legend) {
    lay.legend = { ...(layout.legend ?? {}), font: font(layout.legend?.font, full.legend.font) };
  }
  if (layout.title && full.title) {
    const t = typeof layout.title === "string" ? { text: layout.title } : layout.title;
    lay.title = { ...t, font: font(t.font, full.title.font) };
  }
  if (Array.isArray(layout.annotations)) {
    const drawn: Obj[] = Array.isArray(full.annotations) ? full.annotations : [];
    lay.annotations = layout.annotations.map((a: Obj, i: number) =>
      ({ ...a, font: font(a.font, (drawn.find((d) => d._index === i) ?? drawn[i])?.font) }));
  }
  const out = data.map((t, i) => {
    const d = fullData.find((f) => f.index === i) ?? fullData[i];
    return d?.textfont && (t.text !== undefined || t.texttemplate !== undefined)
      ? { ...t, textfont: font(t.textfont, d.textfont) } : t;
  });
  return { data: out, layout: lay };
}
