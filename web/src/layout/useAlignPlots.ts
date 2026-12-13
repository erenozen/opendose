// "Align plot areas" of the layout inspector's arrange tools (P-110):
// measure each graph panel's plot area as the page exports it, move and
// narrow the boxes of each column and row until the edges coincide
// (project/layoutArrange.ts), and save the boxes as one edit. It works on
// the selected graphs when two or more are selected, otherwise on every
// graph on the page. With "Same Y range in each row" the graphs of a row
// first get the union of their Y ranges (Format axes minimum and maximum,
// its own undo step), since new tick labels move the edges.
import { useState, type RefObject } from "react";
import { notify } from "../components/ui";
import { waitForPlot } from "../export/figure";
import { readFormat, withField, type GraphFormat } from "../graph";
import { updateSheet } from "../project/ops";
import type { ResolvedLayout } from "../project/layout";
import type { GraphSheet, LayoutItem, LayoutRect, Project, Sheet } from "../project/types";
import {
  alignedRects, alignGroups, edgeSpread, plotAlignScope, sharedRange, type Margins, type Placed,
} from "../project/layoutArrange";
import { panelPlotArea } from "./pageExport";

type GraphItem = Extract<LayoutItem, { kind: "graph" }>;
type Axis = { type?: string; range?: [number, number] };
type Gd = HTMLElement & { _fullLayout?: { yaxis?: Axis } };

/** Passes of measure and move: the margins settle in one or two. */
const PASSES = 6;
/** Plot-area edges this close (px) count as coinciding. */
const TOLERANCE_PX = 0.05;

const gdOf = (page: HTMLElement, id: string) => page.querySelector<HTMLElement>(
  `[data-item-id="${CSS.escape(id)}"] .layout-graph`);

/** Y scales the shared range can be written for: the drawn range of a
 *  linear or log 10 axis is in the same units as Format axes' limits. */
const shareable = (f: GraphFormat) => !f.y?.gap && (!f.y?.scale || f.y.scale === "linear"
  || f.y.scale === "log10");

export function useAlignPlots({ pageRef, layout, project, apply, edit, sheetId, selection }: {
  pageRef: RefObject<HTMLDivElement | null>;
  layout: ResolvedLayout;
  project: Project;
  apply: (fn: (p: Project) => Project, key?: string | null) => void;
  edit: (fn: (l: ResolvedLayout) => ResolvedLayout, key?: string | null) => void;
  sheetId: string;
  /** Ids of the selected layout items. */
  selection: string[];
}) {
  const [busy, setBusy] = useState(false);
  const onPage = layout.items.filter((i): i is GraphItem => i.kind === "graph" && !!i.graphId
    && project.sheets.some((s) => s.id === i.graphId && s.kind === "graph"));
  const graphs = plotAlignScope(onPage, selection);
  // the selection decides, even when it holds every graph on the page
  const scoped = onPage.filter((g) => selection.includes(g.id)).length > 1;
  const groups = alignGroups(graphs);
  const alignable = groups.columns.length + groups.rows.length > 0;

  /** Give each row of graphs the union of their Y ranges; resolves once
   *  they have redrawn with it. Returns how many graphs changed. */
  const shareY = async (page: HTMLElement): Promise<{ changed: number; skipped: number }> => {
    const edits = new Map<string, { min: number; max: number }>();
    let skipped = 0;
    for (const row of groups.rows) {
      const items = row.map((id) => graphs.find((g) => g.id === id)!);
      const sheets = items.map((it) => project.sheets.find((s) => s.id === it.graphId) as GraphSheet);
      const axes = await Promise.all(items.map(async (it) => {
        const host = gdOf(page, it.id);
        const gd = (host ? await waitForPlot(host, 5000) : null) as Gd | null;
        const y = gd?._fullLayout?.yaxis;
        return { type: y?.type ?? "", range: y?.range ? [y.range[0], y.range[1]] as [number, number] : null };
      }));
      const range = sheets.every((s) => shareable(readFormat(s.settings))) ? sharedRange(axes) : null;
      if (!range) { skipped += row.length; continue; }
      for (const s of sheets) edits.set(s.id, range);
    }
    if (!edits.size) return { changed: 0, skipped };
    apply((p) => {
      let next = p;
      for (const [id, r] of edits) {
        next = updateSheet<Sheet>(next, id, (s) => {
          if (s.kind !== "graph") return s;
          const f = readFormat(s.settings);
          return { ...s, settings: { ...s.settings, format: withField(f, "y", { ...f.y, ...r }) } };
        });
      }
      return next;
    }, `layout:${sheetId}:share-y`);
    // Wait for the panels to draw the new ranges before measuring them.
    const t0 = performance.now();
    for (const it of graphs) {
      const target = edits.get(it.graphId!);
      if (!target) continue;
      for (;;) {
        const gd = gdOf(page, it.id)?.querySelector(".plot") as Gd | null;
        const y = gd?._fullLayout?.yaxis;
        const lo = y?.type === "log" ? Math.log10(target.min) : target.min;
        if (y?.range && Math.abs(y.range[0] - lo) <= 1e-9 * Math.max(1, Math.abs(lo))) break;
        if (performance.now() - t0 > 8000) break;
        await new Promise((r) => requestAnimationFrame(r));
      }
    }
    return { changed: edits.size, skipped };
  };

  const run = async (sameY: boolean) => {
    const page = pageRef.current;
    if (!page || busy) return;
    if (!alignable) {
      notify(scoped ? "Nothing to align: the selected graphs are neither one above the other nor side by side."
        : "Nothing to align: place two graphs one above the other or side by side.", { tone: "info" });
      return;
    }
    setBusy(true);
    try {
      const shared = sameY ? await shareY(page) : null;
      const base: Placed[] = graphs.map((g) => ({ id: g.id, x: g.x, y: g.y, w: g.w, h: g.h }));
      let rects = new Map<string, LayoutRect>(base.map((b) => [b.id, b]));
      let spread = Infinity;
      for (let pass = 0; pass < PASSES; pass++) {
        const margins = new Map<string, Margins>();
        for (const g of graphs) {
          const m = await panelPlotArea(page, g, project, rects.get(g.id)!);
          if (m) margins.set(g.id, m);
        }
        spread = pass ? edgeSpread(rects, margins, groups) : Infinity;
        if (spread <= TOLERANCE_PX) break;
        rects = alignedRects(base, margins, groups);
      }
      edit((l) => ({ ...l, items: l.items.map((i) => {
        const r = rects.get(i.id);
        return r ? { ...i, ...r } as LayoutItem : i;
      }) }), `align-${Date.now()}`);
      const n = graphs.filter((g) => groups.columns.flat().includes(g.id)
        || groups.rows.flat().includes(g.id)).length;
      const notes = [
        shared?.changed ? `gave ${shared.changed} graphs one Y range per row` : "",
        shared?.skipped ? `left the Y range of ${shared.skipped} graphs as it was (a log 2, ln, probability or broken axis, or graphs of different scales in one row)` : "",
        spread > TOLERANCE_PX && Number.isFinite(spread)
          ? `the edges still differ by up to ${spread.toFixed(2)} px: run it again` : "",
      ].filter(Boolean);
      notify(`Aligned the plot areas of ${n} graphs${notes.length ? `; ${notes.join("; ")}` : ""}.`,
        { tone: spread > TOLERANCE_PX && Number.isFinite(spread) ? "info" : "success" });
    } catch (e) {
      notify(`Could not align the plot areas: ${String(e instanceof Error ? e.message : e).replace(/\.$/, "")}. `
        + "Try again once every graph shows on the page.", { tone: "error" });
    } finally {
      setBusy(false);
    }
  };

  return { busy, alignable, scoped, count: graphs.length, run };
}
