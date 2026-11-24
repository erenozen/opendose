// Align plot areas in a layout (P-110): graphs stacked in a column get the
// same left and right plot-area edges (their Y axis lines coincide and
// their X axes have one length), graphs side by side in a row the same top
// and bottom edges. Only the graph boxes move: each new box lies inside
// the old one, so nothing new overlaps and nothing leaves the page, and
// every graph still exports exactly as it draws on its own. Pure: the
// caller measures each panel's plot area at its exported size
// (pageExport.ts panelPlotArea) and repeats until the edges hold.
import { PX_PER_MM } from "../project/layout.ts";
import type { LayoutRect } from "../project/types.ts";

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
