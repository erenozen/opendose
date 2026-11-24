// Split a long table into families (P-77): the rule that groups values,
// the groups a column makes, the rows each family gets, and the families
// themselves (a copy of the source family, or another family filled with
// the rows). The table is the e2e screen (engine/tests/reference/
// split_ic50.py): six compounds, one value excluded, one row with no
// compound. Run: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { findGroup } from "../../project/groups.ts";
import { sequentialIds } from "../../project/ids.ts";
import { familyChildren, findSheet } from "../../project/ops.ts";
import { parseProjectFile } from "../../project/persist.ts";
import { DEFAULT_PREFS } from "../../project/prefs.ts";
import {
  columnValues, familyName, keyOf, keyRule, splitPlan, subsetGrid, subsetTable,
} from "../../project/splitTable.ts";
import { applyTemplate } from "../../project/templates.ts";
import { pickRows } from "../../project/table.ts";
import type { DataSheet, DataTableModel, Project } from "../../project/types.ts";
import { familyTarget, selfTarget, splitIntoFamilies, type AddFamily } from "../splitRun.ts";

const ref = JSON.parse(readFileSync(new URL("../../../../engine/tests/reference/split_ic50.json", import.meta.url), "utf8"));
const load = (): Project => parseProjectFile(
  readFileSync(new URL("../../../e2e-fixtures/stage/split-screen.json", import.meta.url), "utf8"),
  { prefs: DEFAULT_PREFS, ids: sequentialIds("L") });
const sheetNamed = (p: Project, name: string) => p.sheets.find((s) => s.name === name) as DataSheet;
const add: AddFamily = (p, t, name, ids, withData) => applyTemplate(p, t, name, ids, { withData });
const COMPOUNDS = ["Cpd A", "Cpd B", "Cpd C", "Cpd D", "Cpd E", "Cpd F"];

/** (x, y, excluded) of every value of an XY table's first data set. */
const points = (t: DataTableModel) => t.x.flatMap((x, r) => t.datasets[0].rows[r]
  .map((y, s) => [x, y, !!t.datasets[0].excluded?.includes(`${r}:${s}`)] as const)
  .filter(([, y]) => y.trim() !== "").map(([a, y, e]) => `${Number(a)}|${Number(y)}|${e}`)).sort();

test("the rule: numbers as numbers when every value is one, else exact text; blanks match nothing", () => {
  assert.equal(keyRule(["7", "07", "7.0", " 8 "]), "number");
  assert.equal(keyOf("07", "number"), keyOf("7.0", "number"));
  assert.equal(keyOf("-0", "number"), keyOf("0", "number"));
  assert.equal(keyRule(["7", "M7"]), "text");
  assert.notEqual(keyOf("07", "text"), keyOf("7", "text"));
  assert.notEqual(keyOf("m01", "text"), keyOf("M01", "text"));
  assert.equal(keyOf(" M01 ", "text"), keyOf("M01", "text"));
  assert.equal(keyOf("   ", "text"), null);
  assert.equal(keyRule(["", " "]), "text");
});

test("Compound makes six groups in table order, 27 rows each, the row with no compound in none", () => {
  const s = sheetNamed(load(), "Screen");
  const plan = splitPlan(s.table, 1);
  assert.equal(plan.rule, "text");
  assert.deepEqual(plan.groups.map((g) => g.label), COMPOUNDS);
  assert.ok(plan.groups.every((g) => g.rows.length === 27));
  assert.deepEqual(plan.blankRows, [40]);
  // every row with a compound is in exactly one group, and it is that compound's
  const vals = columnValues(s.table, 1);
  for (const g of plan.groups) assert.ok(g.rows.every((r) => vals[r] === g.label));
  assert.equal(new Set(plan.groups.flatMap((g) => g.rows)).size, 6 * 27);
});

test("a family's rows keep every column and the exclusion with its reason", () => {
  const s = sheetNamed(load(), "Screen");
  const c = splitPlan(s.table, 1).groups[2];
  const t = subsetTable(s.table, c.rows);
  assert.equal(t.x.length, 27);
  assert.deepEqual(t.datasets.map((d) => d.name), ref.columns);
  const resp = t.datasets[3];
  assert.equal(resp.excluded?.length, 1);
  const k = resp.excluded![0];
  assert.equal(resp.exclusionReasons?.[k], "bubble in well");
  const r = Number(k.split(":")[0]);
  const src = ref.rows.find((x: { excluded: boolean }) => x.excluded);
  assert.equal(t.datasets[0].rows[r][0], src.Well);
  assert.equal(resp.rows[r][0], src.Response);
});

test("the cells that fill another layout carry the exclusion as a trailing asterisk", () => {
  const s = sheetNamed(load(), "Screen");
  const c = splitPlan(s.table, 1).groups[2];
  const grid = subsetGrid(s.table, c.rows, [2, 3]);
  assert.deepEqual(grid[0], ["Concentration (M)", "Response"]);
  assert.equal(grid.length, 28);
  assert.equal(grid.filter((r) => r[1].endsWith("*")).length, 1);
});

test("copies of the family: six families with its analysis and graph, in one group; the source unchanged", () => {
  const p = load();
  const s = sheetNamed(p, "Screen");
  const before = JSON.stringify(s);
  const plan = splitPlan(s.table, 1);
  const out = splitIntoFamilies(p, s, plan, selfTarget(p, s)!, [], sequentialIds("n"), add);
  assert.equal(out.made.length, 6);
  assert.deepEqual(out.failed, []);
  assert.deepEqual(out.made.map((m) => m.name), COMPOUNDS.map((c) => familyName("Screen", c)));
  for (const [i, m] of out.made.entries()) {
    const d = findSheet(out.project, m.dataId) as DataSheet;
    assert.deepEqual(d.table, subsetTable(s.table, plan.groups[i].rows));
    const kids = familyChildren(out.project, m.dataId);
    assert.deepEqual(kids.map((k) => [k.kind, k.name]), [
      ["results", `Descriptive stats of Screen: ${COMPOUNDS[i]}`], ["graph", `Graph of Screen: ${COMPOUNDS[i]}`]]);
    assert.equal(d.groupId, out.groupId);
  }
  assert.equal(findGroup(out.project, out.groupId)?.name, "Screen by Compound");
  assert.equal(JSON.stringify(sheetNamed(out.project, "Screen")), before);
});

test("another family filled with the rows: each XY table holds exactly that compound's points", () => {
  const p = load();
  const s = sheetNamed(p, "Screen");
  const hand = sheetNamed(p, "Cpd C by hand");
  const plan = splitPlan(s.table, 1);
  const out = splitIntoFamilies(p, s, plan, familyTarget(p, hand.id)!, [2, 3], sequentialIds("n"), add);
  assert.equal(out.made.length, 6);
  for (const [i, m] of out.made.entries()) {
    const d = findSheet(out.project, m.dataId) as DataSheet;
    assert.equal(d.table.type, "xy");
    const want = ref.rows.filter((r: { Compound: string }) => r.Compound === COMPOUNDS[i])
      .map((r: Record<string, string | boolean>) => `${Number(r["Concentration (M)"])}|${Number(r.Response)}|${r.excluded}`).sort();
    assert.deepEqual(points(d.table), want);
    // the fit of the hand-made family, with its options
    const kids = familyChildren(out.project, m.dataId);
    assert.equal(kids.filter((k) => k.kind === "results").length, 1);
    assert.equal(kids.find((k) => k.kind === "results")?.kind === "results"
      && (kids.find((k) => k.kind === "results") as { analysis: string }).analysis, "nonlin");
  }
  // Cpd C's family holds the points of the table entered by hand
  const c = findSheet(out.project, out.made[2].dataId) as DataSheet;
  const handPts = points(hand.table).map((x) => x.replace(/\|false$/, ""));
  assert.deepEqual(points(c.table).filter((x) => x.endsWith("false")).map((x) => x.replace(/\|false$/, "")), handPts);
});

test("the order of the rows does not change what each family holds", () => {
  const s = sheetNamed(load(), "Screen");
  const n = s.table.x.length;
  const perm = Array.from({ length: n }, (_, i) => (i * 37) % n);
  assert.equal(new Set(perm).size, n);
  const shuffled = pickRows(s.table, perm);
  const sig = (t: DataTableModel) => splitPlan(t, 1).groups
    .map((g) => `${g.label}:${g.rows.map((r) => t.datasets.map((d) => d.rows[r][0]).join(",")).sort().join(";")}`).sort();
  assert.deepEqual(sig(shuffled), sig(s.table));
});

test("edge cases: one value makes one family, a blank column none, numbers grouped by value", () => {
  const s = sheetNamed(load(), "Screen");
  const one = { ...s.table, datasets: s.table.datasets.map((d, i) => (i === 1
    ? { ...d, rows: d.rows.map(() => ["Same"]) } : d)) };
  assert.equal(splitPlan(one, 1).groups.length, 1);
  const blank = { ...s.table, datasets: s.table.datasets.map((d, i) => (i === 1
    ? { ...d, rows: d.rows.map(() => [""]) } : d)) };
  const bp = splitPlan(blank, 1);
  assert.equal(bp.groups.length, 0);
  assert.equal(bp.blankRows.length, s.table.x.length);
  // a plate number written 1, 01 and 1.0 is one plate
  const plates = { ...s.table, datasets: s.table.datasets.map((d, i) => (i === 1
    ? { ...d, rows: d.rows.map((_, r) => [["1", "01", "1.0", "2"][r % 4]]) } : d)) };
  const pp = splitPlan(plates, 1);
  assert.equal(pp.rule, "number");
  assert.deepEqual(pp.groups.map((g) => g.label), ["1", "2"]);
});
