// Unit tests for the factorial ANOVA of a long table (P-130): options,
// levels in the engine's order, cell names, payload and refusals, and the
// two-ticked-sets contrast coefficients. Run: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeTable } from "../../../project/table.ts";
import { setsProblem, setsToCoefficients } from "../../common/customContrasts.ts";
import { cellNames, defaultNway, normalizeNway, nwayLevels, nwayPayload, runNway } from "../nway.ts";

function table() {
  const rows = [["F", "WT", "Chow", "0", "10.1"], ["F", "KO", "Chow", "10", "12.4"], ["M", "WT", "HFD", "1", ""],
    ["M", "KO", "HFD", "0", "13.9"], ["F", "WT", "HFD", "1", "11.0"]];
  const names = ["Sex", "Genotype", "Diet", "Dose", "Weight"];
  return normalizeTable({
    type: "multivariable",
    x: rows.map(() => ""),
    datasets: names.map((name, c) => ({
      name, varType: c < 3 ? "categorical" : "continuous", rows: rows.map((r) => [r[c]]),
    })),
  }, "multivariable");
}

test("defaults: the outcome by name, the text columns as factors", () => {
  const o = defaultNway(table());
  assert.equal(o.outcome, "Weight");
  assert.deepEqual(o.factors, ["Sex", "Genotype", "Diet"]);
  assert.equal(o.comparisons, "tukey");
});

test("normalize keeps well-formed options only", () => {
  const o = normalizeNway({ outcome: "Weight", factors: ["Sex", "Dose", "Sex", 3], comparisons: "scheffe",
    customContrasts: [{ name: "a", coefficients: [1, -1], planned: true }, { coefficients: ["x"] }],
    ciLevel: 7 }, table());
  assert.deepEqual(o.factors, ["Sex", "Dose"]);
  assert.equal(o.comparisons, "tukey");
  assert.equal(o.customContrasts?.length, 1);
  assert.equal(o.ciLevel, 0.95);
  assert.equal("compareFactors" in o, false);
});

test("levels follow first appearance among the rows the engine keeps; cells the first factor slowest", () => {
  const o = normalizeNway({ outcome: "Weight", factors: ["Sex", "Dose"] }, table());
  // row 3 (M, 1) has no outcome, so Dose's levels are 0, 10, 1 (row 5)
  assert.deepEqual(nwayLevels(table(), o), [["F", "M"], ["0", "10", "1"]]);
  assert.deepEqual(cellNames([["F", "M"], ["0", "10", "1"]]),
    ["F / 0", "F / 10", "F / 1", "M / 0", "M / 10", "M / 1"]);
  assert.deepEqual(cellNames([]), []);
});

test("payload: outcome as numbers, factors as labels, comparisons and contrasts", () => {
  const o = normalizeNway({ outcome: "Weight", factors: ["Sex", "Diet"], comparisons: "fisher",
    compareFactors: ["Diet", "Gone"],
    customContrasts: [{ name: "c", coefficients: [1, -1, 0, 0], planned: false },
      { name: "stale", coefficients: [1, -1], planned: true }] }, table());
  const p = nwayPayload(table(), o).payload as any;
  assert.equal(p.analysis, "nway_anova");
  assert.deepEqual(p.data.variables[0], { name: "Weight", values: [10.1, 12.4, null, 13.9, 11] });
  assert.deepEqual(p.data.variables[1], { name: "Sex", values: ["F", "F", "M", "M", "F"] });
  assert.equal(p.options.comparisons, "none");
  assert.deepEqual(p.options.comparison_factors, ["Diet"]);
  assert.equal(p.options.custom_contrasts.length, 1);
  assert.equal(p.options.custom_contrasts[0].name, "c");
  const none = nwayPayload(table(), { ...o, comparisons: "none", customContrasts: [] }).payload as any;
  assert.equal(none.options.comparisons, undefined);
  assert.equal(none.options.custom_contrasts, undefined);
});

test("refusals say what to do; stale contrasts are reported", () => {
  const o = normalizeNway({ outcome: "Weight", factors: ["Sex", "Diet"] }, table());
  assert.match(nwayPayload(table(), { ...o, outcome: "" }).error ?? "", /Choose the outcome/);
  assert.match(nwayPayload(table(), { ...o, factors: ["Sex"] }).error ?? "", /two or more factors/);
  assert.match(nwayPayload(table(), { ...o, factors: ["Sex", "Weight"] }).error ?? "", /cannot also be a factor/);
  const seen: any[] = [];
  const r = runNway({ analyze: (p) => { seen.push(p); return { analysis: "nway_anova" }; } }, table(),
    { ...o, customContrasts: [{ name: "old", coefficients: [1, -1], planned: true }] });
  assert.equal(r.stale_contrasts, 1);
  assert.equal(seen.length, 1);
  assert.deepEqual(runNway({ analyze: () => assert.fail("not called") }, table(), { ...o, factors: [] }),
    { error: "Tick two or more factors (the conditions each value was measured under)" });
});

test("two ticked sets give the difference of their averages", () => {
  const c = setsToCoefficients([1, 0, 2, 1, 2, 2]);
  assert.deepEqual(c.map((x) => Number(x.toFixed(6))), [0.5, 0, -0.333333, 0.5, -0.333333, -0.333333]);
  assert.ok(Math.abs(c.reduce((a, b) => a + b, 0)) < 1e-12);
  assert.equal(setsProblem([1, 0, 2]), null);
  assert.equal(setsProblem([1, 1, 0]), "Tick at least one mean in each set");
});
