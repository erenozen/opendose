// Clonogenic survival: column roles, control and level; results (plating
// efficiency, surviving fractions, LQ parameters, DER); methods; the
// survival curve on a log axis.
import { useMemo } from "react";
import type Plotly from "plotly.js-dist-min";
import { seriesColor } from "../../../lib/palette";
import { formatSig } from "../../../types";
import type { ControlsProps, PlotProps, ResultsProps } from "../../types";
import CopyableMethods from "../../common/CopyableMethods";
import { PlotlyChart } from "../../multivariable/plotkit";
import { axis, chromeOf, layoutBase, useDark } from "../plotkit";
import { Card, Grid, KV, Note, Problem, Select, TextIn } from "../ui";
import { columnNames } from "../kit/columns";
import { CLONO_ROLES, clonoConditions, type ClonoOptions, type ClonoResult } from "./model";

const f = (v: unknown, d = 4) => (typeof v === "number" && Number.isFinite(v) ? formatSig(v, d) : "–");
const ci = (c: unknown) => (Array.isArray(c) ? `${f(c[0])} to ${f(c[1])}` : "–");

export function ClonoControls({ table, options: o, onChange }: ControlsProps<ClonoOptions>) {
  const names = columnNames(table);
  const { idx, conditions } = clonoConditions(table, o);
  return (
    <div className="controls">
      <section>
        <h3>Columns</h3>
        {CLONO_ROLES.map((r) => (
          <Select key={r.key} label={r.label} value={o.columns[r.key] ?? (idx[r.key] >= 0 ? names[idx[r.key]] : "")}
            options={[["", r.required ? "choose…" : "none"] as const, ...names.map((n) => [n, n] as const)]}
            onChange={(v) => onChange({ ...o, columns: { ...o.columns, [r.key]: v } })} />
        ))}
      </section>
      <section>
        <h3>Comparison</h3>
        <Select label="Control condition" value={o.control || conditions[0]?.name || ""}
          options={conditions.map((c) => [c.name, c.name] as const)} onChange={(control) => onChange({ ...o, control })} />
        <TextIn label="Compare doses at surviving fraction" value={String(o.level)}
          onChange={(v) => { const n = Number(v); if (n > 0 && n < 1) onChange({ ...o, level: n }); }}
          hint="0.1 (SF10) is the usual choice; 0.37 or 0.5 also used" />
      </section>
    </div>
  );
}

export function ClonoResults({ result }: ResultsProps<ClonoOptions, ClonoResult>) {
  if (!result) return null;
  if (result.error) return <Problem result={result} />;
  const lv = result.level;
  return (
    <>
      {result.conditions.map((c: ClonoResult) => (
        <Card key={c.name} title={c.name}>
          {c.error ? <Note warn>{c.error}</Note> : (
            <>
              <KV rows={[
                ["Plating efficiency", `${f(100 * c.plating_efficiency, 3)}% (${c.n_zero} at dose 0)`],
                ...(c.fit ? [
                  ["α (per Gy)", `${f(c.fit.alpha)} (95% CI ${ci(c.fit.ci_alpha)})`],
                  ["β (per Gy²)", `${f(c.fit.beta)} (95% CI ${ci(c.fit.ci_beta)})`],
                  ["α/β (Gy)", f(c.fit.alpha_beta, 3)],
                  ["SF2 (surviving fraction at 2 Gy)", f(c.fit.sf2, 3)],
                  [`Dose for SF ${lv}`, `${f(c.fit.dose_at_level, 3)} Gy`],
                  ...(c.der != null ? [[`Dose enhancement ratio at SF ${lv}`, f(c.der, 3)]] : []),
                ] as [string, string][] : [])]} />
              {c.fit_error && <Note warn>{c.fit_error}</Note>}
              <Grid head={["Dose", "Mean SF", "SD", "n"]} rows={c.sf_by_dose.map((r: ClonoResult) =>
                [f(r.dose), f(r.mean_sf), f(r.sd, 3), String(r.n)])} />
            </>
          )}
        </Card>
      ))}
    </>
  );
}

export function ClonoMethods({ result }: ResultsProps<ClonoOptions, ClonoResult>) {
  if (!result || result.error) return null;
  const text = "Plating efficiency was the mean ratio of colonies to cells seeded at dose 0, and the "
    + "surviving fraction of each flask its colonies / cells seeded divided by the plating efficiency "
    + "(Franken et al. 2006). The linear-quadratic model SF = exp(−(αD + βD²)) was fitted by least "
    + "squares to −ln SF of every flask with D > 0 (through SF(0) = 1), with 95% CIs from the t "
    + `distribution; the dose enhancement ratio is the control's dose for a surviving fraction of ${result.level} `
    + "divided by the treated condition's.";
  return <CopyableMethods text={text} />;
}

export function ClonoPlot({ result, scheme, titles }: PlotProps<ClonoOptions, ClonoResult>) {
  const dark = useDark();
  const fig = useMemo(() => {
    const chrome = chromeOf(dark);
    if (!result || result.error) return null;
    const traces: Plotly.Data[] = [];
    result.conditions.forEach((c: ClonoResult, k: number) => {
      if (c.error) return;
      const color = seriesColor(k, dark, scheme);
      traces.push({ type: "scatter", mode: "markers", name: c.name, x: c.sf_by_dose.map((r: ClonoResult) => r.dose),
        y: c.sf_by_dose.map((r: ClonoResult) => r.mean_sf), marker: { color, size: 9 },
        error_y: { type: "data", array: c.sf_by_dose.map((r: ClonoResult) => r.sd ?? 0), color, thickness: 1.5, width: 4 } });
      if (c.fit) {
        const dmax = Math.max(...c.sf_by_dose.map((r: ClonoResult) => r.dose));
        const xs = Array.from({ length: 81 }, (_, i) => (dmax * i) / 80);
        traces.push({ type: "scatter", mode: "lines", name: `${c.name} (LQ fit)`, showlegend: false, x: xs,
          y: xs.map((d) => Math.exp(-(c.fit.alpha * d + c.fit.beta * d * d))), line: { color, width: 2 } });
      }
    });
    return { traces, layout: layoutBase(chrome, {
      xaxis: axis(chrome, titles.x), yaxis: axis(chrome, titles.y, { type: "log" }) }) };
  }, [result, dark, scheme, titles.x, titles.y]);
  if (!fig) return null;
  return <PlotlyChart data={fig.traces} layout={fig.layout} filename="clonogenic-survival"
    label="Surviving fraction against dose" dark={dark} scheme={scheme} />;
}
