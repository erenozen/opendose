// A figure in the project's decimal mark and thousands style (P-80):
// Plotly's own number formatting (ticks, hover values) through its
// `separators` attribute, and every label OpenDose wrote as text (tick
// text, annotations such as P values and IC50 labels, legend names,
// titles) through lib/numberStyle.ts. Only separators change. The
// default style returns the same objects, so pinned figures and exports
// stay byte for byte as they were (ruling 10). Pure.
import { isDefaultStyle, localizeText, plotlySeparators, type NumberStyle } from "../lib/numberStyle.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Obj = Record<string, any>;

function textOf(v: unknown, style: NumberStyle): unknown {
  if (typeof v === "string") return localizeText(v, style);
  if (typeof v === "number" && Number.isFinite(v)) return localizeText(String(v), style);
  return v;
}

/** Strings (or arrays of them) localized; numbers and anything else are
 *  left for Plotly to format with `separators`. */
function strings(v: unknown, style: NumberStyle): unknown {
  if (typeof v === "string") return localizeText(v, style);
  return Array.isArray(v) ? v.map((x) => (typeof x === "string" ? localizeText(x, style) : x)) : v;
}

function title(t: unknown, style: NumberStyle): unknown {
  if (typeof t === "string") return localizeText(t, style);
  if (t && typeof t === "object" && typeof (t as Obj).text === "string") {
    return { ...(t as Obj), text: localizeText((t as Obj).text, style) };
  }
  return t;
}

function axis(a: Obj, style: NumberStyle): Obj {
  const out: Obj = { ...a };
  if (Array.isArray(a.ticktext)) out.ticktext = a.ticktext.map((x: unknown) => textOf(x, style));
  if (a.title !== undefined) out.title = title(a.title, style);
  return out;
}

export function localizeFigure<T extends Obj, L extends Obj>(traces: T[], layout: L,
  style: NumberStyle): { traces: T[]; layout: L } {
  if (isDefaultStyle(style)) return { traces, layout };
  const lay: Obj = { ...layout, separators: plotlySeparators(style) };
  for (const k of Object.keys(lay)) {
    if (/^[xy]axis\d*$/.test(k) && lay[k] && typeof lay[k] === "object") lay[k] = axis(lay[k], style);
  }
  if (lay.title !== undefined) lay.title = title(lay.title, style);
  if (Array.isArray(lay.annotations)) {
    lay.annotations = lay.annotations.map((a: Obj) => (a && typeof a.text === "string"
      ? { ...a, text: localizeText(a.text, style) } : a));
  }
  if (lay.legend?.title !== undefined) lay.legend = { ...lay.legend, title: title(lay.legend.title, style) };
  const tr = traces.map((t) => {
    const o: Obj = { ...t };
    if (typeof t.name === "string") o.name = localizeText(t.name, style);
    // hover and point labels written as text
    if (t.text !== undefined) o.text = strings(t.text, style);
    if (t.hovertext !== undefined) o.hovertext = strings(t.hovertext, style);
    if (t.legendgrouptitle?.text !== undefined) o.legendgrouptitle = title(t.legendgrouptitle, style);
    return o as T;
  });
  return { traces: tr, layout: lay as L };
}
