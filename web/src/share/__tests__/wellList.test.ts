// P-114: well-list plate exports (one row per well) read as the same
// plate as a grid export: identical tables through the recipes, identical
// plates (so identical Z′) in the plate wizard. Fixtures and their layout
// sources: web/e2e-fixtures/plate-exports/make_fixtures.py.
// Run: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { textOf } from "../../lib/fileText.ts";
import {
  assignRole, assignSeries, DEFAULT_PLATE_OPTIONS, findPlates, platePayloads, plateTable, type PlateMap,
} from "../../sheets/assays/plate/model.ts";
import { initialConfig, runPipeline } from "../recipes/pipeline.ts";
import { detectRecipe, parseSource, recipeById } from "../recipes/presets.ts";
import { findWellList, wellListPlates } from "../recipes/wellList.ts";

const FIX = new URL("../../../e2e-fixtures/plate-exports/", import.meta.url);
const fixture = (name: string) => parseSource(textOf(new Uint8Array(readFileSync(new URL(name, FIX)))));

/** The endpoint plate's design: column 1 blank, 2 vehicle, 12 kill
 *  control; Drug A (rows A–D) and Drug B (rows E–H), nine 1:3
 *  concentrations from 10 in columns 3–11. */
function endpointMap(): PlateMap {
  let m: PlateMap = {};
  m = assignRole(m, { r0: 0, r1: 7, c0: 0, c1: 0 }, "blank");
  m = assignRole(m, { r0: 0, r1: 7, c0: 1, c1: 1 }, "negative");
  m = assignRole(m, { r0: 0, r1: 7, c0: 11, c1: 11 }, "positive");
  m = assignSeries(m, { r0: 0, r1: 3, c0: 2, c1: 10 },
    { compound: "Drug A", mode: "dilution", top: 10, factor: 3, list: [], direction: "right" });
  m = assignSeries(m, { r0: 4, r1: 7, c0: 2, c1: 10 },
    { compound: "Drug B", mode: "dilution", top: 10, factor: 3, list: [], direction: "right" });
  return m;
}

function grouped(m: string[][], map: PlateMap | null) {
  const recipe = detectRecipe(m);
  const staged = recipe.stage(m);
  const cfg = { ...initialConfig(staged), plateMap: map };
  const out = runPipeline(staged.staging, cfg, { wells: staged.wells, yTitle: staged.yTitle });
  return { recipe, staged, out, table: out.result!.table };
}

/** A table's numbers, data set by data set (text formatting aside). */
const numbers = (t: { datasets: { name: string; rows: string[][] }[] }) =>
  t.datasets.map((d) => [d.name, d.rows.map((r) => r.map((c) => (c === "" ? null : Number(c))))]);

test("MARS table view and the grid of the same plate give identical tables through the plate map", () => {
  const grid = grouped(fixture("plate-grid.txt"), endpointMap());
  const mars = grouped(fixture("mars-table-view.csv"), endpointMap());
  assert.equal(grid.recipe.id, "plate");
  assert.equal(mars.recipe.id, "tidy");
  assert.equal(grid.out.error, "");
  assert.equal(mars.out.error, "");
  assert.equal(mars.table.type, "column");
  assert.deepEqual(numbers(mars.table), numbers(grid.table));
  assert.deepEqual(grid.table.datasets.map((d) => d.name).slice(0, 4), ["Blank", "Vehicle", "Drug A 10", "Drug A 3.33"]);
  assert.equal(grid.table.datasets.find((d) => d.name === "Vehicle")!.rows.length, 8);
  assert.deepEqual(mars.staged.notes, ["Wells read from “Well Row” and “Well Col”: 96 wells; values from “1”. "
    + "Group the wells with a plate map on the Columns step."]);
});

test("a two-plate well list (Plate, Well as A01, Signal): plate 1 equals the grid; plates kept apart", () => {
  const m = fixture("well-list-2plates.csv");
  const list = grouped(m, endpointMap());
  assert.match(list.staged.notes[0], /^Well column “Well” recognised: 96 wells on 2 plates \(“Plate”\); A01 is read as A1; values from “Signal”\./);
  const grid = grouped(fixture("plate-grid.txt"), endpointMap());
  // every group holds plate 1's wells, then plate 2's
  const values = (t: typeof grid.table, name: string) =>
    t.datasets.find((d) => d.name === name)!.rows.map((r) => r[0]).filter((c) => c !== "").map(Number);
  for (const d of grid.table.datasets) {
    const g = values(grid.table, d.name);
    const l = values(list.table, d.name);
    assert.deepEqual(l.slice(0, g.length), g, d.name);
    assert.equal(l.length, 2 * g.length, d.name);
  }
  // the subject is plate and well, so the two plates' A1 never pair up
  assert.equal(list.out.records.columns.find((c) => c.role === "subject")?.name, "Plate and well");
  // without a map: one group of all 192 values, nothing paired
  const plain = grouped(m, null);
  assert.equal(plain.table.datasets.length, 1);
  assert.equal(plain.table.datasets[0].rows.length, 192);
});

test("the plate wizard reads a well list as the grid's plates: identical plates, identical QC payloads", () => {
  const fromGrid = findPlates([fixture("plate-grid.txt")]);
  const fromMars = findPlates([fixture("mars-table-view.csv")]);
  const fromList = findPlates([fixture("well-list-2plates.csv")]);
  assert.deepEqual(fromMars.plates, fromGrid.plates);
  assert.equal(fromList.plates.length, 2);
  assert.deepEqual(fromList.plates[0], fromGrid.plates[0]);
  assert.deepEqual(fromMars.warnings, ["Read from a well list: the “1” column of one plate."]);
  assert.deepEqual(fromList.warnings, ["Read from a well list: the “Signal” column of 2 plates (plate 1, plate 2)."]);
  const o = { ...DEFAULT_PLATE_OPTIONS, wells: endpointMap() };
  assert.deepEqual(platePayloads(plateTable(fromMars.plates, 96), o), platePayloads(plateTable(fromGrid.plates, 96), o));
});

test("well lists: A01 and A1, wells twice, text readings, 384 wells, the reading column", () => {
  const m = parseSource(["Run 3", "", "Well,Type,Conc,Result", "A01,S,1,10", "A02,S,2,OVRFLW",
    "A1,S,1,99", "P24,S,3,30", ""].join("\n"));
  const wl = findWellList(m)!;
  assert.equal(wl.header, 2);
  assert.equal(wl.headers[wl.value], "Result");
  const got = wellListPlates(wl);
  assert.equal(got.format, 384);
  assert.equal(got.plates.length, 1);
  assert.equal(got.plates[0][0][0], 10);
  assert.equal(got.plates[0][0][1], null);
  assert.equal(got.plates[0][15][23], 30);
  assert.deepEqual(got.warnings, ["Wells listed twice on one plate (the first reading kept): A1 (plate 1).",
    "1 reading marked “OVRFLW” read as missing."]);
  // not a well list: too few rows that name a well, or no numbers beside them
  assert.equal(findWellList(parseSource("Well,Result\nA1,1\nfoo,2\nbar,3\n")), null);
  assert.equal(findWellList(parseSource("Well,Note\nA1,x\nA2,y\n")), null);
  // a tidy table without a well column is read as before
  assert.equal(recipeById("tidy").stage(parseSource("group,value\na,1\nb,2\n")).wells, undefined);
});

test("a repeat column splits the plates; each repeat is reported", () => {
  const rows = ["Plate,Repeat,Well,Signal"];
  for (const rep of [1, 2]) for (const w of ["A1", "A2"]) rows.push(`1,${rep},${w},${rep * 10}`);
  const got = wellListPlates(findWellList(parseSource(rows.join("\n")))!);
  assert.equal(got.plates.length, 2);
  assert.deepEqual(got.names, ["plate 1, repeat 1", "plate 1, repeat 2"]);
  assert.equal(got.plates[1][0][1], 20);
  assert.match(got.warnings[0], /“Repeat” column has 2 values/);
});
