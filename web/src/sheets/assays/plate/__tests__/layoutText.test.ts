// P-115: plate layouts by paste and by file (grid of labels, well list,
// Tecan D300e report, OpenDose's own CSV) and the round trip.
// Run: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { layoutCsv, readLabel, readLayout } from "../layoutText.ts";
import { rowsLayout, type PlateMap } from "../model.ts";
import { projectTemplates } from "../templates.ts";

const ROWS = "ABCDEFGH";

/** The example plate's layout as a pasted 8 × 12 label grid (tabs, row
 *  letters and column numbers, as copied from a spreadsheet). */
function labelGrid(map: PlateMap, labelled = true): string {
  const label = (w: string) => {
    const x = map[w];
    if (!x) return "";
    if (x.role === "blank") return "Blank";
    if (x.role === "negative") return x.compound ? `Vehicle: ${x.compound}` : "Vehicle";
    if (x.role === "positive") return "Positive";
    return `${x.compound} ${x.conc}`;
  };
  const lines = labelled ? ["\t" + Array.from({ length: 12 }, (_, c) => c + 1).join("\t")] : [];
  for (const r of ROWS) {
    const cells = Array.from({ length: 12 }, (_, c) => label(`${r}${c + 1}`));
    lines.push((labelled ? [r, ...cells] : cells).join("\t"));
  }
  return lines.join("\n");
}

/** The map without replicate numbers (a label grid does not carry them). */
const noReps = (m: PlateMap): PlateMap => Object.fromEntries(Object.entries(m).map(([w, x]) => {
  const { rep: _rep, ...rest } = x;
  return [w, rest];
}));

test("a pasted 96-well label grid gives the map cell for cell", () => {
  const map = rowsLayout();
  const got = readLayout(labelGrid(map));
  assert.equal(got.kind, "grid");
  assert.equal(got.format, 96);
  assert.deepEqual(got.wells, noReps(map));
  assert.deepEqual(got.warnings, []);
  // without row letters and column numbers too
  assert.deepEqual(readLayout(labelGrid(map, false)).wells, noReps(map));
});

test("export, re-import: identical, replicate numbers and control scopes included", () => {
  const map: PlateMap = {
    ...rowsLayout(),
    B2: { role: "negative", compound: "Line S" },
    C12: { role: "positive", compound: "Line S" },
    D5: { role: "sample", compound: "Drug, \"B\"", conc: 1e-7, rep: 2 },
  };
  const csv = layoutCsv(map, 96, "µM");
  assert.ok(csv.startsWith("Well,Role,Compound,Concentration (µM),Replicate\nA1,Blank,,,\n"), csv.slice(0, 80));
  const back = readLayout(csv);
  assert.equal(back.kind, "list");
  assert.equal(back.unit, "µM");
  assert.deepEqual(back.wells, map);
  assert.equal(layoutCsv(back.wells, 96, "µM"), csv);
});

test("a Well / Condition / Concentration list, A01 wells, units in the cells", () => {
  const text = ["Well,Condition,Concentration", "A01,DMSO,", "A02,Drug A,10 nM", "A03,Drug A,1 nM",
    "A04,,", "B01,Blank,", "B02,Drug B,"].join("\n");
  const got = readLayout(text);
  assert.equal(got.unit, "nM");
  assert.deepEqual(got.wells, {
    A1: { role: "negative" },
    A2: { role: "sample", compound: "Drug A", conc: 10 },
    A3: { role: "sample", compound: "Drug A", conc: 1 },
    B1: { role: "blank" },
    B2: { role: "sample", compound: "Drug B" },
  });
});

test("labels: controls, scopes, compounds with concentrations and units", () => {
  assert.deepEqual(readLabel("DMSO"), { info: { role: "negative" }, unit: "" });
  assert.deepEqual(readLabel("vehicle (Line R)"), { info: { role: "negative", compound: "Line R" }, unit: "" });
  assert.deepEqual(readLabel("Kill"), { info: { role: "positive" }, unit: "" });
  assert.deepEqual(readLabel("-"), { info: null, unit: "" });
  assert.deepEqual(readLabel("Drug A 10"), { info: { role: "sample", compound: "Drug A", conc: 10 }, unit: "" });
  assert.deepEqual(readLabel("DrugA_0.1uM"), { info: { role: "sample", compound: "DrugA", conc: 0.1 }, unit: "µM" });
  assert.deepEqual(readLabel("Drug A (3.3 nM)"), { info: { role: "sample", compound: "Drug A", conc: 3.3 }, unit: "nM" });
  assert.deepEqual(readLabel("1e-6"), { info: { role: "sample", compound: "Sample", conc: 1e-6 }, unit: "" });
  assert.deepEqual(readLabel("Staurosporine"), { info: { role: "sample", compound: "Staurosporine" }, unit: "" });
});

test("problems are said, never guessed: two units, a 384-well grid, a short grid, nothing found", () => {
  assert.throws(() => readLayout("\t1\t2\nA\tDrug A 10 nM\tDrug A 1 µM\nB\tx\ty"), /more than one unit \(nM, µM\)/);
  const big = Array.from({ length: 16 }, () => Array.from({ length: 24 }, () => "Vehicle").join("\t")).join("\n");
  const g = readLayout(big);
  assert.equal(g.format, 384);
  assert.equal(Object.keys(g.wells).length, 384);
  const short = ["\t1\t2\t3", "A\tBlank\tVehicle\tX 1", "B\tBlank\tVehicle\tX 2"].join("\n");
  const s = readLayout(short);
  assert.deepEqual(Object.keys(s.wells), ["A1", "A2", "A3", "B1", "B2", "B3"]);
  assert.match(s.warnings[0], /2 × 3, not 8 × 12 or 16 × 24/);
  assert.throws(() => readLayout("hello\nworld"), /No layout found/);
  assert.throws(() => readLayout(""), /No layout found/);
});

test("a Tecan D300e Tabular report: dispensed wells, fluid and concentration, mixed wells reported", () => {
  // the Tabular sheet's columns (D300e Dispensing Software User Guide, p.88)
  const text = [
    "Plate ID,Plate,Dispensed Well,Dispensed Row,Dispensed Col,Non-random Well,Non-random Row,Non-random Col,"
    + "Well Contents,Single Fluid Concentration,Units,Conc. (µM) Fluid 1,Conc. (µM) Fluid 2",
    ",1,A01,1,1,A01,1,1,Fluid 1,9.99000999,µM,9.99000999,",
    ",1,A02,1,2,A02,1,2,Fluid 1,2.519367164,µM,2.519367164,",
    ",1,A03,1,3,A03,1,3,2 Fluids,,µM,1,1",
    ",1,A04,1,4,A04,1,4,,,,,",
    ",2,A01,1,1,A01,1,1,Fluid 2,5,µM,,5",
  ].join("\n");
  const got = readLayout(text);
  assert.deepEqual(got.wells, {
    A1: { role: "sample", compound: "Fluid 1", conc: 9.99000999 },
    A2: { role: "sample", compound: "Fluid 1", conc: 2.519367164 },
  });
  assert.equal(got.unit, "µM");
  assert.deepEqual(got.warnings, [
    "The report lists 2 plates; plate 1 was read.",
    "1 well with more than one fluid left out (A3): a plate map holds one compound per well.",
    "Mark the vehicle, blank and control wells on the map: the report names fluids, not roles.",
  ]);
});

test("layouts the project carries: plate QC sheets and recipes with a plate map", () => {
  const sheets = [
    { kind: "results", id: "r1", name: "Plate QC of Screen 1", analysis: "assay_plate", parentId: "d1",
      options: { format: 96, wells: { A1: { role: "blank" }, A2: { role: "negative" } } } },
    { kind: "results", id: "r2", name: "t test", analysis: "ttest", parentId: "d1", options: {} },
  ];
  const recipes = [{ id: "x", name: "Gen5 kinetic", savedAt: "", basis: "", spec: { plateMap: { P24: { role: "blank" } } } }];
  const t = projectTemplates({ sheets, recipes } as never);
  assert.deepEqual(t.map((x) => [x.id, x.format, Object.keys(x.wells).length]),
    [["project:r1", 96, 2], ["recipe:x", 384, 1]]);
  assert.equal(t[0].description, "The plate map of “Plate QC of Screen 1” in this project.");
});

test("a map the project holds twice is offered once", () => {
  const wells = { A1: { role: "blank" }, A2: { role: "negative" } };
  const sheets = [
    { kind: "results", id: "r1", name: "Plate QC of Screen 1", analysis: "assay_plate", parentId: "d1",
      options: { format: 96, wells } },
    { kind: "results", id: "r2", name: "Plate QC of Screen 2", analysis: "assay_plate", parentId: "d2",
      options: { format: 96, wells: { A2: { role: "negative" }, A1: { role: "blank" } } } },
    { kind: "results", id: "r3", name: "Plate QC of Screen 3", analysis: "assay_plate", parentId: "d3",
      options: { format: 384, wells } },
  ];
  const recipes = [{ id: "x", name: "Same map", savedAt: "", basis: "", spec: { plateMap: wells } }];
  assert.deepEqual(projectTemplates({ sheets, recipes } as never).map((x) => x.id), ["project:r1", "project:r3"]);
});
