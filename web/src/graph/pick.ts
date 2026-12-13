// Click a graph element to format it (P-106): what a click on a drawn
// graph lands on, and where a dragged legend settles. Pure: the caller
// (PlotPicker.tsx) measures the Plotly div and passes plain numbers.
import {
  datasetFmt, withDatasetFormat, withField, type GraphFormat, type LegendPosition,
} from "./format.ts";

export type AxisKey = "x" | "y" | "y2";

/** What a click selects, in the words of the format dialogs. */
export type PickTarget =
  | { kind: "title" }
  | { kind: "axisTitle"; axis: AxisKey }
  | { kind: "axis"; axis: AxisKey }
  | { kind: "legend"; ds: number | null }
  | { kind: "dataset"; ds: number };

export interface Box { left: number; top: number; right: number; bottom: number }

/** The drawn graph in px from the Plotly div's top-left corner. */
export interface PlotGeometry {
  /** The plot area (inside the margins). */
  plot: Box;
  /** Bounding boxes of the titles that are drawn. */
  title?: Box | null;
  axisTitles?: Partial<Record<AxisKey, Box | null>>;
  legend?: Box | null;
  /** Which axes are drawn (a hidden axis is not a target). */
  axes: Partial<Record<AxisKey, boolean>>;
}

/** Slack around a title's box, in px: thin text is hard to hit exactly. */
const SLOP = 4;

const inside = (b: Box | null | undefined, x: number, y: number, pad = 0) =>
  !!b && x >= b.left - pad && x <= b.right + pad && y >= b.top - pad && y <= b.bottom + pad;

/**
 * What lies at (x, y): a title first (they can sit over a margin), then
 * the legend, then the axis bands beside the plot area: left of it the
 * left Y axis, under it the X axis, right of it the right Y axis. Inside
 * the plot area nothing (Plotly reports the data point clicked) and null
 * anywhere else.
 */
export function hitTest(g: PlotGeometry, x: number, y: number): PickTarget | null {
  if (inside(g.title, x, y, SLOP)) return { kind: "title" };
  for (const axis of ["x", "y", "y2"] as const) {
    if (inside(g.axisTitles?.[axis], x, y, SLOP)) return { kind: "axisTitle", axis };
  }
  if (inside(g.legend, x, y)) return { kind: "legend", ds: null };
  const p = g.plot;
  const alongY = y >= p.top && y <= p.bottom;
  const alongX = x >= p.left && x <= p.right;
  if (alongY && x < p.left && g.axes.y) return { kind: "axis", axis: "y" };
  if (alongX && y > p.bottom && g.axes.x) return { kind: "axis", axis: "x" };
  if (alongY && x > p.right && g.axes.y2) return { kind: "axis", axis: "y2" };
  return null;
}

/** Two picks are the same element (a double click edits it in place). */
export function samePick(a: PickTarget | null, b: PickTarget | null): boolean {
  return !!a && !!b && JSON.stringify(a) === JSON.stringify(b);
}

/** Targets a double click edits in place: titles and legend entries. */
export function editableInPlace(t: PickTarget): boolean {
  return t.kind === "title" || t.kind === "axisTitle" || (t.kind === "legend" && t.ds !== null);
}

/**
 * Where a legend dropped with its centre at (cx, cy) settles, in plot-area
 * fractions (0 to 1 inside the plot area, y up): beyond the right edge
 * "Outside right", above the top "Above the plot", below the bottom "Below
 * the plot", else the nearest inside corner. Format graph's Legend position
 * offers the same places, so a drag never stores a position the dialog
 * cannot show.
 */
export function snapLegend(cx: number, cy: number): Exclude<LegendPosition, "auto"> {
  if (cx > 1) return "right";
  if (cy > 1) return "top";
  if (cy < 0) return "bottom";
  const side = cx < 0.5 ? "left" : "right";
  return cy >= 0.5 ? `top-${side}` : `bottom-${side}`;
}

// ------------------------------------------------- editing titles in place

type Titles = { x: string; y: string };

/** What a title edited in place reads and writes: the same fields as the
 *  format dialogs (settings.titles for X and Y, the format for the rest). */
export interface PickTexts {
  format: GraphFormat;
  /** settings.titles ("" = automatic). */
  titles: Titles;
  /** The automatic titles of the graph kind. */
  auto: Titles;
  /** Data set names (index = key in format.datasets). */
  datasets: string[];
}

/** The text the box opens with (markup as stored), or null when the target
 *  has no text to edit in place. */
export function pickText(t: PickTarget, s: PickTexts): string | null {
  if (t.kind === "title") return s.format.title ?? null;
  if (t.kind === "axisTitle") {
    if (t.axis === "y2") return s.format.y2?.title ?? null;
    return s.titles[t.axis].trim() ? s.titles[t.axis] : s.auto[t.axis];
  }
  if (t.kind === "legend" && t.ds !== null && t.ds < s.datasets.length) {
    return datasetFmt(s.format, t.ds).legend ?? s.datasets[t.ds] ?? null;
  }
  return null;
}

/** The text box's accessible name. */
export function pickLabel(t: PickTarget, datasets: string[]): string {
  if (t.kind === "title") return "Graph title";
  if (t.kind === "axisTitle") {
    return t.axis === "x" ? "X axis title" : t.axis === "y" ? "Y axis title" : "Right Y axis title";
  }
  if (t.kind === "legend" && t.ds !== null) {
    return `Legend text of “${datasets[t.ds] || `Data set ${t.ds + 1}`}”`;
  }
  return "Text";
}

/** Save an edited text. Typing the automatic text (an axis's own title, a
 *  data set's name) or clearing it goes back to automatic; a cleared graph
 *  title removes the title. */
export function commitPick(t: PickTarget, text: string, s: PickTexts):
  { format: GraphFormat; titles?: Titles } {
  const blank = !text.trim();
  if (t.kind === "title") return { format: withField(s.format, "title", blank ? undefined : text) };
  if (t.kind === "axisTitle") {
    if (t.axis === "y2") {
      return { format: withField(s.format, "y2", { ...s.format.y2, title: blank ? undefined : text }) };
    }
    const own = blank || text === s.auto[t.axis] ? "" : text;
    return { format: s.format, titles: { ...s.titles, [t.axis]: own } };
  }
  if (t.kind === "legend" && t.ds !== null) {
    const own = blank || text === s.datasets[t.ds] ? undefined : text;
    return { format: withDatasetFormat(s.format, [t.ds], { legend: own }) };
  }
  return { format: s.format };
}
