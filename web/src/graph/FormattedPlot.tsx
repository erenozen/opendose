// A Plotly graph drawn through the format layer, for plot panels that
// build their traces and layout declaratively (useMemo) instead of
// driving Plotly from their own effect: it follows the container's size,
// applies the graph's format (applyFormat), enables annotation dragging
// (usePlotEdits) and purges Plotly on unmount.
import { useEffect, useRef, useState } from "react";
import type Plotly from "plotly.js-dist-min";
import { plotlyNow } from "../lib/plotly";
import { PlotStatus } from "./PlotStatus";
import { usePlotLoad } from "./usePlotLoad";
import { applyFormat, type FormatContext } from "./apply";
import { densify } from "./dense";
import { plotConfig } from "./edits";
import { EMPTY_FORMAT, type GraphFormat } from "./format";
import { legendAbove, NARROW_PLOT } from "./narrow";
import { usePlotEdits } from "./usePlotEdits";

export interface FormattedPlotProps {
  traces: Plotly.Data[];
  layout: Partial<Plotly.Layout>;
  /** The graph sheet's format (PlotProps.format). */
  format?: GraphFormat;
  /** Saves annotation drags (PlotProps.onFormatChange); absent = frozen. */
  onFormatChange?: (f: GraphFormat) => void;
  /** Everything applyFormat needs but the edit revision. Memoize it. */
  ctx: Omit<FormatContext, "editRevision">;
  /** Base name of Plotly's own "download plot" button. */
  filename: string;
  /** Accessible name of the graph. */
  label?: string;
  /** Ctrl/Cmd+wheel zoom (off for pie charts and heat maps; a plain
   *  wheel always scrolls the page, graph/plotInput.ts). */
  scrollZoom?: boolean;
  /** Called after every draw and resize (e.g. to measure the plot area). */
  onDrawn?: (div: HTMLDivElement) => void;
  /** On a phone-width graph card, a legend at the right goes above the
   *  plot (graph/narrow.ts legendAbove); files keep it where it was. */
  narrowLegend?: boolean;
}

/** The plot div with the layout values a narrow screen replaced, which
 *  export/figure.ts puts back. */
type ScreenDiv = HTMLDivElement & { _odScreenOnly?: Record<string, unknown> };

/** A graph card's plot at phone width (not a layout's panel, whose page
 *  shows what it exports). */
const isNarrow = (div: HTMLDivElement) => !!div.closest(".plot-card") && div.clientWidth <= NARROW_PLOT;

export default function FormattedPlot({
  traces, layout, format = EMPTY_FORMAT, onFormatChange, ctx, filename, label,
  scrollZoom = true, onDrawn, narrowLegend = false,
}: FormattedPlotProps) {
  const el = useRef<HTMLDivElement>(null);
  const [narrow, setNarrow] = useState(false);
  const drawnRef = useRef(onDrawn);
  useEffect(() => { drawnRef.current = onDrawn; }, [onDrawn]);
  const { rev, attach } = usePlotEdits(format, onFormatChange);
  const { load, attempt, drawn, draw, retry } = usePlotLoad();

  // Redraw when the card or column is resized (splitter drag, the card's
  // resize handle); Plotly's own listener only covers the window.
  useEffect(() => {
    const div = el.current;
    if (!div) return;
    let raf = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(raf);
      setNarrow(isNarrow(div));
      raf = requestAnimationFrame(() => {
        // Not while hidden (a Suspense fallback shows): Plotly refuses.
        if ((div as unknown as { _fullLayout?: unknown })._fullLayout
          && div.getClientRects().length) {
          void Promise.resolve(plotlyNow()?.Plots.resize(div)).then(() => drawnRef.current?.(div));
        }
      });
    });
    ro.observe(div);
    return () => { ro.disconnect(); cancelAnimationFrame(raf); };
  }, []);

  useEffect(() => {
    const div = el.current;
    return () => { if (div) plotlyNow()?.purge(div); };
  }, []);

  useEffect(() => {
    const div = el.current;
    if (!div) return;
    const out = applyFormat(traces as never, layout, format, { ...ctx, editRevision: rev });
    const moved = narrowLegend && narrow ? legendAbove(out.layout, format) : null;
    void draw(async (P) => {
      if (moved) (div as ScreenDiv)._odScreenOnly = moved.figure;
      else delete (div as ScreenDiv)._odScreenOnly;
      await P.react(div, densify(out.traces).traces as Plotly.Data[],
        moved ? { ...out.layout, ...moved.screen } : out.layout, plotConfig({
        responsive: true, scrollZoom, displaylogo: false,
        toImageButtonOptions: { format: "svg", filename },
      }, format, !!onFormatChange));
      attach(div);
      drawnRef.current?.(div);
    });
  }, [traces, layout, format, ctx, rev, filename, scrollZoom, onFormatChange, attach, draw,
    attempt, narrowLegend, narrow]);

  return (
    // An image has no interactive children: not while it offers Try again.
    <div className="plot" ref={el} role={label && load !== "failed" ? "img" : undefined}
      aria-label={load !== "failed" ? label : undefined}>
      {!drawn && <PlotStatus load={load} onRetry={retry} />}
    </div>
  );
}
