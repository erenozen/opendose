// Residual QQ plots and frequency histograms as graph sheets (P-70): the
// traces come from the result the results sheet shows, tagged for the
// format layer. Run: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  frequencyFigure, frequencyTitles, qqFigure, residualCheckOf, residualGroupNames,
} from "../residualGraphs.ts";
import { CHROME_LIGHT } from "../../../lib/palette.ts";
import { traceTag, type Trace } from "../../../graph/apply.ts";
import type { DataTableModel } from "../../../project/types.ts";

const table = (names: string[]) => ({ type: "column",
  datasets: names.map((name) => ({ name, rows: [["1"]] })) } as unknown as DataTableModel);

test("residualGroupNames follows the residual check of each test", () => {
  const t = table(["Control", "Drug A", "Drug B"]);
  assert.deepEqual(residualGroupNames(t, { analysis: "ttest", ttestKind: "unpaired", datasetA: 0, datasetB: 2 }),
    ["Control", "Drug B"]);
  assert.deepEqual(residualGroupNames(t, { analysis: "ttest", ttestKind: "welch", datasetA: 1, datasetB: 0 }),
    ["Drug A", "Control"]);
  assert.deepEqual(residualGroupNames(t, { analysis: "ttest", ttestKind: "paired" }), ["Differences"]);
  assert.deepEqual(residualGroupNames(table(["Before", "After"]), { analysis: "rm_anova" }), ["Differences"]);
  assert.deepEqual(residualGroupNames(t, { analysis: "anova" }), ["Control", "Drug A", "Drug B"]);
  assert.deepEqual(residualGroupNames(table(["", "B"]), null), ["Data set 1", "B"]);
});

// The residual check of an unpaired t test as the engine returns it
// (residuals.column_residuals): group 0 has three values in the QQ plot,
// group 1 two, one point has no theoretical quantile (left out).
const check = { residual_check: {
  paired: false, points: [
    { group: "A", group_index: 0, index: 0, theoretical: -1.2, standardized: -1.0 },
    { group: "A", group_index: 0, index: 1, theoretical: 0.0, standardized: 0.1 },
    { group: "A", group_index: 0, index: 2, theoretical: 1.2, standardized: 2.6 },
    { group: "B", group_index: 1, index: 0, theoretical: -0.6, standardized: -0.4 },
    { group: "B", group_index: 1, index: 1, theoretical: 0.6, standardized: 0.5 },
    { group: "B", group_index: 1, index: 2, theoretical: null, standardized: null },
  ] } };

test("qqFigure: one tagged trace per group and the y = x line over all points", () => {
  const f = qqFigure(check, ["A", "B"], CHROME_LIGHT, false, "default" as never);
  assert.equal(f.message, undefined);
  const [line, a, b] = f.traces as unknown as (Trace & { x: number[]; y: number[] })[];
  assert.deepEqual(traceTag(line), { ds: -1, role: "decor" });
  assert.deepEqual(line.x, [-2, 2.6], "from -2 (or lower) to the largest value");
  assert.deepEqual(line.y, [-2, 2.6]);
  assert.equal(traceTag(a)?.ds, 0);
  assert.equal(traceTag(a)?.role, "points");
  assert.deepEqual(a.x, [-1.2, 0, 1.2]);
  assert.deepEqual(a.y, [-1, 0.1, 2.6]);
  assert.equal(traceTag(b)?.ds, 1);
  assert.equal(b.y.length, 2, "a point without a quantile is not drawn");
  assert.equal(f.layout.showlegend, true);
});

test("qqFigure: a message, never an empty graph, when there is nothing to plot", () => {
  assert.match(qqFigure({ analysis: "ttest" }, [], CHROME_LIGHT, false, "default" as never).message!,
    /t tests and ANOVAs/);
  assert.equal(qqFigure({ residual_check: { unavailable: "Too few values" } }, [], CHROME_LIGHT, false,
    "default" as never).message, "Too few values");
  assert.equal(residualCheckOf({ error: "x", residual_check: {} }), null);
});

// A frequency distribution with two data sets (engine frequency_distribution).
const freq = { analysis: "frequency_distribution", bin_width: 2, centers: [1, 3, 5],
  lower_edges: [0, 2, 4], upper_edges: [2, 4, 6],
  datasets: [{ name: "Drug", y: [1, 4, 2], n: 7 }, { name: "Control", y: [3, 2, 0], n: 5 }] };

test("frequencyFigure: the bars are the frequency table, on the table's data sets", () => {
  const dsOf = (name: string) => ["Control", "Drug"].indexOf(name);
  const f = frequencyFigure(freq, dsOf, false, "default" as never);
  const [drug, control] = f.traces as unknown as (Trace & { x: number[]; y: number[]; width: number; type: string })[];
  assert.equal(drug.type, "bar");
  assert.deepEqual(drug.x, [1, 3, 5]);
  assert.deepEqual(drug.y, [1, 4, 2]);
  assert.deepEqual(traceTag(drug), { ds: 1, role: "bar" });
  assert.deepEqual(control.y, [3, 2, 0]);
  assert.equal(traceTag(control)?.ds, 0);
  assert.equal(drug.width, 1.8, "two data sets overlap at 90% of the bin width");
  assert.equal(f.layout.barmode, "overlay");
  const cum = frequencyFigure({ ...freq, cumulative: true }, dsOf, false, "default" as never);
  assert.equal(traceTag(cum.traces[0] as unknown as Trace)?.role, "line");
  assert.deepEqual((cum.traces[0] as unknown as { x: number[] }).x, [2, 4, 6], "steps at the upper edges");
  assert.match(frequencyFigure({ analysis: "ttest" }, dsOf, false, "default" as never).message!,
    /Frequency distribution/);
});

test("frequencyTitles follow the tabulation", () => {
  assert.deepEqual(frequencyTitles({}), { x: "Bin center", y: "Count" });
  assert.deepEqual(frequencyTitles({ freqTabulate: "percent", freqCumulative: "binned" }),
    { x: "Bin center", y: "Cumulative percent" });
  assert.deepEqual(frequencyTitles({ freqCumulative: "exact", freqTabulate: "fraction" }),
    { x: "Value", y: "Cumulative fraction" });
});
