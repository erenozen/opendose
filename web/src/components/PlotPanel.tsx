import { useEffect, useRef, useState } from "react";
import type Plotly from "plotly.js-dist-min";
import { plotlyNow } from "../lib/plotly";
import { PlotStatus } from "../graph/PlotStatus";
import { usePlotLoad } from "../graph/usePlotLoad";
import { graphPStyle } from "../graph/significance";
import { densify } from "../graph/dense";
import type { AnalysisResult, ErrorBarKind } from "../types";
import { niceTicks } from "../project/xformat";
import {
  CHROME_DARK, CHROME_LIGHT, DEFAULT_SCHEME, isDarkMode, onThemeChange,
  seriesStyle, PLOT_FONT, type SchemeId,
} from "../lib/palette";
import {
  applyFormat, EMPTY_FORMAT, plotConfig, resultBlocks, tagTrace, usePlotEdits,
  type GraphFormat,
} from "../graph";
import { maxOf, minOf } from "../lib/extent";
import { addDropLines, type DropPoint } from "../sheets/xy/fitGraph";
import { unknownMarkers } from "../sheets/xy/interpolation";
import { splitCurve } from "../sheets/xy/curveRange";
import { addZeroSegment, zeroPoints } from "../sheets/xy/zeroBreak";
import { pointFacts } from "../sheets/xy/pointHover";

/** An extra fitted curve drawn with a data set (`altCurves` on a data
 *  set of the result): dotted, in the data set's colour or in ink. */
interface AltCurve {
  label: string;
  curve: { x: number[]; y: number[] };
  ink?: boolean;
}

interface Props {
  result: AnalysisResult | null;
  xTitle: string;
  yTitle: string;
  scheme?: SchemeId;
  /** X ticks for date / elapsed-time X columns (project/xformat.ts xTicks):
   *  positions and labels for a range. */
  xTicks?: (lo: number, hi: number, dateFormat?: string) => { tickvals: number[]; ticktext: string[] } | null;
  /** The arms of a point's X error (the table's X error column): data set,
   *  row and the X drawn; horizontal error bars. */
  xErrors?: (ds: number, row: number, x: number) => { plus: number; minus: number } | null;
  /** X tick labels for date / elapsed-time X columns (data table format). */
  xTickFormat?: (v: number) => string;
  /** Format Graph / Format Axes settings (graph/README.md). */
  format?: GraphFormat;
  onFormatChange?: (f: GraphFormat) => void;
  /** Row titles of the table, for point labels. */
  rowTitles?: string[];
  /** IC50 / EC50 drop lines (sheets/xy/fitGraph.ts), with the value
   *  label and the concentration unit it is written in. */
  drop?: { points: DropPoint[]; label: boolean; unit: string };
  /** Caption drawn inside the figure (the legend sentence), if any. */
  caption?: string;
  /** A data point was clicked (or tapped): its data set in `result` and
   *  its row (P-68: leave it out of this analysis). On screen only. */
  onPointClick?: (dataset: number, row: number) => void;
  /** Unit of the X values as entered, for the zero-dose segment's tick. */
  xUnit?: string;
  /** What the error bars show: each point's hover then says its error
   *  bar and n (sheets/xy/pointHover.ts). Absent: no such line. */
  errorBars?: ErrorBarKind;
}

/** Plotly's click event, as far as it is read here. */
interface PlotClick {
  points?: { pointIndex?: number; data?: { meta?: { odTag?: { ds?: number; role?: string;
    rows?: number[] } } } }[];
}

export default function PlotPanel({
  result, xTitle, yTitle, scheme = DEFAULT_SCHEME, xTickFormat, xTicks, xErrors, format = EMPTY_FORMAT,
  onFormatChange, rowTitles, drop, caption, onPointClick, xUnit, errorBars,
}: Props) {
  const el = useRef<HTMLDivElement>(null);
  const pickRef = useRef(onPointClick);
  useEffect(() => { pickRef.current = onPointClick; });
  const pickable = !!onPointClick;
  const [dark, setDark] = useState(isDarkMode());
  const { rev, attach } = usePlotEdits(format, onFormatChange);
  const { load, attempt, drawn, draw, purge, retry } = usePlotLoad();

  useEffect(() => onThemeChange(() => setDark(isDarkMode())), []);

  // Redraw when the island or column is resized (splitter drag, the
  // card's resize handle); Plotly's own listener only covers the window.
  useEffect(() => {
    const div = el.current;
    if (!div) return;
    let raf = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        // Not while hidden (a Suspense fallback shows): Plotly refuses.
        if ((div as unknown as { _fullLayout?: unknown })._fullLayout
          && div.getClientRects().length) {
          plotlyNow()?.Plots.resize(div);
        }
      });
    });
    ro.observe(div);
    return () => { ro.disconnect(); cancelAnimationFrame(raf); };
  }, []);

  // A failed analysis leaves nothing to draw: clear the previous curve
  // rather than show it beside "Analysis failed".
  useEffect(() => {
    if (el.current && result?.error) purge(el.current);
  }, [result, purge]);

  useEffect(() => {
    if (!el.current || !result || result.error) return;
    const chrome = dark ? CHROME_DARK : CHROME_LIGHT;
    const traces: Plotly.Data[] = [];
    // interpolated unknowns (P-22): drawn on their data set's curve
    const unknowns = unknownMarkers(result);

    result.datasets.forEach((ds, i) => {
      const { color, symbol, dash } = seriesStyle(i, dark, scheme);
      const bars = ds.points.bars;
      const xs: number[] = [];
      const ys: number[] = [];
      const rows: number[] = [];
      const plus: number[] = [];
      const minus: number[] = [];
      const facts: string[] = [];
      ds.points.x.forEach((xv, r) => {
        const b = bars[r];
        if (xv === null || b?.mean == null) return;
        xs.push(xv);
        ys.push(b.mean);
        rows.push(r);
        plus.push(b.hi != null ? b.hi - b.mean : 0);
        minus.push(b.lo != null ? b.mean - b.lo : 0);
        if (errorBars) facts.push(pointFacts(b, errorBars));
      });
      const xArms = xErrors ? xs.map((x, k) => xErrors(i, rows[k], x)) : null;
      const hasBars = plus.some((v) => v > 0) || minus.some((v) => v > 0);

      if (ds.bands) {
        traces.push(tagTrace({
          x: [...ds.bands.x, ...[...ds.bands.x].reverse()],
          y: [...ds.bands.upper, ...[...ds.bands.lower].reverse()],
          fill: "toself",
          fillcolor: color + "22",
          line: { width: 0 },
          name: `${ds.name} band`,
          legendgroup: ds.name,
          showlegend: false,
          hoverinfo: "skip",
        }, { ds: i, role: "band" }) as Plotly.Data);
      }
      if (ds.fit) {
        // a curve range set (P-52): the part beyond the data, dotted (drop
        // lines are dashed)
        const parts = splitCurve(ds.fit.curve);
        traces.push(tagTrace({
          x: parts.within.x,
          y: parts.within.y,
          mode: "lines",
          line: { color, width: 2, dash },
          name: ds.name,
          legendgroup: ds.name,
          hoverinfo: "skip",
        }, { ds: i, role: "fit" }) as Plotly.Data);
        for (const part of parts.beyond) {
          const t = tagTrace({
            x: part.x,
            y: part.y,
            mode: "lines",
            line: { color, width: 2, dash: dash === "dot" ? "dash" : "dot" },
            name: `${ds.name} (beyond the data)`,
            legendgroup: ds.name,
            showlegend: false,
            hoverinfo: "skip",
          }, { ds: i, role: "fit" }) as Plotly.Data & { meta: Record<string, unknown> };
          // keeps its dots when Format graph sets the curve's dash (graph/apply.ts)
          t.meta.beyondData = true;
          traces.push(t);
        }
      }
      // Other curves drawn with this data set (comparison of fits: model 2,
      // or one curve for all data sets), dotted.
      const alts = (ds as { altCurves?: AltCurve[] }).altCurves ?? [];
      for (const a of alts) {
        traces.push(tagTrace({
          x: a.curve.x,
          y: a.curve.y,
          mode: "lines",
          line: { color: a.ink ? chrome.ink : color, width: 2, dash: "dot" },
          name: a.label,
          legendgroup: `${ds.name} ${a.label}`,
          hoverinfo: "skip",
        }, a.ink ? { ds: -1, role: "decor" } : { ds: i, role: "fit" }) as Plotly.Data);
      }
      const mine = unknowns.filter((u) => u.ds === i);
      if (mine.length) {
        const hasCi = mine.some((u) => u.minus > 0 || u.plus > 0);
        traces.push(tagTrace({
          x: mine.map((u) => u.x),
          y: mine.map((u) => u.y),
          text: mine.map((u) => `${u.label}${u.extrapolated ? " (extrapolated)" : ""}`),
          mode: "markers",
          // hollow: an unknown is read off the curve, not measured at its X
          marker: { color: chrome.surface, symbol: "diamond", size: 11, line: { color, width: 2 } },
          error_x: hasCi ? {
            type: "data", symmetric: false, array: mine.map((u) => u.plus),
            arrayminus: mine.map((u) => u.minus), color, thickness: 1.5, width: 4, visible: true,
          } : undefined,
          name: `${ds.name} (unknowns)`,
          legendgroup: ds.name,
          showlegend: false,
          hovertemplate: `${ds.name}: %{text}<br>X = %{x:.4g}<br>Y = %{y:.4g}<extra></extra>`,
        }, { ds: i, role: "decor" }) as Plotly.Data);
      }
      if (ds.rout && ds.rout.outliers.length > 0) {
        traces.push(tagTrace({
          x: ds.rout.outliers.map((o) => o.x),
          y: ds.rout.outliers.map((o) => o.y),
          mode: "markers",
          marker: { color, size: 11, symbol: "x-thin",
                    line: { color, width: 2 } },
          name: `${ds.name} (outliers)`,
          legendgroup: ds.name,
          showlegend: false,
          hovertemplate: "eliminated by ROUT<extra></extra>",
        }, { ds: i, role: "outliers" }) as Plotly.Data);
      }
      traces.push(tagTrace({
        x: xs,
        y: ys,
        mode: "markers",
        marker: {
          color, symbol, size: 9,
          line: { color: chrome.surface, width: 2 },
        },
        name: ds.name,
        legendgroup: ds.name,
        showlegend: !ds.fit,
        error_y: hasBars
          ? {
              type: "data", array: plus, arrayminus: minus,
              color, thickness: 1.5, width: 4, visible: true,
            }
          : undefined,
        // the error bar and n behind each mean (screen only)
        ...(errorBars ? { hovertext: facts } : {}),
        // the table's X error column (project/xError.ts)
        ...(xArms?.some((a) => a) ? { error_x: { type: "data", array: xArms.map((a) => a?.plus ?? 0),
          arrayminus: xArms.map((a) => a?.minus ?? 0),
          color, thickness: 1.5, width: 4, visible: true } } : {}),
        hovertemplate:
          `${ds.name}<br>log[C] = %{x:.3g}<br>response = %{y:.4g}${errorBars ? "<br>%{hovertext}" : ""}`
          + `${pickable ? "<br>Click to leave out of this analysis" : ""}<extra></extra>`,
      }, { ds: i, role: "points", rows }) as Plotly.Data);
    });

    const layout: Partial<Plotly.Layout> = {
      paper_bgcolor: chrome.surface,
      plot_bgcolor: chrome.surface,
      font: {
        family: PLOT_FONT,
        color: chrome.inkSecondary,
        size: 13,
      },
      // a caption under the figure starts below the X axis title
      margin: { l: 60, r: 16, t: 8, b: caption ? 64 : 48 },
      xaxis: {
        title: { text: xTitle, font: { color: chrome.inkSecondary } },
        gridcolor: chrome.grid,
        zeroline: false,
        linecolor: chrome.axis,
        tickcolor: chrome.axis,
        tickfont: { color: chrome.muted },
      },
      yaxis: {
        title: { text: yTitle, font: { color: chrome.inkSecondary } },
        gridcolor: chrome.grid,
        zeroline: false,
        linecolor: chrome.axis,
        tickcolor: chrome.axis,
        tickfont: { color: chrome.muted },
      },
      legend: {
        orientation: "h",
        y: 1.02, yanchor: "bottom", x: 0,
        font: { color: chrome.ink },
      },
      hovermode: "closest",
      // Hand-drag pans without changing zoom; Ctrl/Cmd+wheel zooms (a
      // plain wheel scrolls the page: graph/plotInput.ts); the view
      // survives re-fits (uirevision) and double-click resets it.
      dragmode: "pan",
      uirevision: "keep",
    };

    if ((xTicks || xTickFormat) && layout.xaxis) {
      const xs = traces.flatMap((tr) => ((tr as { x?: unknown[] }).x ?? []))
        .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
      if (xs.length) {
        const lo = minOf(xs), hi = maxOf(xs);
        // dates: calendar ticks, in the Format axes date format if set
        const t = xTicks?.(lo, hi, format.x?.numbers === "date" ? format.x?.dateFormat : undefined);
        const vals = t ? t.tickvals : niceTicks(lo, hi, 6);
        layout.xaxis.tickvals = vals;
        layout.xaxis.ticktext = t ? t.ticktext : vals.map(xTickFormat!);
      }
    }

    // Table dates carry their own calendar ticks (above, in the chosen date
    // format): the axis keeps them rather than re-reading values as dates.
    const fmtX = xTicks && format.x?.numbers === "date"
      ? { ...format, x: { ...format.x, numbers: undefined, dateFormat: undefined } } : format;
    const out = applyFormat(traces as never, layout, fmtX, {
      dark, scheme, datasets: result.datasets.map((d) => d.name), rowTitles,
      results: resultBlocks(result, graphPStyle(format)), editRevision: rev, caption,
    });
    // the zero dose left of an X axis break (P-104, sheets/xy/zeroBreak.ts)
    const zero = format.x?.zeroBreak
      ? addZeroSegment(out.traces as never, out.layout, zeroPoints(result), format.x,
        { unit: xUnit ?? "", ink: chrome.ink })
      : out;
    const shown = drop?.points.length
      ? addDropLines(zero.layout, drop.points, format, { dark, scheme, label: drop.label,
        unit: drop.unit, ink: chrome.ink })
      : zero.layout;
    const div = el.current;
    void draw(async (P) => {
      await P.react(div, densify(zero.traces as never).traces as Plotly.Data[], shown, plotConfig({
        responsive: true,
        scrollZoom: true,
        displaylogo: false,
        toImageButtonOptions: { format: "svg", filename: "dose-response" },
      }, format, !!onFormatChange));
      attach(div);
      // A click on a data point (not a curve or band) names its row.
      const ev = div as unknown as {
        on?: (name: string, fn: (e: PlotClick) => void) => void;
        removeAllListeners?: (name: string) => void;
      };
      ev.removeAllListeners?.("plotly_click");
      if (pickable) {
        ev.on?.("plotly_click", (e) => {
          const pt = e.points?.[0];
          const tag = pt?.data?.meta?.odTag;
          if (!tag || tag.role !== "points" || typeof tag.ds !== "number") return;
          const row = tag.rows?.[pt?.pointIndex ?? -1];
          if (typeof row === "number") pickRef.current?.(tag.ds, row);
        });
      }
    });
  }, [result, dark, xTitle, yTitle, scheme, xTickFormat, xTicks, xErrors, format, rev, rowTitles, onFormatChange,
    attach, draw, attempt, drop, caption, pickable, xUnit, errorBars]);

  return (
    <div className="plot" ref={el}>
      {!drawn && (
        <PlotStatus load={load} failed={!!result?.error} pending={!result} onRetry={retry} />
      )}
    </div>
  );
}
