// Radar chart data (radarData.ts). Run: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeTable } from "../../../project/table.ts";
import { legendSentence, plottedClause } from "../../../graph/legend.ts";
import { G_RADAR, radarData } from "../radarData.ts";

test("one spoke per row with values, one series per data set (means)", () => {
  const t = normalizeTable({ type: "grouped", subcolumnFormat: "replicates", rowTitles: ["Speed", "", "Grip", "Memory"],
    datasets: [{ name: "WT", rows: [["4", "6"], ["", ""], ["3", "3"], ["8", "10"]] },
      { name: "KO", rows: [["2", "2"], ["", ""], ["5", ""], ["6", "6"]] }] });
  const r = radarData(t);
  assert.deepEqual(r.spokes, ["Speed", "Grip", "Memory"]);
  assert.deepEqual(r.series.map((s) => [s.name, s.r]), [["WT", [5, 3, 9]], ["KO", [2, 5, 6]]]);
});

test("the figure legend names the means only: no error bars, no single values", () => {
  const t = normalizeTable({ type: "grouped", subcolumnFormat: "replicates", rowTitles: ["Speed", "Grip", "Memory"],
    datasets: [{ name: "WT", rows: [["4", "6"], ["3", "3"], ["8", "10"]] }] });
  const g = { graphType: G_RADAR, settings: { titles: { x: "", y: "" }, scheme: "default" as const } };
  assert.equal(plottedClause(g, t), "Mean.");
  assert.equal(legendSentence(g, t), "Mean. n = 2 per group.");
});
