// P-133: data sets of other tables on one graph (graph/dataSets.ts). Reading
// `dataSets` from files, opening a project saved before it existed, the
// schema, deleting a source, merging and copying, the dialog's candidates
// and reasons, merging the drawn results, Format graph's styles kept on
// their own entries, the X spaces of curve fits, the figure recipe, the
// share link and the .pzfx export. Run: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
// @ts-expect-error: plain .mjs build script, no type declarations
import { projectSchemaErrors } from "../../../scripts/validate-project.mjs";
import { recipeSheets } from "../../export/recipe.ts";
import { panelsByResults } from "../../export/statsExport.ts";
import { sequentialIds } from "../../project/ids.ts";
import { mergeProjects } from "../../project/merge.ts";
import {
  deleteSheet, makeDataSheet, makeGraphSheet, makeLayoutSheet, makeProject, makeResultsSheet, repairLinks,
} from "../../project/ops.ts";
import { parseProjectFile, serializeProject } from "../../project/persist.ts";
import { DEFAULT_PREFS, projectPrefs } from "../../project/prefs.ts";
import { normalizeTable } from "../../project/table.ts";
import type { DataTableModel, GraphDataSet, GraphSheet, Project } from "../../project/types.ts";
import { familyProject } from "../../share/link.ts";
import { pzfxSelection } from "../../share/pzfx.ts";
import { fitSpace, linregSpace } from "../../sheets/xy/dataSetSpace.ts";
import { xyDrawnN, xyN } from "../../sheets/xy/fitLegend.ts";
import { DEFAULT_XY_OPTIONS, type OptionsState } from "../../types.ts";
import {
  alsoPlotted, composeFormat, dataSetCandidates, droppedDataSets, frozenSlices, mergeDataSets,
  parseGraphDataSets, pruneDataSets, remapDataSets, slicesOf, splitFormat, withDataSets,
  type CandidateRules, type XSpace,
} from "../dataSets.ts";
import type { GraphFormat } from "../format.ts";

const errorsOf = projectSchemaErrors as (json: unknown) => string[];
const here = dirname(fileURLToPath(import.meta.url));
const STAGE = join(here, "..", "..", "..", "e2e-fixtures", "stage");
const prefs = projectPrefs(DEFAULT_PREFS);
const ids = () => sequentialIds("n");

const xy = (x: string[], name: string, rows: string[][], extra: Partial<DataTableModel> = {}) =>
  normalizeTable({ type: "xy", x, xUnit: "M", datasets: [{ name, rows }], ...extra });
const A = xy(["1e-9", "1e-8", "1e-7"], "Drug A", [["99"], ["50"], ["2"]]);
const B = xy(["3e-9", "3e-8", "3e-7", "3e-6"], "Drug B", [["98"], ["80"], ["30"], ["4"]]);

/** Two XY tables with a fit each; the graph of the first draws the second. */
function twoTables(): Project {
  const g: GraphSheet = { ...makeGraphSheet("g1", "d1", "r1", "xy", { titles: { x: "", y: "" }, scheme: "default" },
    "Graph of Assay 1"), dataSets: [{ tableId: "d2", resultsId: "r2", datasets: { 0: { color: "#aa3377" } } }] };
  return makeProject(prefs, [
    makeDataSheet("d1", "Assay 1", A), makeResultsSheet("r1", "d1", "nonlin", {}, "Fit of Assay 1"), g,
    makeDataSheet("d2", "Assay 2", B), makeResultsSheet("r2", "d2", "nonlin", {}, "Fit of Assay 2"),
  ], "Two assays");
}
const graphOf = (p: Project, id = "g1") => p.sheets.find((s) => s.id === id) as GraphSheet;

test("a file's dataSets: kept when whole, repeats and broken entries dropped, absent when none", () => {
  assert.equal(parseGraphDataSets(undefined), undefined);
  assert.equal(parseGraphDataSets([]), undefined);
  assert.equal(parseGraphDataSets("d2"), undefined);
  assert.deepEqual(parseGraphDataSets([
    { tableId: "d2", resultsId: "r2", datasets: { 0: { color: "#aa3377", size: 999 }, x: {} } },
    { tableId: "d2", resultsId: "r2" },               // the same results sheet again
    { tableId: "d3" }, { resultsId: "r4" }, { tableId: "", resultsId: "r5" }, 7, null,
  ]), [{ tableId: "d2", resultsId: "r2", datasets: { 0: { color: "#aa3377", size: 40 } } }]);  // clamped as Format graph does
});

test("a project saved before P-133 opens unchanged and saves back without dataSets", () => {
  // e2e-fixtures/stage/fit-graph.json was written before graphs had dataSets.
  const text = readFileSync(join(STAGE, "fit-graph.json"), "utf8");
  assert.ok(!text.includes("dataSets"));
  const p = parseProjectFile(text, { prefs, ids: ids() });
  for (const s of p.sheets) assert.equal("dataSets" in s, false);
  const again = serializeProject(p);
  assert.ok(!again.includes("dataSets"));
  assert.deepEqual(parseProjectFile(again, { prefs, ids: ids() }), p);
  assert.deepEqual(errorsOf(JSON.parse(again)), []);
});

test("a graph's dataSets survive saving and opening, and validate against the schema", () => {
  const p = twoTables();
  const text = serializeProject(p);
  assert.deepEqual(errorsOf(JSON.parse(text)), []);
  const back = parseProjectFile(text, { prefs, ids: ids() });
  assert.deepEqual(graphOf(back).dataSets, graphOf(p).dataSets);
  assert.deepEqual(JSON.parse(serializeProject(back)), JSON.parse(text));
  // the schema refuses an entry OpenDose never writes
  const bad = JSON.parse(text);
  bad.sheets[2].dataSets[0].tableId = 3;
  assert.ok(errorsOf(bad).length > 0);
  // the stage fixture (built by e2e-fixtures/stage/build.mjs) opens with its link
  const stage = parseProjectFile(readFileSync(join(STAGE, "multi-table.json"), "utf8"), { prefs, ids: ids() });
  const g = stage.sheets.find((s): s is GraphSheet => s.kind === "graph")!;
  assert.equal(g.dataSets?.length, 1);
});

test("deleting the other table, or its results sheet, takes its data sets off the graph", () => {
  const p = twoTables();
  for (const doomed of ["d2", "r2"]) {
    const after = deleteSheet(p, doomed);
    assert.equal("dataSets" in graphOf(after), false, doomed);
    assert.deepEqual(droppedDataSets(p, after), [{ graph: "Graph of Assay 1", table: "Assay 2" }]);
  }
  // deleting the graph's own table takes the graph: nothing to report
  assert.deepEqual(droppedDataSets(p, deleteSheet(p, "d1")), []);
  // an unrelated edit leaves the graph the same object
  const other = makeProject(prefs, [...p.sheets, makeDataSheet("d9", "Spare", A)], p.title);
  assert.equal(graphOf(deleteSheet(other, "d9")), graphOf(other));
  assert.equal(pruneDataSets(p), p);
});

test("repairing a file drops entries whose results sheet is gone or belongs to another table", () => {
  const p = twoTables();
  const g = graphOf(p);
  const broken = makeProject(prefs, p.sheets.map((s) => (s.id === "g1" ? withDataSets(g, [
    ...g.dataSets!, { tableId: "d2", resultsId: "r1" }, { tableId: "d7", resultsId: "r7" }]) : s)), p.title);
  assert.deepEqual(graphOf(repairLinks(broken)).dataSets, g.dataSets);
});

test("adding a project's sheets, and remapping, rewrite both ids", () => {
  const p = twoTables();
  const r = mergeProjects(p, p, sequentialIds("m"));
  const added = r.project.sheets.filter((s) => r.idMap.get("g1") === s.id)[0] as GraphSheet;
  assert.deepEqual(added.dataSets, [{ tableId: r.idMap.get("d2"), resultsId: r.idMap.get("r2"),
    datasets: { 0: { color: "#aa3377" } } }]);
  assert.equal(remapDataSets([{ tableId: "a", resultsId: "b" }], (id) => (id === "a" ? "x" : undefined)), undefined);
});

const SPACE: XSpace = { key: "log|x|M", label: "the logarithm of X in M" };
const rules = (spaceOf: CandidateRules["spaceOf"]): CandidateRules => ({
  tableType: "xy", tableLabel: "XY", typeLabel: (t) => (t === "column" ? "Column" : t),
  analysis: "nonlin", analysisNoun: "curve fit", space: SPACE, spaceOf,
});

test("candidates: other tables in order, each refused with its reason or offered", () => {
  const p = makeProject(prefs, [...twoTables().sheets,
    makeDataSheet("d3", "Viability", normalizeTable({ type: "column" })),
    makeDataSheet("d4", "Assay 3", B),
    makeDataSheet("d5", "Assay 4 (nM)", B), makeResultsSheet("r5", "d5", "nonlin", {}, "Fit of Assay 4"),
    makeResultsSheet("r6", "d2", "linreg", {}, "Line of Assay 2"),
  ], "Many");
  const nM: XSpace = { key: "log|x|nM", label: "the logarithm of X in nM" };
  const c = dataSetCandidates(p, graphOf(p), rules((d) => (d.id === "d5" ? nM : SPACE)));
  assert.deepEqual(c.map((x) => [x.tableName, x.resultsId, x.reason]), [
    ["Assay 2", "r2", null],
    ["Viability", null, "A Column table: this graph draws XY tables."],
    ["Assay 3", null, "No curve fit yet: add one from Analyze to draw it here."],
    ["Assay 4 (nM)", "r5", "Its X is the logarithm of X in nM; this graph's X is the logarithm of X in M."],
  ]);
  // the graph's own table is never offered, and a refusal from the kind is passed on
  const refused = dataSetCandidates(p, graphOf(p), rules(() => ({ refused: "Its fit failed." })));
  assert.equal(refused.find((x) => x.resultsId === "r2")?.reason, "Its fit failed.");
  assert.ok(!c.some((x) => x.tableId === "d1"));
});

test("merging results: data sets after the graph's own, shared names told apart by table", () => {
  const own = { analysis: "dose_response", datasets: [{ name: "Drug A", points: 1 }, { name: "Vehicle" }] };
  const m = mergeDataSets(own, "Assay 1", [
    { resultsId: "r2", tableName: "Assay 2", result: { datasets: [{ name: "Drug B" }, { name: "Vehicle" }] } },
    { resultsId: "r3", tableName: "Assay 3", result: { datasets: [{ name: "Drug C" }] } }]);
  assert.deepEqual(m.datasets.map((d) => d.name),
    ["Drug A", "Assay 1: Vehicle", "Drug B", "Assay 2: Vehicle", "Drug C"]);
  assert.deepEqual(m.dataSetSlices, [{ resultsId: "r2", start: 2, count: 2 }, { resultsId: "r3", start: 4, count: 1 }]);
  assert.equal(m.analysis, "dose_response");
  assert.equal((m.datasets[0] as { points?: number }).points, 1);
  assert.deepEqual(own.datasets.map((d) => d.name), ["Drug A", "Vehicle"]);  // not mutated
  assert.deepEqual(slicesOf(m), m.dataSetSlices);
  assert.deepEqual(slicesOf(own), []);
  assert.deepEqual(slicesOf(null), []);
});

test("Format graph: other tables' styles are composed at their positions and split back", () => {
  const sets: GraphDataSet[] = [{ tableId: "d2", resultsId: "r2", datasets: { 0: { color: "#aa3377" }, 1: { size: 9 } } },
    { tableId: "d3", resultsId: "r3", datasets: { 0: { color: "#228833" } } }];
  const slices = [{ resultsId: "r2", start: 1, count: 2 }];        // r3 is not drawn now
  const own: GraphFormat = { datasets: { 0: { color: "#4477aa" }, 1: { color: "#000000" } }, title: "T" };
  const all = composeFormat(own, sets, slices);
  assert.deepEqual(all, { title: "T", datasets: { 0: { color: "#4477aa" }, 1: { color: "#aa3377" }, 2: { size: 9 } } });
  const edited: GraphFormat = { ...all, datasets: { ...all.datasets, 2: { size: 4 }, 0: { color: "#4477aa" } } };
  const back = splitFormat(edited, sets, slices);
  assert.deepEqual(back.format, { title: "T", datasets: { 0: { color: "#4477aa" } } });
  assert.deepEqual(back.dataSets, [
    { tableId: "d2", resultsId: "r2", datasets: { 0: { color: "#aa3377" }, 1: { size: 4 } } },
    sets[1]]);
  // clearing an entry's styles drops its key; no slices: the same objects back
  const cleared = splitFormat({ title: "T" }, sets, slices);
  assert.deepEqual(cleared.dataSets?.[0], { tableId: "d2", resultsId: "r2" });
  assert.deepEqual(cleared.format, { title: "T" });
  assert.equal(composeFormat(own, sets, []), own);
  assert.equal(splitFormat(own, sets, []).format, own);
});

test("curve-fit X spaces: the same unit and scale share a graph; units, scales and dates do not", () => {
  const o = (extra: Partial<OptionsState> = {}): OptionsState => ({ ...DEFAULT_XY_OPTIONS,
    model: "log_inhibitor_vs_response_4pl", ...extra });
  const key = (t: DataTableModel, opts = o(), r: unknown = null) => {
    const s = fitSpace(t, opts, r);
    return "refused" in s ? `refused: ${s.refused}` : s.key;
  };
  assert.equal(key(A), key(B));                                       // different X, same space
  assert.notEqual(key(A), key({ ...B, xUnit: "nM" }));                // nM vs M
  assert.equal(key({ ...B, xUnit: "", xTitle: "[Conc.] (M)" }), key(A)); // the unit read from the title
  assert.notEqual(key(A), key(A, o({ model: "exponential_growth" })));  // log vs linear
  assert.notEqual(key(A), key(A, o({ xIsLog: true })));               // entered as logs
  assert.match(key({ ...A, xFormat: "dates" }), /^refused: Its X holds dates/);
  assert.match(key(A, o(), { error: "no fit" }), /^refused: Its analysis reports an error/);
  assert.match(key(A, o(), { choose_model: { reason: "x" } }), /^refused: Its curve fit waits/);
  assert.equal(key({ ...A, xFormat: "elapsed", xTimeUnit: "hours" }, o({ model: "exponential_growth" })), "elapsed|hours");
  const lin = fitSpace(A, o({ model: "exponential_growth" }), null);
  assert.deepEqual(lin, { key: "x|M", label: "X in M" });
  assert.deepEqual(fitSpace(A, o(), null), { key: "log|x|M", label: "the logarithm of X in M" });
  assert.deepEqual(linregSpace(A, null, null), lin);
});

test("the figure recipe and a family's share link carry the other table and its results", () => {
  const p = twoTables();
  assert.deepEqual(recipeSheets(p, "g1").map((s) => s.id).sort(), ["d1", "d2", "g1", "r1", "r2"]);
  const shared = familyProject(p, "d1")!;
  assert.deepEqual(shared.sheets.map((s) => s.id).sort(), ["d1", "d2", "g1", "r1", "r2"]);
  // without dataSets both stay one family, as before
  const plain = makeProject(prefs, p.sheets.map((s) => (s.id === "g1" ? withDataSets(graphOf(p), []) : s)), p.title);
  assert.deepEqual(recipeSheets(plain, "g1").map((s) => s.id).sort(), ["d1", "g1", "r1"]);
});

test(".pzfx export: the same tables, and a note on what becomes of the combined graph", () => {
  const p = twoTables();
  const plain = makeProject(prefs, p.sheets.map((s) => (s.id === "g1" ? withDataSets(graphOf(p), []) : s)), p.title);
  const all = pzfxSelection(p);
  assert.deepEqual(all.tables, pzfxSelection(plain).tables);
  assert.deepEqual(all.notes, ["“Graph of Assay 1” draws data sets of “Assay 1” and “Assay 2”: a .pzfx file "
    + "holds data tables, not graphs, so each table is written as its own data table and the combined graph is not written"]);
  assert.deepEqual(pzfxSelection(p, "d1").notes, ["“Graph of Assay 1” also draws data sets of “Assay 2”: a .pzfx "
    + "file holds data tables, not graphs, and only “Assay 1” is in this one (export all tables to include the others)"]);
  assert.deepEqual(pzfxSelection(p, "d2").notes, []);
  assert.deepEqual(pzfxSelection(plain).notes, []);
});

test("the legend sentence names each other table and the results it draws", () => {
  assert.equal(alsoPlotted([]), "");
  assert.equal(alsoPlotted([{ tableName: "Assay 2", resultsName: "Fit of Assay 2", n: "n = 2 replicates per X value" }]),
    "Also plotted, each with the points and curve of its own analysis: “Assay 2” (“Fit of Assay 2”; n = 2 replicates per X value).");
  assert.equal(alsoPlotted([{ tableName: "B", resultsName: "Fit B" }, { tableName: "C", resultsName: "Fit C" },
    { tableName: "D", resultsName: "Fit D" }]),
  "Also plotted, each with the points and curve of its own analysis: “B” (“Fit B”), “C” (“Fit C”) and “D” (“Fit D”).");
});

/** Assay 2's fit as the engine returns it: each X's mean with its n. */
const drawnB = (n: number[]) => ({ name: "Drug B", points: { x: [-8.5, -7.5, -6.5, -5.5],
  bars: n.map((k, i) => ({ mean: [98, 80, 30, 4][i], lo: null, hi: null, n: k })) } });

test("a frozen graph names the other tables it drew, from its stored result", () => {
  const p = twoTables();
  const merged = mergeDataSets({ datasets: [{ name: "Drug A" }] }, "Assay 1",
    [{ resultsId: "r2", tableName: "Assay 2", result: { datasets: [drawnB([1, 1, 1, 1])] } }]);
  const frozen: GraphSheet = { ...graphOf(p), frozen: true,
    snapshot: { table: A, result: merged, options: {} } };
  const [s] = frozenSlices(p, frozen);
  assert.deepEqual([s.resultsId, s.tableName, s.resultsName, s.datasets.map((d) => d.name)],
    ["r2", "Assay 2", "Fit of Assay 2", ["Drug B"]]);
  // n from the stored points is the n the live legend reads off the table
  assert.equal(xyDrawnN(s.datasets), xyN(B));
  assert.equal(xyDrawnN(s.datasets), "n = 1 replicate per X value");
  assert.equal(xyDrawnN([drawnB([3, 2, 3, 0])]), "n = 2 to 3 replicates per X value");
  // a live graph has no frozen slices; a frozen one whose results sheet is gone keeps its data sets
  assert.deepEqual(frozenSlices(p, graphOf(p)), []);
  const gone = { ...p, sheets: p.sheets.filter((x) => x.id !== "r2") };
  assert.deepEqual(frozenSlices(gone, frozen).map((x) => [x.tableName, x.datasets.length]), [["", 1]]);
});

test("the legend sentence names a frozen graph's table that is gone by its data sets", () => {
  assert.equal(alsoPlotted([{ tableName: "", resultsName: "", n: "n = 1 replicate per X value",
    datasets: ["Drug B", "Drug C"] }]),
  "Also plotted, each with the points and curve of its own analysis: “Drug B”, “Drug C” from a table "
    + "no longer in this project (n = 1 replicate per X value).");
});

test("statistics table: a panel drawing other tables' data sets is their panel too", () => {
  const p = twoTables();
  const layout = { ...makeLayoutSheet("l1", "Figure 1"), graphIds: ["g1"] };
  const withLayout = { ...p, sheets: [...p.sheets, layout] };
  // without the graph's word on what it draws, only its own results (as before)
  assert.deepEqual([...panelsByResults(withLayout)], [["r1", ["Figure 1, panel A"]]]);
  assert.deepEqual([...panelsByResults(withLayout, () => ["r2"])],
    [["r1", ["Figure 1, panel A"]], ["r2", ["Figure 1, panel A"]]]);
  // a graph without other data sets is not asked, and its output is unchanged
  const single = { ...withLayout, sheets: withLayout.sheets.map((x) => (x.id === "g1" ? withDataSets(x as GraphSheet, []) : x)) };
  let asked = 0;
  assert.deepEqual([...panelsByResults(single, () => { asked++; return ["r2"]; })], [["r1", ["Figure 1, panel A"]]]);
  assert.equal(asked, 0);
});
