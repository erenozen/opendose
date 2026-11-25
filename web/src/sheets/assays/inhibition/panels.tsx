// Enzyme inhibition: the four models compared (AICc, Akaike weights), the
// preferred model's Vmax, Km, Ki (and α) with CIs; methods; rate curves of
// the preferred model; a Lineweaver-Burk plot (display only).
import { useMemo } from "react";
import type Plotly from "plotly.js-dist-min";
import { seriesColor } from "../../../lib/palette";
import { numericData } from "../../../project/table";
import { formatSig } from "../../../types";
import type { PlotProps, ResultsProps } from "../../types";
import CopyableMethods from "../../common/CopyableMethods";
import { PlotlyChart } from "../../multivariable/plotkit";
import { axis, chromeOf, layoutBase, useDark } from "../plotkit";
import { Card, Grid, KV, Note, Problem } from "../ui";
import { concentrationOf, modelRate, type InhibitionOptions, type InhibitionResult } from "./model";

const f = (v: unknown, d = 4) => (typeof v === "number" && Number.isFinite(v) ? formatSig(v, d) : "–");

export function InhibitionResults({ result }: ResultsProps<InhibitionOptions, InhibitionResult>) {
  if (!result) return null;
  if (result.error) return <Problem result={result} />;
  const best = result.models.find((m: InhibitionResult) => m.model === result.preferred);
  return (
    <>
      <Card title={`Preferred model: ${result.preferred_label} inhibition`}>
        <KV rows={Object.entries(best.params as Record<string, InhibitionResult>).map(([k, v]) =>
          [k, `${f(v.value)} (95% CI ${Array.isArray(v.ci95) ? `${f(v.ci95[0])} to ${f(v.ci95[1])}` : "–"})`])} />
        <Note>Vmax, Km and Ki are shared by every inhibitor concentration (a global fit).</Note>
      </Card>
      <Card title="Models compared (AICc)">
        <Grid head={["Model", "SS", "AICc", "ΔAICc", "Akaike weight"]} rows={result.models.map((m: InhibitionResult) =>
          m.error ? [m.label, "", "", "", m.error] : [m.label, f(m.ss), f(m.aicc), f(m.delta_aicc, 3), m.weight < 0.001 ? "<0.1%" : `${f(100 * m.weight, 3)}%`])} />
        <Note>The Akaike weight is the chance that the model is the best of the four, given the data.</Note>
      </Card>
    </>
  );
}

export function InhibitionMethods({ result }: ResultsProps<InhibitionOptions, InhibitionResult>) {
  if (!result || result.error) return null;
  return <CopyableMethods text={"Initial rates at each substrate and inhibitor concentration were fitted by "
    + "nonlinear least squares to the competitive, noncompetitive, uncompetitive and mixed-model inhibition "
    + "equations, with Vmax, Km and Ki shared across inhibitor concentrations (global fit). The models were "
    + "compared by the corrected Akaike information criterion (AICc, with Akaike weights); "
    + `the ${result.preferred_label.toLowerCase()} model was preferred.`} />;
}

function useInhibitionFig(table: PlotProps["table"], result: InhibitionResult | null, dark: boolean,
  scheme: PlotProps["scheme"], lb: boolean, titles: { x: string; y: string }) {
  return useMemo(() => {
    if (!result || result.error) return null;
    const chrome = chromeOf(dark);
    const best = result.models.find((m: InhibitionResult) => m.model === result.preferred);
    const p = Object.fromEntries(Object.entries(best.params as Record<string, InhibitionResult>).map(([k, v]) => [k, v.value]));
    const data = numericData(table);
    const traces: Plotly.Data[] = [];
    const xs = data.x.filter((v): v is number => v !== null && v > 0);
    const smax = Math.max(...xs), smin = Math.min(...xs);
    data.datasets.forEach((d, k) => {
      const I = concentrationOf(d.name) ?? 0;
      const color = seriesColor(k, dark, scheme);
      const pts = data.x.flatMap((x, r) => (x === null ? [] : d.ys[r].filter((y): y is number => y !== null).map((y) => [x, y])));
      traces.push({ type: "scatter", mode: "markers", name: d.name, marker: { color, size: 8 },
        x: pts.map(([x]) => (lb ? 1 / x : x)), y: pts.map(([, y]) => (lb ? 1 / y : y)) });
      const grid = lb ? Array.from({ length: 50 }, (_, i) => 1 / smax + ((1 / smin - 1 / smax) * i) / 49)
        : Array.from({ length: 100 }, (_, i) => (smax * (i + 0.5)) / 100);
      traces.push({ type: "scatter", mode: "lines", showlegend: false, line: { color, width: 2 },
        x: grid, y: grid.map((g) => (lb ? 1 / modelRate(result.preferred, p, 1 / g, I) : modelRate(result.preferred, p, g, I))) });
    });
    return { traces, layout: layoutBase(chrome, { xaxis: axis(chrome, titles.x), yaxis: axis(chrome, titles.y) }) };
  }, [table, result, dark, scheme, lb, titles.x, titles.y]);
}

export function InhibitionPlot({ table, result, scheme, titles }: PlotProps<InhibitionOptions, InhibitionResult>) {
  const dark = useDark();
  const fig = useInhibitionFig(table, result, dark, scheme, false, titles);
  return fig ? <PlotlyChart data={fig.traces} layout={fig.layout} filename="enzyme-inhibition"
    label="Rate against substrate, preferred model" dark={dark} scheme={scheme} /> : null;
}

export function LineweaverBurkPlot({ table, result, scheme, titles }: PlotProps<InhibitionOptions, InhibitionResult>) {
  const dark = useDark();
  const fig = useInhibitionFig(table, result, dark, scheme, true, titles);
  return fig ? <PlotlyChart data={fig.traces} layout={fig.layout} filename="lineweaver-burk"
    label="Lineweaver-Burk plot (display only)" dark={dark} scheme={scheme} /> : null;
}
