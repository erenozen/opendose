// Radar (spider) chart (radarData.ts): polygons on a polar grid, closed
// back to the first spoke; optional fill.
import { useMemo } from "react";
import type Plotly from "plotly.js-dist-min";
import { OptCheck } from "../../components/GraphOptionControls";
import { datasetFmt, EMPTY_FORMAT, tagTrace } from "../../graph";
import FormattedPlot from "../../graph/FormattedPlot";
import { useDarkMode } from "../../graph/useDarkMode";
import { CHROME_DARK, CHROME_LIGHT, PLOT_FONT, radarFill, seriesColor, TRANSPARENT } from "../../lib/palette";
import { asRecord, useGraphOptions } from "../common/graphOptions";
import type { GraphOptionsProps, PlotProps } from "../types";
import { radarData } from "./radarData";

interface RadarOptions { fill: boolean; zero: boolean }
const sanitize = (raw: unknown): RadarOptions => {
  const o = asRecord(raw);
  return { fill: o.fill !== false, zero: o.zero !== false };
};

export function RadarPlot({ graph, table, scheme, format, onFormatChange }: PlotProps) {
  const dark = useDarkMode();
  const opts = sanitize(graph.settings.radar);
  const fmt = format ?? EMPTY_FORMAT;
  const fig = useMemo(() => {
    const chrome = dark ? CHROME_DARK : CHROME_LIGHT;
    const { spokes, series } = radarData(table);
    const traces: Plotly.Data[] = series.map((s, k) => {
      const color = datasetFmt(fmt, k).color ?? seriesColor(k, dark, scheme);
      return tagTrace({
        type: "scatterpolar", mode: "lines+markers", name: s.name,
        r: [...s.r, s.r[0]], theta: [...spokes, spokes[0]],
        line: { color, width: 2 }, marker: { color, size: 6 },
        fill: opts.fill ? "toself" : "none", fillcolor: radarFill(color),
      }, { ds: k, role: "line" }) as unknown as Plotly.Data;
    });
    const layout: Partial<Plotly.Layout> = {
      paper_bgcolor: chrome.surface, font: { family: PLOT_FONT, color: chrome.inkSecondary, size: 13 },
      legend: { font: { color: chrome.ink }, bgcolor: TRANSPARENT },
      margin: { l: 48, r: 48, t: 24, b: 24 },
      polar: {
        bgcolor: chrome.surface,
        radialaxis: { gridcolor: chrome.grid, linecolor: chrome.axis, tickfont: { color: chrome.muted },
          ...(opts.zero ? { rangemode: "tozero" as const } : {}) },
        angularaxis: { gridcolor: chrome.grid, linecolor: chrome.axis, tickfont: { color: chrome.ink },
          direction: "clockwise" as const, rotation: 90 },
      } as never,
      ...(spokes.length < 3 ? { annotations: [{ text: "A radar chart needs at least three rows", showarrow: false,
        x: 0.5, y: 0.5, xref: "paper" as const, yref: "paper" as const, font: { color: chrome.muted } }] } : {}),
    };
    return { traces, layout, names: series.map((s) => s.name) };
  }, [table, dark, scheme, fmt, opts.fill, opts.zero]);
  const ctx = useMemo(() => ({ dark, scheme, datasets: fig.names }), [dark, scheme, fig.names]);
  return <FormattedPlot traces={fig.traces} layout={fig.layout} format={format}
    onFormatChange={onFormatChange} ctx={ctx} filename="radar" scrollZoom={false} />;
}

export function RadarOptions({ graph }: GraphOptionsProps) {
  const [opts, setOpts] = useGraphOptions(graph, "radar", sanitize);
  return (
    <>
      <OptCheck label="Fill the polygons" checked={opts.fill} onChange={(fill) => setOpts({ fill })} />
      <OptCheck label="Radial axis from zero" checked={opts.zero} onChange={(zero) => setOpts({ zero })} />
      <p className="hint-block">One spoke per row, one polygon per data set through its means.</p>
    </>
  );
}
