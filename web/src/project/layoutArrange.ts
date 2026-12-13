// Arranging layout items: stacking order (items draw in list order, the
// last on top), aligning edges or centres, and distributing with equal
// gaps (the outer two stay put, as in presentation and drawing programs).
// With one item, alignment is to the page margins. Also lines up graphs'
// plot areas (below). Pure.
import { PX_PER_MM } from "./layout.ts";
import type { LayoutItem, LayoutRect } from "./types.ts";

export type ZOp = "front" | "forward" | "backward" | "back";
export type AlignEdge = "left" | "hcenter" | "right" | "top" | "vmiddle" | "bottom";

/** The items in a new stacking order; selected items keep their order
 *  among themselves. */
export function reorderItems(items: LayoutItem[], ids: string[], op: ZOp): LayoutItem[] {
  const sel = new Set(ids);
  if (!items.some((i) => sel.has(i.id))) return items;
  if (op === "front") return [...items.filter((i) => !sel.has(i.id)), ...items.filter((i) => sel.has(i.id))];
  if (op === "back") return [...items.filter((i) => sel.has(i.id)), ...items.filter((i) => !sel.has(i.id))];
  const out = [...items];
  if (op === "forward") {
    for (let k = out.length - 2; k >= 0; k--) {
      if (sel.has(out[k].id) && !sel.has(out[k + 1].id)) [out[k], out[k + 1]] = [out[k + 1], out[k]];
    }
  } else {
    for (let k = 1; k < out.length; k++) {
      if (sel.has(out[k].id) && !sel.has(out[k - 1].id)) [out[k], out[k - 1]] = [out[k - 1], out[k]];
    }
  }
  return out;
}

const bounds = (rs: LayoutRect[]): LayoutRect => {
  const x0 = Math.min(...rs.map((r) => r.x)), y0 = Math.min(...rs.map((r) => r.y));
  const x1 = Math.max(...rs.map((r) => r.x + r.w)), y1 = Math.max(...rs.map((r) => r.y + r.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
};

/** Align the selected items to the edges / centre of the selection (2+
 *  items) or of `page` (the page's content area; one item). */
export function alignItems(items: LayoutItem[], ids: string[], edge: AlignEdge, page: LayoutRect): LayoutItem[] {
  const sel = items.filter((i) => ids.includes(i.id));
  if (!sel.length) return items;
  const b = sel.length > 1 ? bounds(sel) : page;
  return items.map((it) => {
    if (!ids.includes(it.id)) return it;
    switch (edge) {
      case "left": return { ...it, x: b.x };
      case "right": return { ...it, x: b.x + b.w - it.w };
      case "hcenter": return { ...it, x: b.x + (b.w - it.w) / 2 };
      case "top": return { ...it, y: b.y };
      case "bottom": return { ...it, y: b.y + b.h - it.h };
      default: return { ...it, y: b.y + (b.h - it.h) / 2 };
    }
  });
}

/** Equal gaps between 3+ selected items across ("h") or down ("v"); the
 *  first and last (by position) stay where they are. */
export function distributeItems(items: LayoutItem[], ids: string[], axis: "h" | "v"): LayoutItem[] {
  const sel = items.filter((i) => ids.includes(i.id));
  if (sel.length < 3) return items;
  const pos = (r: LayoutRect) => (axis === "h" ? r.x : r.y);
  const size = (r: LayoutRect) => (axis === "h" ? r.w : r.h);
  const sorted = [...sel].sort((a, b) => pos(a) - pos(b) || a.id.localeCompare(b.id));
  const first = sorted[0], last = sorted[sorted.length - 1];
  const span = pos(last) + size(last) - pos(first);
  const gap = (span - sorted.reduce((a, r) => a + size(r), 0)) / (sorted.length - 1);
  const at = new Map<string, number>();
  let p = pos(first);
  for (const r of sorted) { at.set(r.id, p); p += size(r) + gap; }
  return items.map((it) => (at.has(it.id) ? { ...it, [axis === "h" ? "x" : "y"]: at.get(it.id)! } : it));
}

// Plot areas (P-110). Graphs stacked in a column get the same left and
// right plot-area edges (their Y axis lines coincide and their X axes have
// one length), graphs side by side in a row the same top and bottom edges.
// Only the graph boxes move: each new box lies inside the old one, so
// nothing new overlaps and nothing leaves the page, and every graph still
// exports exactly as it draws on its own. The caller measures each panel's
// plot area at its exported size (layout/pageExport.ts panelPlotArea) and
// repeats until the edges hold (layout/useAlignPlots.ts).

/** A panel's margins around its plot area, in page px at its box's size. */
export interface Margins { l: number; r: number; t: number; b: number }

export type Placed = LayoutRect & { id: string };

/** The smallest plot area an alignment may leave, in px. */
export const MIN_PLOT_PX = 24;

const overlap = (a0: number, a1: number, b0: number, b1: number) =>
  Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));

function groupsOf(items: Placed[], linked: (a: Placed, b: Placed) => boolean): string[][] {
  const parent = new Map(items.map((i) => [i.id, i.id]));
  const find = (id: string): string => {
    const p = parent.get(id)!;
    return p === id ? id : find(p);
  };
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      if (linked(items[i], items[j])) parent.set(find(items[i].id), find(items[j].id));
    }
  }
  const out = new Map<string, string[]>();
  for (const it of items) {
    const root = find(it.id);
    out.set(root, [...(out.get(root) ?? []), it.id]);
  }
  return [...out.values()].filter((g) => g.length > 1);
}

/** The graphs "Align plot areas" works on: the selected ones when two or
 *  more graphs are selected, otherwise every graph on the page (as one
 *  selected item aligns to the page). */
export function plotAlignScope<T extends { id: string }>(graphs: T[], selected: string[]): T[] {
  const sel = graphs.filter((g) => selected.includes(g.id));
  return sel.length > 1 ? sel : graphs;
}

/**
 * Columns and rows of graph boxes. Two boxes share a column when they do
 * not overlap vertically and each covers at least half the width of the
 * narrower; a row likewise across. Chains join (A over B over C is one
 * column).
 */
export function alignGroups(items: Placed[]): { columns: string[][]; rows: string[][] } {
  return {
    columns: groupsOf(items, (a, b) => overlap(a.y, a.y + a.h, b.y, b.y + b.h) === 0
      && overlap(a.x, a.x + a.w, b.x, b.x + b.w) >= 0.5 * Math.min(a.w, b.w)),
    rows: groupsOf(items, (a, b) => overlap(a.x, a.x + a.w, b.x, b.x + b.w) === 0
      && overlap(a.y, a.y + a.h, b.y, b.y + b.h) >= 0.5 * Math.min(a.h, b.h)),
  };
}

/**
 * The boxes that align the plot areas, from the original boxes and the
 * margins measured (at the sizes last tried). In a column the left edge
 * goes to the rightmost plot-area left edge and the right edge to the
 * leftmost plot-area right edge; a row does the same top and bottom.
 * A group whose plot areas would be left narrower than MIN_PLOT_PX keeps
 * its boxes (the panels hardly overlap: nothing to align).
 */
export function alignedRects(base: Placed[], margins: Map<string, Margins>,
  groups: { columns: string[][]; rows: string[][] }): Map<string, LayoutRect> {
  const K = PX_PER_MM;
  const byId = new Map(base.map((b) => [b.id, b]));
  const out = new Map(base.map((b) => [b.id, { x: b.x, y: b.y, w: b.w, h: b.h }]));
  const fit = (ids: string[], axis: "x" | "y") => {
    const list = ids.map((id) => ({ r: byId.get(id)!, m: margins.get(id) })).filter((p) => p.m);
    if (list.length < 2) return;
    const pos = axis === "x" ? "x" : "y";
    const len = axis === "x" ? "w" : "h";
    const lo = (m: Margins) => (axis === "x" ? m.l : m.t);
    const hi = (m: Margins) => (axis === "x" ? m.r : m.b);
    const start = Math.max(...list.map(({ r, m }) => r[pos] * K + lo(m!)));
    const end = Math.min(...list.map(({ r, m }) => (r[pos] + r[len]) * K - hi(m!)));
    if (end - start < MIN_PLOT_PX) return;
    for (const { r, m } of list) {
      const at = (start - lo(m!)) / K;
      const o = out.get(r.id)!;
      out.set(r.id, { ...o, [pos]: at, [len]: (end + hi(m!)) / K - at });
    }
  };
  for (const c of groups.columns) fit(c, "x");
  for (const r of groups.rows) fit(r, "y");
  return out;
}

/** How far apart the plot-area edges of each group still are, in px (the
 *  largest gap over every edge of every group). */
export function edgeSpread(rects: Map<string, LayoutRect>, margins: Map<string, Margins>,
  groups: { columns: string[][]; rows: string[][] }): number {
  const K = PX_PER_MM;
  let worst = 0;
  const spread = (vals: number[]) => (vals.length > 1 ? Math.max(...vals) - Math.min(...vals) : 0);
  const edges = (ids: string[], f: (r: LayoutRect, m: Margins) => number) =>
    spread(ids.filter((id) => rects.has(id) && margins.has(id))
      .map((id) => f(rects.get(id)!, margins.get(id)!)));
  for (const c of groups.columns) {
    worst = Math.max(worst, edges(c, (r, m) => r.x * K + m.l), edges(c, (r, m) => (r.x + r.w) * K - m.r));
  }
  for (const g of groups.rows) {
    worst = Math.max(worst, edges(g, (r, m) => r.y * K + m.t), edges(g, (r, m) => (r.y + r.h) * K - m.b));
  }
  return worst;
}

/** A shared Y range for graphs in one row: the union of their drawn
 *  ranges, when every one has the same kind of Y axis ("linear" or
 *  "log", Plotly's range in log10 units for "log"). Null when the kinds
 *  differ, a range is missing or an axis runs downwards. Values come back
 *  in data units. */
export function sharedRange(axes: { type: string; range: [number, number] | null }[]):
  { min: number; max: number } | null {
  if (axes.length < 2 || axes.some((a) => !a.range || !(a.range[1] > a.range[0])
    || !(a.type === "linear" || a.type === "log"))) {
    return null;
  }
  if (new Set(axes.map((a) => a.type)).size > 1) return null;
  const lo = Math.min(...axes.map((a) => Math.min(...a.range!)));
  const hi = Math.max(...axes.map((a) => Math.max(...a.range!)));
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || !(hi > lo)) return null;
  return axes[0].type === "log" ? { min: 10 ** lo, max: 10 ** hi } : { min: lo, max: hi };
}
