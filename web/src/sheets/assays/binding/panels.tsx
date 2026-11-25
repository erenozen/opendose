// Radioligand binding: experiment kind and its settings; results (Kd,
// Bmax and the specific-binding table, or Ki and IC50 per competitor);
// methods; the saturation or competition curves.
import { useMemo } from "react";
import type Plotly from "plotly.js-dist-min";
import { seriesColor } from "../../../lib/palette";
import { formatSig } from "../../../types";
import type { ControlsProps, PlotProps, ResultsProps } from "../../types";
import CopyableMethods from "../../common/CopyableMethods";
import { PlotlyChart } from "../../multivariable/plotkit";
import { axis, chromeOf, layoutBase, useDark } from "../plotkit";
import { Card, Grid, KV, Note, Problem, Select, TextIn } from "../ui";
import type { BindingOptions, BindingResult } from "./model";

const f = (v: unknown, d = 4) => (typeof v === "number" && Number.isFinite(v) ? formatSig(v, d) : "–");
const ci = (p: BindingResult | undefined) => (p && Array.isArray(p.ci95) ? `${f(p.ci95[0])} to ${f(p.ci95[1])}` : "–");

export function BindingControls({ table, options: o, onChange }: ControlsProps<BindingOptions>) {
  const names = table.datasets.map((d, i) => [String(i), d.name || `Data set ${i + 1}`] as const);
  return (
    <div className="controls">
      <section>
        <h3>Experiment</h3>
        <Select label="Kind" value={o.kind} options={[["saturation", "Saturation (total and nonspecific)"],
          ["competition", "Competition (log[competitor] in X)"]] as const}
          onChange={(kind) => onChange({ ...o, kind })} />
        {o.kind === "saturation" ? (
          <>
            <Select label="Total binding" value={String(o.total)} options={names} onChange={(v) => onChange({ ...o, total: Number(v) })} />
            <Select label="Nonspecific binding" value={String(o.nonspecific)} options={names}
              onChange={(v) => onChange({ ...o, nonspecific: Number(v) })} />
          </>
        ) : (
          <>
            <TextIn label="Radioligand concentration" value={o.hotConc} onChange={(hotConc) => onChange({ ...o, hotConc })}
              hint="any unit, the same as its Kd" />
            <TextIn label="Radioligand Kd" value={o.hotKd} onChange={(hotKd) => onChange({ ...o, hotKd })} />
            <Note>X is log10 of the competitor concentration in M (e.g. −8 for 10 nM).</Note>
          </>
        )}
      </section>
    </div>
  );
}

export function BindingResults({ result }: ResultsProps<BindingOptions, BindingResult>) {
  if (!result) return null;
  if (result.error) return <Problem result={result} />;
  if (result.kind === "competition") {
    return (
      <>
        {result.datasets.map((d: BindingResult) => (
          <Card key={d.name} title={d.name}>
            {d.error ? <Note warn>{d.error}</Note> : (
              <KV rows={[
                ["Ki", `${f(d.fit_ki.params.Ki?.value)} M (95% CI ${ci(d.fit_ki.params.Ki)})`],
                ["log Ki", `${f(d.fit_ki.params.LogKi.value)} (SE ${f(d.fit_ki.params.LogKi.se, 3)})`],
                ["IC50", `${f(d.fit_ic50.params.IC50?.value)} M`],
                ["Top, Bottom", `${f(d.fit_ki.params.Top.value)}, ${f(d.fit_ki.params.Bottom.value)}`],
              ]} />
            )}
          </Card>
        ))}
      </>
    );
  }
  const p = result.fit.params;
  return (
    <Card title="Saturation binding">
      <KV rows={[["Bmax", `${f(p.Bmax.value)} (95% CI ${ci(p.Bmax)})`], ["Kd", `${f(p.Kd.value)} (95% CI ${ci(p.Kd)})`],
        ["Nonspecific binding slope", f(result.ns_slope)]]} />
      <Grid head={["Concentration", "Total", "Nonspecific", "Specific", "n"]} rows={result.rows.map((r: BindingResult) =>
        [f(r.x), f(r.total), f(r.nonspecific), f(r.specific), String(r.n)])} />
    </Card>
  );
}

export function BindingMethods({ result }: ResultsProps<BindingOptions, BindingResult>) {
  if (!result || result.error) return null;
  const text = result.kind === "competition"
    ? "Competition binding was fitted by nonlinear least squares to the one-site model with Ki, "
      + "log IC50 = log(Ki (1 + [L]/Kd)) (Cheng & Prusoff 1973), with the radioligand concentration "
      + `${result.datasets[0]?.hot_nm ?? ""} and its Kd ${result.datasets[0]?.hot_kd_nm ?? ""} held constant.`
    : "Specific binding was total binding minus the mean nonspecific binding at each radioligand "
      + "concentration; Bmax and Kd come from the one-site specific binding model Y = Bmax·X/(Kd + X) "
      + "fitted by nonlinear least squares to every specific value, with asymptotic 95% CIs.";
  return <CopyableMethods text={text} />;
}

export function BindingPlot({ table, result, scheme, titles }: PlotProps<BindingOptions, BindingResult>) {
  const dark = useDark();
  const fig = useMemo(() => {
    if (!result || result.error) return null;
    const chrome = chromeOf(dark);
    const traces: Plotly.Data[] = [];
    if (result.kind === "competition") {
      const xs = table.x.map(Number).filter(Number.isFinite);
      const lo = Math.min(...xs), hi = Math.max(...xs);
      result.datasets.forEach((d: BindingResult, k: number) => {
        if (d.error) return;
        const color = seriesColor(k, dark, scheme);
        const p = d.fit_ki.params;
        const g = Array.from({ length: 100 }, (_, i) => lo + ((hi - lo) * i) / 99);
        const ec = Math.log10(10 ** p.LogKi.value * (1 + d.hot_nm / d.hot_kd_nm));
        traces.push({ type: "scatter", mode: "lines", name: d.name, line: { color, width: 2 }, x: g,
          y: g.map((x) => p.Bottom.value + (p.Top.value - p.Bottom.value) / (1 + 10 ** (x - ec))) });
        const ds = table.datasets.find((t) => t.name === d.name);
        if (ds) {
          const pts = table.x.flatMap((x, r) => ds.rows[r].map(Number).filter(Number.isFinite).map((y) => [Number(x), y]));
          traces.push({ type: "scatter", mode: "markers", showlegend: false, marker: { color, size: 7 },
            x: pts.map((q) => q[0]), y: pts.map((q) => q[1]) });
        }
      });
      return { traces, layout: layoutBase(chrome, { xaxis: axis(chrome, titles.x || "log[Competitor] (M)"), yaxis: axis(chrome, titles.y) }) };
    }
    const p = result.fit.params;
    const xmax = Math.max(...result.rows.map((r: BindingResult) => r.x));
    const g = Array.from({ length: 100 }, (_, i) => (xmax * (i + 1)) / 100);
    const series: [string, string, number][] = [["Total", "total", 0], ["Nonspecific", "nonspecific", 1], ["Specific", "specific", 2]];
    for (const [name, key, k] of series) {
      traces.push({ type: "scatter", mode: "markers", name, marker: { color: seriesColor(k, dark, scheme), size: 8 },
        x: result.rows.map((r: BindingResult) => r.x), y: result.rows.map((r: BindingResult) => r[key]) });
    }
    traces.push({ type: "scatter", mode: "lines", name: "Specific (fit)", showlegend: false,
      line: { color: seriesColor(2, dark, scheme), width: 2 }, x: g, y: g.map((x) => p.Bmax.value * x / (p.Kd.value + x)) });
    if (result.ns_slope != null) {
      traces.push({ type: "scatter", mode: "lines", showlegend: false, line: { color: seriesColor(1, dark, scheme), width: 1.5, dash: "dash" },
        x: [0, xmax], y: [0, result.ns_slope * xmax] });
    }
    return { traces, layout: layoutBase(chrome, { xaxis: axis(chrome, titles.x), yaxis: axis(chrome, titles.y) }) };
  }, [table, result, dark, scheme, titles.x, titles.y]);
  return fig ? <PlotlyChart data={fig.traces} layout={fig.layout} filename="radioligand-binding"
    label="Radioligand binding" dark={dark} scheme={scheme} /> : null;
}
