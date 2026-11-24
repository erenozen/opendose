// Merge tables on an ID and append rows (P-79) against pandas.merge and
// pandas.concat on fixtures with duplicate, missing and differently typed
// keys (engine/tests/reference/merge_tables.py wrote the expected tables;
// R's dplyr is not installed). Then the report (unmatched IDs named), the
// inputs the shell keeps in sync, and the round trip with a split (P-77).
// Run: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { sequentialIds } from "../ids.ts";
import {
  appendTables, ANALYSIS_MV_MERGE, joinTables, mergeCandidates, mergeInput, mergeOutcome,
  normalizeMergeOptions, syncMergeInputs, type MergeOptions,
} from "../joinTables.ts";
import { addSheets, makeDataSheet, makeProject, makeResultsSheet, updateTable } from "../ops.ts";
import { parseProjectFile } from "../persist.ts";
import { DEFAULT_PREFS } from "../prefs.ts";
import { columnValues, splitPlan, subsetTable } from "../splitTable.ts";
import type { DataSheet, DataTableModel, Project, ResultsSheet } from "../types.ts";

const ref = JSON.parse(readFileSync(new URL("../../../../engine/tests/reference/merge_tables.json", import.meta.url), "utf8"));

type Cols = Record<string, string[]>;
const NUM = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;
function mv(cols: Cols): DataTableModel {
  const names = Object.keys(cols);
  const n = Math.max(...names.map((k) => cols[k].length));
  return {
    type: "multivariable", x: Array(n).fill(""), xTitle: "", xFormat: "numbers", xUnit: "", yTitle: "",
    rowTitles: Array(n).fill(""),
    datasets: names.map((k) => ({
      name: k, rows: Array.from({ length: n }, (_, r) => [cols[k][r] ?? ""]),
      varType: cols[k].every((v) => !v.trim() || NUM.test(v.trim())) ? "continuous" : "categorical",
    })),
    subcolumnFormat: "replicates", replicateLayout: "side_by_side",
  };
}
const rowsOf = (t: DataTableModel) => t.x.map((_, r) => t.datasets.map((d) => d.rows[r][0]));

for (const c of ref.joins) {
  test(`join "${c.id}" equals pandas.merge (${c.how})`, () => {
    const out = joinTables(mv(c.first.columns), c.first.name, mergeInput("o", c.other.name, mv(c.other.columns)),
      c.key, c.otherKey, c.how === "inner" ? "matches" : "all");
    if (c.expected.error) {
      assert.ok(out.error, "the merge stops");
      assert.equal(out.table, undefined);
      for (const id of c.expected.duplicates) assert.ok(out.error!.includes(`“${id}” is on rows`), out.error);
      return;
    }
    assert.equal(out.error, undefined);
    assert.equal(out.report?.rule, c.expected.rule);
    assert.deepEqual(out.table!.datasets.map((d) => d.name), c.expected.columns);
    assert.deepEqual(rowsOf(out.table!), c.expected.rows);
  });
}

test("the plan's acceptance case: 20 mice and 19 in the metadata; one row blank, its ID named", () => {
  const c = ref.joins.find((x: { id: string }) => x.id === "left-20-19");
  const out = joinTables(mv(c.first.columns), "Scores", mergeInput("o", "Metadata", mv(c.other.columns)),
    "Mouse", "Mouse", "all");
  const r = out.report!;
  assert.equal(out.table!.x.length, 20);
  assert.equal(r.matched, 19);
  assert.deepEqual(r.unmatched, [{ row: 13, id: "M14" }]);
  assert.deepEqual(r.unused.map((u) => u.id), ["M21"]);
  const sex = columnValues(out.table!, 2);
  assert.equal(sex.filter((v) => v === "").length, 1);
  assert.equal(sex[13], "");
});

test("a repeated ID in the table merged in stops with the ID and its rows", () => {
  const c = ref.joins.find((x: { id: string }) => x.id === "duplicate");
  const out = joinTables(mv(c.first.columns), "Scores", mergeInput("o", "Metadata", mv(c.other.columns)),
    "Mouse", "Mouse", "all");
  assert.match(out.error!, /^Could not merge: in “Metadata”, “M05” is on rows 5 and 6\. Each ID must be on one row/);
});

test("IDs repeated in the first table are listed; blanks are counted and match nothing", () => {
  const rep = ref.joins.find((x: { id: string }) => x.id === "repeated-in-first");
  const r1 = joinTables(mv(rep.first.columns), "Visits", mergeInput("o", "Metadata", mv(rep.other.columns)),
    "Mouse", "Mouse", "all").report!;
  assert.deepEqual(r1.repeated, [{ id: "M02", rows: [0, 2] }, { id: "M01", rows: [1, 4] }]);
  const bl = ref.joins.find((x: { id: string }) => x.id === "blank-ids");
  const r2 = joinTables(mv(bl.first.columns), "Scores", mergeInput("o", "Metadata", mv(bl.other.columns)),
    "Mouse", "Mouse", "all").report!;
  assert.deepEqual(r2.blank, [5]);
  assert.equal(r2.matched, 2);
});

test("excluded values stay excluded with their reasons; the result is the same whatever the other table's row order", () => {
  const first = mv({ Mouse: ["M1", "M2", "M3"], Score: ["1", "2", "3"] });
  first.datasets[1].excluded = ["1:0"];
  first.datasets[1].exclusionReasons = { "1:0": "outlier, noted at the bench" };
  const other = mv({ Mouse: ["M3", "M1", "M2"], Weight: ["30", "10", "20"] });
  other.datasets[1].excluded = ["0:0"];
  other.datasets[1].exclusionReasons = { "0:0": "scale error" };
  const out = joinTables(first, "Scores", mergeInput("o", "Metadata", other), "Mouse", "Mouse", "all").table!;
  assert.deepEqual(out.datasets[1].excluded, ["1:0"]);
  assert.deepEqual(out.datasets[2].excluded, ["2:0"]);
  assert.equal(out.datasets[2].exclusionReasons?.["2:0"], "scale error");
  assert.deepEqual(columnValues(out, 2), ["10", "20", "30"]);
  const flipped = mv({ Mouse: ["M2", "M1", "M3"], Weight: ["20", "10", "30"] });
  flipped.datasets[1].excluded = ["2:0"];
  flipped.datasets[1].exclusionReasons = { "2:0": "scale error" };
  assert.deepEqual(joinTables(first, "Scores", mergeInput("o", "Metadata", flipped), "Mouse", "Mouse", "all").table, out);
});

test("append equals pandas.concat, columns matched by name, with a column naming each table", () => {
  const a = ref.append;
  const out = appendTables(mv(a.first.columns), a.first.name,
    a.others.map((o: { name: string; columns: Cols }, i: number) => mergeInput(`o${i}`, o.name, mv(o.columns))), a.sourceColumn);
  assert.deepEqual(out.table!.datasets.map((d) => d.name), a.columns);
  assert.deepEqual(rowsOf(out.table!), a.rows);
  assert.deepEqual(out.appended, [{ name: "Plate 1", rows: 2 }, { name: "Plate 2", rows: 3 }]);
});

test("append stops when the columns differ, naming them", () => {
  const out = appendTables(mv({ Dose: ["1"], Response: ["2"] }), "Plate 1",
    [mergeInput("o", "Plate 2", mv({ Dose: ["1"], Signal: ["2"] }))], "");
  assert.equal(out.error, "Could not append “Plate 2”: it has no column “Response”, and its column “Signal” is not in “Plate 1”. "
    + "Rows go under columns of the same name, so the tables need the same columns.");
  const kinds = appendTables(mv({ Dose: ["1"], Group: ["A"] }), "Plate 1",
    [mergeInput("o", "Plate 2", mv({ Dose: ["1"], Group: ["2"] }))], "");
  assert.match(kinds.error!, /“Group” holds numbers there but text in “Plate 1”/);
});

test("stacking the families of a split gives back the table (P-77 and P-79 round trip)", () => {
  const p = parseProjectFile(readFileSync(new URL("../../../e2e-fixtures/stage/split-screen.json", import.meta.url), "utf8"),
    { prefs: DEFAULT_PREFS, ids: sequentialIds("L") });
  const screen = p.sheets.find((s) => s.name === "Screen") as DataSheet;
  const plan = splitPlan(screen.table, 1);
  const parts = plan.groups.map((g) => subsetTable(screen.table, g.rows));
  const out = appendTables(parts[0], "Cpd A", parts.slice(1).map((t, i) => mergeInput(`p${i}`, plan.groups[i + 1].label, t)), "");
  const back = plan.groups.flatMap((g) => g.rows);
  assert.deepEqual(rowsOf(out.table!), back.map((r) => screen.table.datasets.map((d) => d.rows[r][0])));
  // the one excluded value is excluded again, with its reason
  const resp = out.table!.datasets[3];
  assert.equal(resp.excluded?.length, 1);
  assert.equal(resp.exclusionReasons?.[resp.excluded![0]], "bubble in well");
});

test("the shell keeps the copies of the tables merged in equal to the project", () => {
  let p: Project = makeProject(DEFAULT_PREFS);
  p = addSheets(p, [makeDataSheet("a", "Scores", mv({ Mouse: ["M1", "M2"], Score: ["1", "2"] })),
    makeDataSheet("b", "Metadata", mv({ Mouse: ["M1"], Sex: ["F"] }))]);
  const opts: MergeOptions = { ...normalizeMergeOptions({ with: ["b"], key: "Mouse", otherKey: "Mouse" }) };
  p = addSheets(p, [makeResultsSheet("r", "a", ANALYSIS_MV_MERGE, opts, "Merge of Scores")]);
  const synced = syncMergeInputs(p);
  const o1 = normalizeMergeOptions((synced.sheets.find((s) => s.id === "r") as ResultsSheet).options);
  assert.equal(o1.firstName, "Scores");
  assert.equal(o1.inputs[0].name, "Metadata");
  assert.equal(syncMergeInputs(synced), synced, "nothing new: the same project");
  // an edit to the metadata reaches the merge
  const edited = syncMergeInputs(updateTable(synced, "b", () => mv({ Mouse: ["M1", "M2"], Sex: ["F", "M"] })));
  const o2 = normalizeMergeOptions((edited.sheets.find((s) => s.id === "r") as ResultsSheet).options);
  const t = (edited.sheets.find((s) => s.id === "a") as DataSheet).table;
  assert.deepEqual(columnValues(mergeOutcome(t, o2).table!, 2), ["F", "M"]);
  // a deleted table is named, not silently dropped
  const gone = syncMergeInputs({ ...edited, sheets: edited.sheets.filter((s) => s.id !== "b") });
  const o3 = normalizeMergeOptions((gone.sheets.find((s) => s.id === "r") as ResultsSheet).options);
  assert.equal(mergeOutcome(t, o3).error, "Could not merge: “Metadata” is no longer in the project.");
  // a table computed from this one is not offered
  const derived = addSheets(edited, [{ ...makeDataSheet("d", "Scores merged", t), derived: { sourceId: "a", resultsId: "r" } }]);
  assert.deepEqual(mergeCandidates(derived, "a").map((s) => s.id), ["b"]);
});

test("edge cases: no rows, one row, every ID blank, only-matches with none matching", () => {
  const meta = mergeInput("o", "Metadata", mv({ Mouse: ["M1"], Sex: ["F"] }));
  const empty = joinTables(mv({ Mouse: [""], Score: [""] }), "Scores", meta, "Mouse", "Mouse", "all");
  assert.equal(empty.report?.matched, 0);
  assert.equal(empty.table?.x.length, 1);
  const one = joinTables(mv({ Mouse: ["M1"], Score: ["3"] }), "Scores", meta, "Mouse", "Mouse", "all");
  assert.deepEqual(rowsOf(one.table!), [["M1", "3", "F"]]);
  const none = joinTables(mv({ Mouse: ["M9"], Score: ["3"] }), "Scores", meta, "Mouse", "Mouse", "matches");
  assert.match(none.error!, /No ID of “Scores” is in “Metadata”/);
  assert.match(joinTables(mv({ Mouse: ["M1"] }), "Scores", meta, "Nope", "Mouse", "all").error!, /Choose the ID column of “Scores”/);
});
