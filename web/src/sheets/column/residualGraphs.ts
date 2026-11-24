// Residual QQ plots and frequency histograms as graph sheets (P-70): the
// figures of a column analysis's residual check (the QQ plot of the
// t tests and ANOVAs, engine residuals_column) and of its frequency
// distribution (engine frequency_distribution), built from the result the
// results sheet shows, so the graph and the results never disagree. Each
// trace is tagged (graph/apply.ts) so Format graph, Format axes, export
// and layouts treat them as any other graph. Pure (no React).
import { tagTrace, type Layout, type Trace } from "../../graph/apply.ts";
import { seriesStyle, type Chrome, type SchemeId } from "../../lib/palette.ts";
import type { DataTableModel } from "../../project/types.ts";
import type { ColumnOptionsState } from "../../types.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
type R = Record<string, any>;

/** Plotly traces and layout (the format layer's plain-object types). */
export interface Figure { traces: Trace[]; layout: Layout; message?: string }

const isObj = (v: unknown): v is R => !!v && typeof v === "object" && !Array.isArray(v);

/** One row of legend entries above the plot (clear of the modebar). Format
 *  graph's Legend position replaces it. */
const ABOVE = { orientation: "h", x: 0, y: 1.02, xanchor: "left", yanchor: "bottom" };

/** The data sets of a residual QQ graph, in the order of the residual
 *  check's group_index (run.ts residualsPayload): the two groups of an
 *  unpaired t test, one "Differences" set for a paired test or an RM
 *  ANOVA of two treatments, every data set of a one-way or RM ANOVA. */
export function residualGroupNames(table: DataTableModel, options: unknown): string[] {
  const o = (isObj(options) ? options : {}) as Partial<ColumnOptionsState>;
  const names = table.datasets.map((d, i) => d.name || `Data set ${i + 1}`);
  if (o.analysis === "ttest") {
    if (o.ttestKind === "paired") return ["Differences"];
    const a = names[o.datasetA ?? 0], b = names[o.datasetB ?? 1];
    return a !== undefined && b !== undefined ? [a, b] : names;
  }
  if (o.analysis === "rm_anova" && table.datasets.length === 2) return ["Differences"];
  return names;
}

/** The residual check a column result carries (null when it has none). */
export function residualCheckOf(result: unknown): R | null {
  return isObj(result) && !result.error && isObj(result.residual_check) ? result.residual_check : null;
}

const line = (chrome: Chrome, x: number[], y: number[]): Trace => tagTrace({
  type: "scatter", mode: "lines", x, y, name: "y = x", showlegend: false, hoverinfo: "skip",
  line: { color: chrome.muted, width: 1.25, dash: "dash" },
}, { ds: -1, role: "decor" });

/** The normal QQ plot of the standardized residuals with the line y = x,
 *  one trace per group (ds = the group's index), exactly the points the
 *  results' Residuals section draws. */
export function qqFigure(result: unknown, names: string[], chrome: Chrome, dark: boolean,
  scheme: SchemeId): Figure {
  const data = residualCheckOf(result);
  if (!data) {
    return { traces: [], layout: {}, message: "Residual QQ plots are drawn for t tests and ANOVAs "
      + "that assume Gaussian residuals: choose one in the analysis" };
  }
  if (data.unavailable || !Array.isArray(data.points)) {
    return { traces: [], layout: {}, message: String(data.unavailable ?? "No residuals to plot") };
  }
  const qq = (data.points as R[]).filter((p) => typeof p.theoretical === "number"
    && typeof p.standardized === "number");
  if (!qq.length) return { traces: [], layout: {}, message: "No standardized residuals to plot" };
  let lo = -2, hi = 2;
  for (const p of qq) {
    lo = Math.min(lo, p.theoretical, p.standardized);
    hi = Math.max(hi, p.theoretical, p.standardized);
  }
  const groupOf = (p: R) => (typeof p.group_index === "number" ? p.group_index : 0);
  const traces: Trace[] = [line(chrome, [lo, hi], [lo, hi])];
  const groups = [...new Set(qq.map(groupOf))].sort((a, b) => a - b);
  for (const gi of groups) {
    const pts = qq.filter((p) => groupOf(p) === gi);
    const st = seriesStyle(gi, dark, scheme);
    traces.push(tagTrace({
      type: "scatter", mode: "markers", name: names[gi] ?? String(pts[0]?.group ?? `Group ${gi + 1}`),
      x: pts.map((p) => p.theoretical), y: pts.map((p) => p.standardized),
      text: pts.map((p) => `${p.group}, ${data.paired ? "pair" : "value"} ${Number(p.index) + 1}`),
      marker: { color: st.color, symbol: st.symbol, size: 8, line: { width: 1, color: chrome.surface } },
      hovertemplate: "%{text}<br>theoretical %{x:.3g}, standardized %{y:.3g}<extra></extra>",
    }, { ds: gi, role: "points", rows: pts.map((p) => Number(p.index)) }));
  }
  return { traces, layout: { showlegend: groups.length > 1, legend: ABOVE } };
}

/** The frequency distribution result of a column analysis (null otherwise). */
export function frequencyOf(result: unknown): R | null {
  return isObj(result) && !result.error && result.analysis === "frequency_distribution" ? result : null;
}

/** Axis titles of a frequency histogram, from the analysis options. */
export function frequencyTitles(options: unknown): { x: string; y: string } {
  const o = (isObj(options) ? options : {}) as Partial<ColumnOptionsState>;
  const tab = o.freqTabulate === "percent" ? "Percent" : o.freqTabulate === "fraction" ? "Fraction" : "Count";
  const cumulative = (o.freqCumulative ?? "none") !== "none";
  return { x: o.freqCumulative === "exact" ? "Value" : "Bin center",
    y: cumulative ? `Cumulative ${tab.toLowerCase()}` : tab };
}

/** Standard normal CDF (Abramowitz & Stegun 7.1.26, |error| < 1.5e-7),
 *  for drawing a fitted cumulative Gaussian (as the results card does). */
function phi(z: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2);
  const e = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592)
    * t * Math.exp(-(z * z) / 2);
  return z >= 0 ? 0.5 * (1 + e) : 0.5 * (1 - e);
}

/** The histogram of a frequency distribution: one bar trace per data set
 *  at the bin centers with the counts (or fractions, percents) of the
 *  frequency table; step lines when cumulative; the fitted Gaussian or
 *  cumulative Gaussian dashed. `dsOf` maps a result data set to its
 *  index among the graph's data sets (the table's, by name). */
export function frequencyFigure(result: unknown, dsOf: (name: string, i: number) => number,
  dark: boolean, scheme: SchemeId): Figure {
  const r = frequencyOf(result);
  if (!r) {
    return { traces: [], layout: {}, message: "A frequency histogram draws a frequency distribution: "
      + "choose Frequency distribution in the analysis" };
  }
  const sets = (Array.isArray(r.datasets) ? r.datasets : []) as R[];
  const fits = (Array.isArray(r.fits) ? r.fits : []) as R[];
  const traces: Trace[] = [];
  const many = sets.length > 1;
  sets.forEach((s, i) => {
    const ds = dsOf(String(s.name), i);
    const { color } = seriesStyle(ds, dark, scheme);
    const xs: number[] = [];
    if (r.exact) {
      const y = r.relative === "fraction" ? s.cumulative_percent.map((p: number) => p / 100)
        : r.relative === "percent" ? s.cumulative_percent : s.cumulative;
      traces.push(tagTrace({ type: "scatter", mode: "lines", x: s.x, y, name: s.name,
        line: { color, shape: "hv", width: 2 } }, { ds, role: "line" }));
      xs.push(...(s.x as number[]));
    } else if (r.cumulative) {
      traces.push(tagTrace({ type: "scatter", mode: "lines", x: r.upper_edges, y: s.y, name: s.name,
        line: { color, shape: "hv", width: 2 } }, { ds, role: "line" }));
      xs.push(...(r.lower_edges as number[]), ...(r.upper_edges as number[]));
    } else {
      traces.push(tagTrace({ type: "bar", x: r.centers, y: s.y, name: s.name,
        width: r.bin_width * (many ? 0.9 : 1),
        marker: { color, opacity: many ? 0.65 : 0.85, line: { width: 0 } },
        hovertemplate: `${s.name}<br>bin %{x:.4g}: %{y}<extra></extra>`,
      }, { ds, role: "bar" }));
      xs.push(...(r.lower_edges as number[]), ...(r.upper_edges as number[]));
    }
    const f = fits[i];
    if (f?.params && xs.length) {
      let lo = Infinity, hi = -Infinity;
      for (const x of xs) { if (x < lo) lo = x; if (x > hi) hi = x; }
      const grid = Array.from({ length: 200 }, (_, k) => lo + (hi - lo) * k / 199);
      const m = f.params.Mean?.value, sd = f.params.SD?.value;
      const y = f.model === "gaussian"
        ? grid.map((x) => f.params.Amplitude.value * Math.exp(-0.5 * ((x - m) / sd) ** 2))
        : grid.map((x) => {
          const pct = 100 * phi((x - m) / sd);
          return r.relative === "fraction" ? pct / 100 : r.relative === "percent" ? pct : pct * s.n / 100;
        });
      traces.push(tagTrace({ type: "scatter", mode: "lines", x: grid, y, name: `${s.name}: fit`,
        showlegend: false, hoverinfo: "skip", line: { color, dash: "dash", width: 2 } },
      { ds, role: "fit" }));
    }
  });
  return { traces, layout: { barmode: "overlay", bargap: 0, showlegend: many, legend: ABOVE } };
}
