// Unit tests for the grouping-column mixed model's options and payload.
// Run: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeTable } from "../../../project/table.ts";
import {
  defaultMixedGrouping, glmmPayload, isGeneralModel, isGlmm, lmmPayload, mixedGroupingPayload,
  normalizeMixedGrouping, ROW_TITLES, runMixedGrouping,
} from "../mixedGrouping.ts";

function table() {
  const rows = [["WT", "Vehicle", "M1", "11.4"], ["WT", "Vehicle", "M1", "11.3"],
    ["KO", "Drug", "M2", "15.8"], ["KO", "Drug", "M2", ""]];
  const names = ["Genotype", "Treatment", "Mouse", "Area"];
  return normalizeTable({
    type: "multivariable",
    x: rows.map(() => ""),
    datasets: names.map((name, c) => ({
      name, varType: c < 3 ? "categorical" : "continuous", rows: rows.map((r) => [r[c]]),
    })),
  }, "multivariable");
}

test("defaults: grouping found by name, outcome continuous, factors categorical", () => {
  const o = defaultMixedGrouping(table());
  assert.equal(o.grouping, "Mouse");
  assert.equal(o.outcome, "Area");
  assert.equal(o.factor1, "Genotype");
  assert.equal(o.factor2, "Treatment");
  assert.equal(o.unit, "mouse");
});

test("payload: the four variables, factors, grouping and engine options", () => {
  const o = normalizeMixedGrouping({ comparisons: "sidak" }, table());
  const p = mixedGroupingPayload(table(), o).payload as any;
  assert.equal(p.analysis, "mixed_grouping");
  assert.deepEqual(p.options.factors, ["Genotype", "Treatment"]);
  assert.equal(p.options.grouping, "Mouse");
  assert.equal(p.options.unit_name, "mice");
  assert.deepEqual(p.data.variables.find((v: any) => v.name === "Area").values, [11.4, 11.3, 15.8, null]);
  // one factor: the scope falls back to its marginal means
  const one = mixedGroupingPayload(table(), { ...o, factor2: "" }).payload as any;
  assert.deepEqual(one.options.factors, ["Genotype"]);
  assert.equal(one.options.comparison_scope, "a_means");
});

test("payload: missing or clashing roles are explained", () => {
  const o = normalizeMixedGrouping({}, table());
  assert.match(mixedGroupingPayload(table(), { ...o, grouping: "" }).error ?? "", /grouping column/);
  assert.match(mixedGroupingPayload(table(), { ...o, grouping: "Genotype" }).error ?? "", /different variables/);
  const r = runMixedGrouping({ analyze: () => ({ analysis: "mixed_grouping" }) }, table(), o);
  assert.equal(r.outcome, "Area");
});

// ------------------------------------------------ P-87: the general model

function animals() {
  const rows = [["WT", "M1", "S1", "20.1", "21.5"], ["WT", "M1", "S2", "18.4", "20.2"],
    ["KO", "M2", "S1", "22.3", "23.9"], ["KO", "M2", "S1", "19.0", ""]];
  const names = ["Genotype", "Animal", "Slice", "Size", "Current"];
  return normalizeTable({
    type: "multivariable",
    x: rows.map(() => ""),
    datasets: names.map((name, c) => ({
      name, varType: c < 3 ? "categorical" : "continuous", rows: rows.map((r) => [r[c]]),
    })),
  }, "multivariable");
}

test("general model: older options stay the grouping-column ANOVA", () => {
  const o = normalizeMixedGrouping({ comparisons: "sidak" }, table());
  assert.equal(isGeneralModel(o), false);
  assert.equal("covariates" in o || "subgroup" in o || "slopes" in o, false);
  assert.equal((mixedGroupingPayload(table(), o).payload as any).analysis, "mixed_grouping");
});

test("general model: nested level, covariate and random slope go to the lmm handler", () => {
  const o = normalizeMixedGrouping({
    outcome: "Current", factor1: "Genotype", factor2: "", grouping: "Animal", subgroup: "Slice",
    covariates: ["Size"], slopes: ["Size", "Nope"], mixedDdf: "satterthwaite",
  }, animals());
  assert.deepEqual(o.slopes, ["Size"]);
  assert.equal(isGeneralModel(o), true);
  const p = mixedGroupingPayload(animals(), o).payload as any;
  assert.equal(p.analysis, "lmm");
  assert.deepEqual(p.options.factors, ["Genotype"]);
  assert.deepEqual(p.options.covariates, ["Size"]);
  assert.deepEqual(p.options.slopes, ["Size"]);
  assert.equal(p.options.slope_structure, "correlated");
  assert.equal(p.options.group, "Animal");
  assert.equal(p.options.subgroup, "Slice");
  assert.equal(p.options.ddf, "satterthwaite");
  assert.equal(p.options.comparison_scope, "a_means");
  assert.deepEqual(p.data.variables.map((v: any) => v.name), ["Current", "Genotype", "Size", "Animal", "Slice"]);
  assert.deepEqual(p.data.variables.find((v: any) => v.name === "Size").values, [20.1, 18.4, 22.3, 19]);
  assert.deepEqual(p.data.variables.find((v: any) => v.name === "Current").values, [21.5, 20.2, 23.9, null]);
});

test("general model: containment df become Kenward-Roger; covariates only need no factor", () => {
  const o = normalizeMixedGrouping({ outcome: "Current", factor1: "", factor2: "", grouping: "Animal",
    covariates: ["Size"] }, animals());
  const p = lmmPayload(animals(), o).payload as any;
  assert.equal(p.options.ddf, "kenward_roger");
  assert.deepEqual(p.options.factors, []);
  assert.equal(p.options.comparisons, null);
  assert.match(lmmPayload(animals(), { ...o, covariates: [] }).error ?? "", /factor .* or a covariate/);
  assert.match(lmmPayload(animals(), { ...o, subgroup: "Animal" }).error ?? "", /different variables/);
  assert.match(lmmPayload(animals(), { ...o, subgroup: "Gone" }).error ?? "", /nested level again/);
});

// P-129: binomial and Poisson outcomes (engine glmm)
function herds() {
  const rows = [["1", "1", "2", "14", "1.5"], ["1", "2", "3", "12", "1.0"], ["2", "1", "8", "22", "2.0"],
    ["2", "2", "", "16", "1.2"]];
  const names = ["Herd", "Period", "Incidence", "Size", "Months"];
  return normalizeTable({
    type: "multivariable",
    x: rows.map(() => ""),
    datasets: names.map((name, c) => ({
      name, varType: c < 2 ? "categorical" : "continuous", rows: rows.map((r) => [r[c]]),
    })),
  }, "multivariable");
}

test("glmm: outcome type, totals and nAGQ are stored only once chosen", () => {
  const plain = normalizeMixedGrouping({}, herds());
  assert.equal(isGlmm(plain), false);
  assert.equal("outcomeType" in plain, false);
  assert.equal("nAgq" in plain, false);
  const o = normalizeMixedGrouping({ outcomeType: "binomial", outcome: "Incidence", totals: "Size",
    factor1: "Period", factor2: "", grouping: "Herd", nAgq: 9, covariates: ["Months"] }, herds());
  assert.equal(isGlmm(o), true);
  assert.equal(isGeneralModel(o), false);
  assert.equal(o.totals, "Size");
  assert.equal(o.nAgq, 9);
  assert.equal(normalizeMixedGrouping({ outcomeType: "binomial", nAgq: 7 }, herds()).nAgq, undefined);
  assert.equal(normalizeMixedGrouping({ outcomeType: "gamma" }, herds()).outcomeType, undefined);
});

test("glmm payload: binomial with totals, Poisson with exposure", () => {
  const o = normalizeMixedGrouping({ outcomeType: "binomial", outcome: "Incidence", totals: "Size",
    factor1: "Period", factor2: "", grouping: "Herd", exposure: "Months" }, herds());
  const p = mixedGroupingPayload(herds(), o).payload as any;
  assert.equal(p.analysis, "glmm");
  assert.deepEqual(p.options, { family: "binomial", outcome: "Incidence", group: "Herd", factors: ["Period"],
    covariates: [], totals: "Size", n_agq: 1, ci_level: o.ciLevel });
  assert.deepEqual(p.data.variables.map((v: any) => v.name), ["Incidence", "Size", "Period", "Herd"]);
  assert.deepEqual(p.data.variables[0].values, [2, 3, 8, null]);
  assert.deepEqual(p.data.variables[3].values, ["1", "1", "2", "2"]);
  const q = glmmPayload(herds(), { ...o, outcomeType: "poisson", totals: "Size", exposure: "Months", nAgq: 25 })
    .payload as any;
  assert.equal(q.options.family, "poisson");
  assert.equal(q.options.exposure, "Months");
  assert.equal(q.options.totals, undefined);
  assert.equal(q.options.n_agq, 25);
  assert.deepEqual(q.data.variables.map((v: any) => v.name), ["Incidence", "Months", "Period", "Herd"]);
  const bin = glmmPayload(herds(), { ...o, totals: undefined }).payload as any;
  assert.equal(bin.options.totals, undefined);
});

test("glmm payload refusals say what to do", () => {
  const o = normalizeMixedGrouping({ outcomeType: "binomial", outcome: "Incidence", totals: "Size",
    factor1: "Period", factor2: "", grouping: "Herd" }, herds());
  assert.match(glmmPayload(herds(), { ...o, outcome: "" }).error ?? "", /number positive, or 0 or 1/);
  assert.match(glmmPayload(herds(), { ...o, outcomeType: "poisson", outcome: "" }).error ?? "", /the count/);
  assert.match(glmmPayload(herds(), { ...o, subgroup: "Months" }).error ?? "",
    /one random intercept: set the nested level to None/);
  assert.match(glmmPayload(herds(), { ...o, totals: "Gone" }).error ?? "", /total counted again/);
  assert.match(glmmPayload(herds(), { ...o, totals: "Incidence" }).error ?? "", /different variables/);
  assert.match(glmmPayload(herds(), { ...o, factor1: "" }).error ?? "", /a factor .* or a covariate/);
  assert.match(glmmPayload(herds(), { ...o, outcome: ROW_TITLES }).error ?? "", /Row titles/);
});
