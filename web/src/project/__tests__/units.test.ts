// P-81: a Y unit on a table. Which reported quantity carries which unit
// (none is invented: a Hill slope or a log parameter has none), the axis
// title, and the data model: older files and share links open unchanged,
// a unit survives save and open, .pzfx export says it is left out.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  cleanUnit, fitParamUnitKind, setYUnit, statLabel, statUnitKind, takesYUnit, withUnit,
  withYUnitTitle, yAxisTitle,
} from "../units.ts";
import { paramLabel } from "../../components/answer/keyFacts.ts";
import { sequentialIds } from "../ids.ts";
import { makeDataSheet, makeProject } from "../ops.ts";
import { parseProjectFile, projectFromJson, serializeProject } from "../persist.ts";
import { DEFAULT_PREFS, projectPrefs } from "../prefs.ts";
import { emptyTable, normalizeTable } from "../table.ts";
import { makeFragment, readFragment } from "../../share/link.ts";
import { pzfxSelection } from "../../share/pzfx.ts";
import type { DataSheet } from "../types.ts";

const prefs = projectPrefs(DEFAULT_PREFS);
const fixture = (name: string) =>
  readFileSync(new URL(`../../../e2e-fixtures/stage/${name}`, import.meta.url), "utf8");

test("the unit of every fitted parameter kind", () => {
  const table: [string, "x" | "y" | "none"][] = [
    // levels of the curve, in Y units
    ["Top", "y"], ["Bottom", "y"], ["Span", "y"], ["Plateau", "y"], ["Y0", "y"], ["Bmax", "y"],
    ["Vmax", "y"], ["Baseline", "y"], ["Amplitude", "y"], ["Yintercept", "y"],
    // concentrations, in X units
    ["IC50", "x"], ["EC50", "x"], ["EC80", "x"], ["Km", "x"], ["Kd", "x"], ["Ki", "x"],
    ["AbsoluteIC50", "x"], ["IC50_HiAff", "x"],
    // no unit: slopes, logs, exponents, fractions, rate constants
    ["HillSlope", "none"], ["LogIC50", "none"], ["LogEC50", "none"], ["LogKi", "none"],
    ["SchildSlope", "none"], ["pA2", "none"], ["Frac", "none"], ["PercentFast", "none"],
    ["K", "none"], ["Slope", "none"], ["S", "none"], ["Tau", "none"], ["HalfLife", "none"],
  ];
  for (const [name, kind] of table) assert.equal(fitParamUnitKind(name), kind, name);
});

test("the unit of every statistic kind", () => {
  const y = ["Minimum", "Maximum", "Median", "25% percentile", "75% percentile (rank (n + 1)p)",
    "Mean", "SD", "SEM", "95% CI of mean", "Geometric mean", "Sum", "Interquartile range",
    "Harmonic mean", "Mode", "Trimmed mean (K = 1)", "Mean of Control",
    "Difference between means (A − B)", "95% CI of difference", "Mean of differences (A − B)",
    "Median of A", "Hodges-Lehmann difference", "CI of the median", "Discrepancy (95% CI)"];
  const none = ["n", "CV", "Skewness", "Kurtosis", "Geometric SD factor", "t, df", "P value (two-tailed)",
    "Sum of ranks in A, B", "Sum of positive, negative ranks", "Mean of log10(ratio)",
    "Ratio t test (geometric mean / hypothetical)", "Shapiro-Wilk", "F test (variances)",
    "Mann-Whitney U", "Pairing effectiveness", "One-sample t vs 5"];
  for (const l of y) assert.equal(statUnitKind(l), "y", l);
  for (const l of none) assert.equal(statUnitKind(l), "none", l);
  assert.equal(statLabel("Mean", "ng/mL"), "Mean (ng/mL)");
  assert.equal(statLabel("Discrepancy (95% CI)", "ng/mL"), "Discrepancy (95% CI; ng/mL)");
  assert.equal(statLabel("Skewness", "ng/mL"), "Skewness");
  assert.equal(statLabel("Mean", undefined), "Mean");
});

test("fit table labels: Top in Y units, IC50 in X units, HillSlope and LogIC50 without", () => {
  const e = { value: 1, se: null, ci95: null, constrained: false };
  assert.equal(paramLabel("Top", e, "µM", "ng/mL"), "Top (ng/mL)");
  assert.equal(paramLabel("Span", e, "µM", "ng/mL"), "Span (ng/mL)");
  assert.equal(paramLabel("IC50", e, "µM", "ng/mL"), "IC50 (µM)");
  assert.equal(paramLabel("HillSlope", e, "µM", "ng/mL"), "HillSlope");
  assert.equal(paramLabel("LogIC50", e, "µM", "ng/mL"), "LogIC50");
  assert.equal(paramLabel("Top", { ...e, shared: true } as never, "µM", "ng/mL"), "Top (ng/mL) (shared)");
  // without a Y unit, exactly as before (the pinned labels)
  assert.equal(paramLabel("Top", e, "M"), "Top");
  assert.equal(paramLabel("IC50", e, "M"), "IC50 (M)");
});

test("the Y axis title carries the unit only where it titles the values", () => {
  const t = { yTitle: "", yUnit: "ng/mL" };
  assert.equal(yAxisTitle("Response", t), "Response (ng/mL)");
  assert.equal(yAxisTitle("Value", t), "Value (ng/mL)");
  assert.equal(yAxisTitle("IL-6", { yTitle: "IL-6", yUnit: "pg/mL" }), "IL-6 (pg/mL)");
  // counts, percentages, folds, statistics of the values, a title with a unit
  for (const other of ["Percent survival", "Count", "Fold change vs control", "Inhibition (%)",
    "Normalized response (%)", "Normalized response", "Number of repeats", "Area under the curve",
    "log(DR − 1)", ""]) {
    assert.equal(yAxisTitle(other, t), other, other);
  }
  assert.equal(yAxisTitle("IL-6, pg/mL", { yTitle: "IL-6, pg/mL", yUnit: "pg/mL" }), "IL-6, pg/mL");
  assert.equal(yAxisTitle("Response", { yTitle: "" }), "Response");
  const auto = { x: "Dose", y: "Response" };
  assert.equal(withYUnitTitle(auto, { yTitle: "" }), auto, "same object without a unit");
  assert.deepEqual(withYUnitTitle(auto, t), { x: "Dose", y: "Response (ng/mL)" });
});

test("a unit as typed is tidied; blank removes it; tables of counts and codes take none", () => {
  assert.equal(cleanUnit("  (ng/mL) "), "ng/mL");
  assert.equal(cleanUnit("[µM]"), "µM");
  assert.equal(cleanUnit("mg  per   kg"), "mg per kg");
  assert.equal(cleanUnit("x".repeat(40)).length, 24);
  const t = emptyTable("column");
  assert.equal(setYUnit(t, " ng/mL ").yUnit, "ng/mL");
  assert.equal("yUnit" in setYUnit(setYUnit(t, "%"), "  "), false);
  assert.equal(setYUnit(t, ""), t, "no change, same object");
  assert.equal(withUnit("Y", "ng/mL"), "Y (ng/mL)");
  assert.deepEqual(["xy", "column", "grouped", "nested", "partsofwhole"].map(takesYUnit), [true, true, true, true, true]);
  assert.deepEqual(["contingency", "survival", "multivariable"].map(takesYUnit), [false, false, false]);
});

// Keys a table had before P-81: an older file opens with exactly these.
const KEYS_BEFORE = new Set(["type", "x", "xTitle", "xFormat", "xUnit", "yTitle", "rowTitles", "datasets",
  "subcolumnFormat", "replicateLayout", "xExcluded", "decimals", "xTimeUnit", "xDateOrder",
  "xElapsedTwoPart", "factorNames", "replicates"]);

test("a project saved before the change opens unchanged (no Y unit appears)", () => {
  for (const name of ["interpolation.json", "fit-summary.json", "box-plot.json"]) {
    const text = fixture(name);
    assert.equal(text.includes("yUnit"), false);
    const p = parseProjectFile(text, { prefs, ids: sequentialIds() });
    const tables = p.sheets.filter((s): s is DataSheet => s.kind === "data").map((s) => s.table);
    assert.ok(tables.length > 0, name);
    for (const t of tables) {
      assert.equal("yUnit" in t, false, name);
      for (const k of Object.keys(t)) assert.ok(KEYS_BEFORE.has(k), `${name}: ${k}`);
    }
    // saving and opening again gives the same project, still without one
    const again = serializeProject(p);
    assert.equal(again.includes("yUnit"), false);
    assert.equal(serializeProject(parseProjectFile(again, { prefs, ids: sequentialIds() })), again);
  }
});

test("a Y unit survives save and open, and a share link", () => {
  const t = { ...emptyTable("xy"), yUnit: "ng/mL" };
  const p = makeProject(prefs, [makeDataSheet("d1", "Standards", t)], "Units");
  const q = parseProjectFile(serializeProject(p), { prefs, ids: sequentialIds() });
  assert.equal((q.sheets[0] as DataSheet).table.yUnit, "ng/mL");
  const link = (x: typeof p) => { const f = makeFragment(x); assert.ok(f.ok); return f.fragment; };
  const opened = projectFromJson(readFragment(link(p)), { prefs, ids: sequentialIds() });
  assert.equal((opened.sheets[0] as DataSheet).table.yUnit, "ng/mL");
  // a share link made before the change: no unit, as before
  const old = makeProject(prefs, [makeDataSheet("d1", "Standards", emptyTable("xy"))], "Units");
  const openedOld = projectFromJson(readFragment(link(old)), { prefs, ids: sequentialIds() });
  assert.equal("yUnit" in (openedOld.sheets[0] as DataSheet).table, false);
  // junk is dropped, a bracketed unit tidied
  assert.equal("yUnit" in normalizeTable({ type: "column", yUnit: 5 }), false);
  assert.equal(normalizeTable({ type: "column", yUnit: " (%) " }).yUnit, "%");
});

test(".pzfx export: Prism files have no Y unit, so the export says it is left out", () => {
  const p = makeProject(prefs, [
    makeDataSheet("d1", "Standards", { ...emptyTable("xy"), yUnit: "ng/mL" }),
    makeDataSheet("d2", "Plain", emptyTable("column")),
  ], "Units");
  const s = pzfxSelection(p);
  assert.deepEqual(s.tables.map((x) => x.title), ["Standards", "Plain"]);
  assert.equal(s.notes.length, 1);
  assert.match(s.notes[0], /Standards.*ng\/mL/);
});
