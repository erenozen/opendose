// "Analyze other tables like this…" (wand.ts wandTargets / wandCopyMany).
// Run: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { wandCopyMany, wandTargets } from "../wand.ts";
import type { Project } from "../types.ts";

let n = 0;
const ids = () => `id${++n}`;
const table = (type: string) => ({ type, x: [""], rowTitles: [""], datasets: [], xTitle: "X", yTitle: "Y" });
const project = {
  title: "P", prefs: {}, sheets: [
    { id: "gapdh", kind: "data", name: "GAPDH", table: table("column") },
    { id: "r1", kind: "results", name: "t test of GAPDH", parentId: "gapdh", analysis: "column", options: { analysis: "t_test" } },
    { id: "g1", kind: "graph", name: "Graph of GAPDH", parentId: "gapdh", resultsId: "r1", graphType: "bar",
      settings: { titles: { x: "", y: "" }, scheme: "default", format: { title: "Fold change" } } },
    { id: "actb", kind: "data", name: "ACTB", table: table("column") },
    { id: "il6", kind: "data", name: "IL6", table: table("column") },
    { id: "xy", kind: "data", name: "Curve", table: table("xy") },
  ],
} as unknown as Project;

test("targets: other tables of the same type", () => {
  assert.deepEqual(wandTargets(project, "gapdh").map((s) => s.name), ["ACTB", "IL6"]);
  assert.deepEqual(wandTargets(project, "actb"), []);   // no analyses to copy
});

test("each target gets the analysis (options) and its graph (format)", () => {
  const r = wandCopyMany(project, "gapdh", ["actb", "il6"], ids);
  const res = r.project.sheets.filter((s) => s.kind === "results");
  assert.deepEqual(res.map((s) => [s.name, (s as { parentId: string }).parentId]),
    [["t test of GAPDH", "gapdh"], ["t test of ACTB", "actb"], ["t test of IL6", "il6"]]);
  const g = r.project.sheets.filter((s) => s.kind === "graph" && s.parentId === "il6")[0] as never as
    { resultsId: string; settings: { format: { title: string } } };
  assert.equal(g.settings.format.title, "Fold change");
  assert.equal((r.project.sheets.find((s) => s.id === g.resultsId) as { parentId?: string } | undefined)?.parentId, "il6");
  assert.equal(r.created.length, 4);
});
