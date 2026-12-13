// Unit tests for the factorial ANOVA of a long table (P-130): options,
// levels in the engine's order, cell names, payload and refusals, and the
// two-ticked-sets contrast coefficients. Run: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeTable } from "../../../project/table.ts";
import { setsProblem, setsToCoefficients } from "../../common/customContrasts.ts";
import {
  cellLabels, cellNames, defaultNway, mapContrast, normalizeNway, nwayLevels, nwayPayload, runNway,
} from "../nway.ts";

const ROWS = [["F", "WT", "Chow", "0", "10.1"], ["F", "KO", "Chow", "10", "12.4"], ["M", "WT", "HFD", "1", ""],
  ["M", "KO", "HFD", "0", "13.9"], ["F", "WT", "HFD", "1", "11.0"]];
// cells of Sex x Diet on these rows: F/Chow, F/HFD, M/Chow, M/HFD
const SD = [{ Sex: "F", Diet: "Chow" }, { Sex: "F", Diet: "HFD" }, { Sex: "M", Diet: "Chow" }, { Sex: "M", Diet: "HFD" }];

function table(rows = ROWS) {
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
    customContrasts: [{ name: "c", coefficients: [1, -1, 0, 0], planned: false, cells: SD },
      { name: "no cells", coefficients: [1, -1, 0, 0], planned: true }] }, table());
  const p = nwayPayload(table(), o).payload as any;
  assert.equal(p.analysis, "nway_anova");
  assert.deepEqual(p.data.variables[0], { name: "Weight", values: [10.1, 12.4, null, 13.9, 11] });
  assert.deepEqual(p.data.variables[1], { name: "Sex", values: ["F", "F", "M", "M", "F"] });
  assert.equal(p.options.comparisons, "none");
  assert.deepEqual(p.options.comparison_factors, ["Diet"]);
  // only what the engine reads: the coefficients in its cell order, no labels
  assert.deepEqual(p.options.custom_contrasts, [{ name: "c", planned: false, coefficients: [1, -1, 0, 0] }]);
  assert.deepEqual(nwayPayload(table(), o).refused, [{ name: "no cells",
    reason: "it was saved without the cells it compares; add it again" }]);
  const none = nwayPayload(table(), { ...o, comparisons: "none", customContrasts: [] }).payload as any;
  assert.equal(none.options.comparisons, undefined);
  assert.equal(none.options.custom_contrasts, undefined);
});

test("normalize keeps the cells a contrast was built on, and drops malformed ones", () => {
  const o = normalizeNway({ outcome: "Weight", factors: ["Sex", "Diet"], customContrasts: [
    { name: "a", coefficients: [1, -1, 0, 0], planned: true, cells: SD },
    { name: "b", coefficients: [1, -1, 0, 0], planned: true, cells: SD.slice(1) },
    { name: "c", coefficients: [1, -1, 0, 0], planned: true, cells: [1, 2, 3, 4] }] }, table());
  assert.deepEqual(o.customContrasts?.map((c) => c.cells ?? null), [SD, null, null]);
  assert.deepEqual(cellLabels(["Sex", "Diet"], [["F", "M"], ["Chow", "HFD"]]), SD);
});

test("reordered levels, same number of cells: the contrast still compares the cells it was built on", () => {
  // the rows reversed: Diet's levels now appear HFD first, so the engine's
  // cells are F/HFD, F/Chow, M/HFD, M/Chow
  const back = table([...ROWS].reverse());
  const c = { name: "F: Chow - HFD", coefficients: [1, -1, 0, 0], planned: true, cells: SD };
  const o = normalizeNway({ outcome: "Weight", factors: ["Sex", "Diet"], customContrasts: [c] }, back);
  assert.deepEqual(nwayLevels(back, o), [["F", "M"], ["HFD", "Chow"]]);
  assert.deepEqual(cellNames(nwayLevels(back, o)), ["F / HFD", "F / Chow", "M / HFD", "M / Chow"]);
  const p = nwayPayload(back, o);
  assert.deepEqual((p.payload as any).options.custom_contrasts[0].coefficients, [-1, 1, 0, 0]);
  assert.deepEqual(p.refused, []);
  // the factors in another order: the same cells, found by label
  assert.deepEqual(mapContrast(c, ["Diet", "Sex"], [["Chow", "HFD"], ["F", "M"]]).coefficients, [1, 0, -1, 0]);
});

test("a cell the contrast names is gone, or a new one appears: refused, naming the cells", () => {
  const c = { name: "k", coefficients: [0.5, -0.5, 0.5, -0.5], planned: true, cells: SD };
  assert.deepEqual(mapContrast(c, ["Sex", "Diet"], [["F", "M"], ["Chow", "Fat"]]), {
    reason: "the table no longer has 2 of the cells it compares: Sex F / Diet HFD; Sex M / Diet HFD; "
      + "add it again over the current cells" });
  assert.deepEqual(mapContrast(c, ["Sex", "Diet"], [["F", "M"], ["Chow", "HFD", "Low"]]), {
    reason: "the table now has 2 cells it does not cover: Sex F / Diet Low; Sex M / Diet Low; "
      + "add it again over the current cells" });
  // a factor added: every saved cell lacks it
  assert.match(mapContrast(c, ["Sex", "Diet", "Dose"], [["F", "M"], ["Chow", "HFD"], ["0", "1"]]).reason ?? "",
    /^the table no longer has 4 of the cells it compares: Sex F \/ Diet Chow; /);
  // through the run: the engine never sees it, the result says why
  const renamed = table(ROWS.map((r) => r.map((v) => (v === "HFD" ? "Fat" : v))));
  const seen: any[] = [];
  const r = runNway({ analyze: (p) => { seen.push(p); return { analysis: "nway_anova" }; } }, renamed,
    normalizeNway({ outcome: "Weight", factors: ["Sex", "Diet"], customContrasts: [c] }, renamed));
  assert.equal(seen[0].options.custom_contrasts, undefined);
  assert.deepEqual(r.refused_contrasts, [{ name: "k", reason: "the table no longer has 2 of the cells it compares: "
    + "Sex F / Diet HFD; Sex M / Diet HFD; add it again over the current cells" }]);
});

test("refusals say what to do; a contrast for other cells is reported, not tested", () => {
  const o = normalizeNway({ outcome: "Weight", factors: ["Sex", "Diet"] }, table());
  assert.match(nwayPayload(table(), { ...o, outcome: "" }).error ?? "", /Choose the outcome/);
  assert.match(nwayPayload(table(), { ...o, factors: ["Sex"] }).error ?? "", /two or more factors/);
  assert.match(nwayPayload(table(), { ...o, factors: ["Sex", "Weight"] }).error ?? "", /cannot also be a factor/);
  const seen: any[] = [];
  const r = runNway({ analyze: (p) => { seen.push(p); return { analysis: "nway_anova" }; } }, table(),
    { ...o, customContrasts: [{ name: "old", coefficients: [1, -1], planned: true,
      cells: [{ Sex: "F", Diet: "Chow" }, { Sex: "F", Diet: "HFD" }] }] });
  assert.match((r.refused_contrasts as any)[0].reason, /^the table now has 2 cells it does not cover: Sex M \/ Diet Chow; Sex M \/ Diet HFD;/);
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
