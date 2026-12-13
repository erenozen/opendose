// The results headline's key facts (keyFacts.ts): each figure is the
// string the results table prints, and ambiguous figures are demoted.
// Run: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { keyFacts, paramCI, paramLabel } from "../keyFacts.ts";
import { formatSig } from "../../../types.ts";

const fit = (over: Record<string, unknown> = {}) => ({
  model: "log_inhibitor_variable", equation: "", status: "converged", dependency: {},
  param_order: ["Top", "Bottom", "LogIC50", "HillSlope", "IC50", "Span"],
  params: {
    Top: { value: 99.86, se: 0.7313, ci95: [98.34, 101.4], constrained: false },
    Bottom: { value: 0.9801, se: 0.7445, ci95: [-0.5601, 2.52], constrained: false },
    LogIC50: { value: -6.983, se: 0.01471, ci95: [-7.013, -6.953], constrained: false },
    HillSlope: { value: -1.103, se: 0.03869, ci95: [-1.183, -1.023], constrained: false },
    IC50: { value: 1.04e-7, se: null, ci95: [9.694e-8, 1.115e-7], constrained: false, derived: true },
    Span: { value: 98.88, se: null, ci95: [96.44, 101.3], constrained: false, derived: true },
  },
  goodness: { df: 23, r_squared: 0.9986, ss_res: 59.58, sy_x: 1.61, n_points: 27 },
  ...over,
});

test("a curve fit's headline is its IC50, as the table prints it", () => {
  const k = keyFacts({ analysis: "dose_response", datasets: [{ name: "Drug A", fit: fit() }] }, { xUnit: "M" });
  assert.equal(k?.kind, "figures");
  if (k?.kind !== "figures") return;
  const f = k.items[0].figure!;
  assert.equal(k.items[0].title, "Drug A");
  assert.equal(f.name, "IC50 (M)");
  assert.equal(f.value, formatSig(1.04e-7));
  assert.equal(f.ci, `95% CI ${paramCI(fit().params.IC50 as never)}`);
  assert.deepEqual(f.facts, [`R² ${formatSig(0.9986)}`, "27 points"]);
  assert.equal(f.demoted, undefined);
});

test("a Weibull fit's headline is its ED50, not the e parameter", () => {
  // drc W1.4 on ryegrass (engine/tests/reference/weibull_hormesis.json)
  const p = (value: number, ci95: [number, number] | null = null, derived = false) =>
    ({ value, se: 0.1, ci95, constrained: false, ...(derived ? { derived } : {}) });
  const params = { b: p(2.3933), c: p(0.66045), d: p(7.8059), e: p(3.6001),
    ED10: p(1.4059, [0.8996, 1.912], true), ED50: p(3.0889, [2.7232, 3.4547], true),
    ED90: p(5.1011, [4.144, 6.058], true) };
  const w = fit({
    model: "weibull1", param_order: ["b", "c", "d", "e", "ED10", "ED50", "ED90"],
    params,
  });
  const k = keyFacts({ analysis: "dose_response", datasets: [{ name: "ryegrass", fit: w }] }, { xUnit: "mM" });
  assert.equal(k?.kind, "figures");
  if (k?.kind !== "figures") return;
  assert.equal(k.items[0].figure!.name, "ED50 (mM)");
  assert.equal(k.items[0].figure!.value, formatSig(3.0889));
  assert.equal(k.items[0].figure!.ci, `95% CI ${formatSig(2.7232)} to ${formatSig(3.4547)}`);
  assert.equal(paramLabel("ED90", params.ED90 as never, "mM"), "ED90 (mM)");
  assert.equal(paramLabel("e", params.e as never, "mM"), "e");
});

test("an ambiguous fit's figure is demoted, the reason first", () => {
  const k = keyFacts({ analysis: "dose_response",
    datasets: [{ name: "B", fit: fit({ status: "ambiguous" }) }] });
  assert.equal(k?.kind, "figures");
  if (k?.kind !== "figures") return;
  assert.match(k.items[0].figure!.demoted ?? "", /^Ambiguous fit: .*should not be reported\.$/);
});

test("a data set that failed keeps the table's message", () => {
  const k = keyFacts({ analysis: "dose_response",
    datasets: [{ name: "C", error: "too few points" }] });
  assert.deepEqual(k, { kind: "figures", items: [{ title: "C", error: "Could not fit: too few points" }] });
});

test("a failed analysis is an error headline", () => {
  assert.deepEqual(keyFacts({ error: "the engine stopped" }),
    { kind: "error", message: "Analysis failed: the engine stopped" });
});

test("a t test leads with the difference and its CI, then P", () => {
  const k = keyFacts({ analysis: "ttest", names: ["Treated A", "Control"], difference: 5.2,
    ci_difference: [3.129, 7.271], p_two_tailed: 0.0002 });
  assert.equal(k?.kind, "figures");
  if (k?.kind !== "figures") return;
  const f = k.items[0].figure!;
  assert.equal(f.name, "Difference between means (Treated A − Control)");
  assert.equal(f.value, "5.2");
  assert.equal(f.ci, "95% CI 3.129 to 7.271");
  assert.match(f.facts[0], /^P\b.*\(two-tailed\)$/);
});

test("a one-way ANOVA leads with P, then F", () => {
  const k = keyFacts({ analysis: "anova", kind: "parametric",
    table: { p: 0.0123, F: 6.5, df_between: 2, df_within: 12, r_squared: 0.52 } });
  assert.equal(k?.kind, "figures");
  if (k?.kind !== "figures") return;
  assert.equal(k.items[0].figure!.name, "P value");
  assert.deepEqual(k.items[0].figure!.facts, ["F(2, 12) = 6.5", "R² 0.52"]);
});

test("results no mapper knows show their table first", () => {
  assert.equal(keyFacts({ analysis: "two_way_anova" }), null);
  assert.equal(keyFacts(null), null);
});

test("parameter labels and CIs match the fit table", () => {
  assert.equal(paramLabel("IC50", { value: 1, se: null, ci95: null, constrained: false }, "µM"), "IC50 (µM)");
  assert.equal(paramLabel("Top", { value: 1, se: null, ci95: null, constrained: false, shared: true }, "M"),
    "Top (shared)");
  assert.equal(paramCI({ value: 1, se: 1, ci95: [null as never, 2], constrained: false }), "(very wide) to 2");
});

test("GLMM (P-129): each level's odds ratio against the first, within a group; a fit that did not converge is demoted", () => {
  const r = {
    analysis: "glmm", family: "binomial", group: "herd", n_values: 56, n_groups: 15, ci_level: 0.95,
    factor_names: ["period"], covariates: [], levels: { period: ["1", "2"] }, converged: true, boundary: false,
    fixed_effects: [
      { term: "(Intercept)", estimate: -1.3985, se: 0.2325, z: -6.02, p: 1.8e-9, ci: [-1.85, -0.94] },
      { term: "period: 2", estimate: -0.9923, se: 0.3066, z: -3.236, p: 0.001212, ci: [-1.59, -0.39],
        odds_ratio: 0.37069, odds_ratio_ci: [0.20321, 0.67623] },
    ],
  };
  const k = keyFacts(r) as any;
  assert.equal(k.kind, "figures");
  assert.equal(k.items.length, 1);
  assert.equal(k.items[0].title, "period: 2 vs. 1");
  assert.deepEqual(k.items[0].figure, { name: "Odds ratio", value: "0.3707", ci: "95% CI 0.2032 to 0.6762",
    facts: ["P = 0.001212 (Wald z)", "binomial mixed model, 56 rows, 15 herd groups"] });
  const b = keyFacts({ ...r, boundary: true, family: "poisson",
    fixed_effects: [r.fixed_effects[0], { ...r.fixed_effects[1], rate_ratio: 2, rate_ratio_ci: [1, 4] }] }) as any;
  assert.equal(b.items[0].figure.name, "Rate ratio");
  assert.match(b.items[0].figure.facts[1], /\(boundary fit\)$/);
  const nc = keyFacts({ ...r, converged: false, convergence: "relative gradient 0.03 above 0.002" }) as any;
  assert.match(nc.items[0].figure.demoted, /^The fit did not converge \(relative gradient 0\.03 above 0\.002\): do not report/);
});
