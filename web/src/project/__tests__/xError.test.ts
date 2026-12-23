// X error column on XY tables (xError.ts). Run: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeTable, numericData } from "../table.ts";
import { setXError, withoutXError, withXErrorOf, xErrorArms, xErrorKind, xErrorRows } from "../xError.ts";
import { tableToLong } from "../../share/tidy.ts";
import { blindTable } from "../blinding.ts";
import { parseKit, serializeKit, type LabKit } from "../labKit.ts";
import { analysisTable } from "../leftOut.ts";
import { makeDataSheet, makeGraphSheet, makeProject } from "../ops.ts";
import { parseProjectFile, serializeProject } from "../persist.ts";
import { DEFAULT_PREFS, projectPrefs } from "../prefs.ts";
import { templateFromFamily, templateFromJson } from "../templates.ts";
import type { DataSheet, DataTableModel } from "../types.ts";

const t0 = normalizeTable({ type: "xy", x: ["1", "2", "3"],
  datasets: [{ name: "A", rows: [["10"], ["20"], ["30"]] }] });

test("added as the last column, left out of analyses, removed again", () => {
  let t = setXError(t0, "sd");
  assert.equal(xErrorKind(t), "sd");
  assert.deepEqual(t.datasets.map((d) => d.name), ["A", "X SD"]);
  t = { ...t, datasets: t.datasets.map((d) => (d.xError ? { ...d, rows: [["0.1"], [""], ["0.3"]] } : d)) };
  assert.deepEqual(numericData(t).datasets.map((d) => d.name), ["A"]);
  assert.deepEqual(xErrorRows(t), { x: [1, 2, 3], error: [0.1, null, 0.3] });
  assert.equal(setXError(t, "sem").datasets[1].name, "X SEM");
  assert.equal(setXError(t, null).datasets.length, 1);
});

test("kept last when data sets are added after it", () => {
  const t = normalizeTable({ ...setXError(t0, "sd"), datasets: [...setXError(t0, "sd").datasets, { name: "B", rows: [["1"], ["2"], ["3"]] }] });
  assert.deepEqual(t.datasets.map((d) => d.name), ["A", "B", "X SD"]);
});

const prefs = projectPrefs(DEFAULT_PREFS);
const withErrors = (kind: "sd" | "sem" = "sd"): DataTableModel => {
  const t = setXError(t0, kind);
  return { ...t, datasets: t.datasets.map((d) => (d.xError ? { ...d, rows: [["0.1"], ["0.2"], ["0.3"]] } : d)) };
};

test("an analysis gets the very input it gets without the column", () => {
  const seen = analysisTable(withErrors(), undefined);
  // (its JSON is what the engine gets and what the result's fingerprint hashes)
  assert.equal(JSON.stringify(seen), JSON.stringify(t0));
  assert.equal(tableToLong(withErrors()).rows.length, tableToLong(t0).rows.length);
  // a table without one is passed on as it is
  assert.equal(analysisTable(t0, undefined), t0);
  // the errors still reach the graph, and a copy of the table keeps them
  assert.deepEqual(xErrorRows({ ...seen })!.error, [0.1, 0.2, 0.3]);
});

test("a frozen graph's saved copy of the table keeps the errors", () => {
  const seen = analysisTable(withErrors(), undefined);
  const saved = JSON.parse(JSON.stringify(withXErrorOf(seen, withErrors()))) as DataTableModel;
  assert.deepEqual(xErrorRows(withoutXError(saved))!.error, [0.1, 0.2, 0.3]);
  assert.equal(withoutXError(saved).datasets.length, 1);
});

test("the bar's arms: as entered on a linear X, by the logarithms of its ends on a log X", () => {
  const e = { x: [1, 10, 0.5], error: [0.1, 5, 0.5] };
  assert.deepEqual(xErrorArms(e, 0, 1), { plus: 0.1, minus: 0.1 });
  const a = xErrorArms(e, 1, 1)!;   // drawn at log10(10) = 1, though a row holds X = 1
  assert.ok(Math.abs(a.plus - Math.log10(1.5)) < 1e-12 && Math.abs(a.minus - Math.log10(2)) < 1e-12);
  assert.equal(xErrorArms(e, 2, Math.log10(0.5))!.minus, 0);   // 0.5 - 0.5 has no logarithm
  assert.equal(xErrorArms(e, 0, 77), null);
});

const project = (t: DataTableModel) => makeProject(prefs, [makeDataSheet("d1", "Data", t)], "P");
const markers = (s: string) => { const r = JSON.parse(s); return [r.opendose_project, r.version]; };

test("only a project with X errors is saved in format 3, and it opens again whole", () => {
  assert.deepEqual(markers(serializeProject(project(t0))), [2, 2]);
  const text = serializeProject(project(withErrors("sem")));
  assert.deepEqual(markers(text), [3, 3]);
  const back = parseProjectFile(text, { prefs, ids: () => "x" });
  const t = (back.sheets[0] as DataSheet).table;
  assert.equal(xErrorKind(t), "sem");
  assert.deepEqual(xErrorRows(t)!.error, [0.1, 0.2, 0.3]);
  // a frozen graph that holds one counts too
  const g = { ...makeGraphSheet("g1", "d1", null, "xy", { titles: { x: "", y: "" }, scheme: "default" }, "G"),
    frozen: true, snapshot: { table: withErrors(), result: null, options: null } };
  assert.deepEqual(markers(serializeProject(makeProject(prefs, [makeDataSheet("d1", "Data", t0), g], "P"))), [3, 3]);
  assert.throws(() => parseProjectFile(text.replace(/"opendose_project": 3/, '"opendose_project": 4'),
    { prefs, ids: () => "x" }), /newer version/);
});

test("templates and lab kits with X errors carry a higher version too", () => {
  const tpl = (t: DataTableModel) => templateFromFamily(project(t), "d1", { id: "t1", name: "T", withData: true })!;
  const kit = (t: DataTableModel) => serializeKit({ exportedAt: "", software: "", templates: [tpl(t)], recipes: [],
    plateLayouts: [], equations: [], figureStyles: [] } as unknown as LabKit);
  assert.equal(JSON.parse(kit(t0)).opendose_lab_kit, 1);
  assert.equal(JSON.parse(kit(withErrors())).opendose_lab_kit, 2);
  assert.equal(xErrorKind(parseKit(kit(withErrors())).templates[0].table), "sd");
  assert.equal(xErrorKind(templateFromJson({ opendose_template: 2, template: tpl(withErrors()) }).table), "sd");
});

test("blinding codes the groups, not the X error column", () => {
  const two = normalizeTable({ ...t0, datasets: [...t0.datasets, { name: "B", rows: [["1"], ["2"], ["3"]] }] });
  assert.ok("error" in blindTable(project(withErrors()), "d1", { id: "b", at: "" }));   // one group only
  const r = blindTable(project(setXError(two, "sd")), "d1", { id: "b", at: "" });
  assert.ok("project" in r);
  assert.equal((r.project.sheets[0] as DataSheet).table.datasets[2].name, "X SD");
  assert.equal(r.key.names.length, 2);
});
