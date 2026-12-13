// The plot panels of the residual QQ and frequency histogram graph kinds
// (P-70): residualGraphs.ts builds the tagged traces, FormattedPlot applies
// the graph's format, so these graphs format, export and sit in layouts
// as every other graph does.
import { useMemo } from "react";
import FormattedPlot from "../../graph/FormattedPlot";
import type { PlotProps } from "../types";
import { axis, chromeOf, layoutBase, messageLayout, useDark } from "../assays/plotkit";
import { frequencyFigure, qqFigure, residualGroupNames } from "./residualGraphs";

export function ResidualQQPlot({ table, options, result, titles, scheme, format, onFormatChange }:
  PlotProps) {
  const dark = useDark();
  const names = useMemo(() => residualGroupNames(table, options), [table, options]);
  const fig = useMemo(() => {
    const chrome = chromeOf(dark);
    const f = qqFigure(result, names, chrome, dark, scheme);
    if (f.message) return { traces: f.traces, layout: messageLayout(chrome, f.message) };
    return { traces: f.traces, layout: layoutBase(chrome, { ...f.layout,
      legend: { ...layoutBase(chrome).legend, ...f.layout.legend },
      xaxis: axis(chrome, titles.x, { zeroline: false }), yaxis: axis(chrome, titles.y) }) };
  }, [result, names, dark, scheme, titles.x, titles.y]);
  const ctx = useMemo(() => ({ dark, scheme, datasets: names }), [dark, scheme, names]);
  return (
    <FormattedPlot traces={fig.traces} layout={fig.layout} format={format}
      onFormatChange={onFormatChange} ctx={ctx} filename="residual-qq-plot"
      label="Normal QQ plot of the standardized residuals, with the line y = x" />
  );
}

export function FrequencyPlot({ table, result, titles, scheme, format, onFormatChange }: PlotProps) {
  const dark = useDark();
  const names = useMemo(() => table.datasets.map((d, i) => d.name || `Data set ${i + 1}`),
    [table.datasets]);
  const fig = useMemo(() => {
    const chrome = chromeOf(dark);
    // a result data set is the table's of the same name (the engine keeps the order)
    const dsOf = (name: string, i: number) => {
      const k = names.indexOf(name);
      return k >= 0 ? k : i;
    };
    const f = frequencyFigure(result, dsOf, dark, scheme);
    if (f.message) return { traces: f.traces, layout: messageLayout(chrome, f.message) };
    return { traces: f.traces, layout: layoutBase(chrome, { ...f.layout,
      legend: { ...layoutBase(chrome).legend, ...f.layout.legend },
      xaxis: axis(chrome, titles.x), yaxis: axis(chrome, titles.y, { rangemode: "tozero" }) }) };
  }, [result, names, dark, scheme, titles.x, titles.y]);
  const ctx = useMemo(() => ({ dark, scheme, datasets: names }), [dark, scheme, names]);
  return (
    <FormattedPlot traces={fig.traces} layout={fig.layout} format={format}
      onFormatChange={onFormatChange} ctx={ctx} filename="frequency-histogram"
      label="Frequency distribution histogram" />
  );
}
