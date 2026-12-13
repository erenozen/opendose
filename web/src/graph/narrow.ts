// A graph on a phone-width card. On screen only: the figure a file holds
// is the one the graph's settings describe, so every change made here is
// recorded on the plot div and export/figure.ts puts the figure's own
// values back before it draws a file. Pure.
import type { GraphFormat } from "./format.ts";
import type { Layout } from "./apply.ts";

/** Widest plot (CSS px) laid out for a phone. components/plotCard.css
 *  gives the mode bar a band above the figure at the same card width. */
export const NARROW_PLOT = 560;

/** On a narrow plot, a legend Plotly would put at the right goes in one
 *  row above the plot, so the plot keeps the card's width and its labels
 *  room. Null when nothing moves: the legend is hidden, already
 *  horizontal, or placed in Format graph (the user's choice stands).
 *  `figure` holds the values the export puts back. */
export function legendAbove(layout: Layout, format: GraphFormat):
  { screen: Partial<Layout>; figure: Partial<Layout> } | null {
  const lg = format.legend;
  if (layout.showlegend === false || lg?.show === "hide" || lg?.position
    || (lg?.orientation && lg.orientation !== "auto")) return null;
  const own = (layout.legend ?? {}) as Record<string, unknown>;
  if (own.orientation === "h") return null;
  return {
    screen: { legend: { ...own, orientation: "h", x: 0, xanchor: "left", y: 1.02, yanchor: "bottom" } },
    figure: { legend: layout.legend },
  };
}
