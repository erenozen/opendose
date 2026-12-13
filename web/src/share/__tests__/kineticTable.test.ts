// P-113: kinetic plate-reader tables (time down the rows, wells across) to
// an XY table grouped by a plate map. Fixtures and their layout sources:
// web/e2e-fixtures/plate-exports/make_fixtures.py.
// Run: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { textOf } from "../../lib/fileText.ts";
import { normalizeTable } from "../../project/table.ts";
import { kineticPayload, DEFAULT_KINETIC } from "../../sheets/assays/kinetic/model.ts";
import { assignRole, assignSeries, type PlateMap } from "../../sheets/assays/plate/model.ts";
import { concGroup, findKineticReads, kineticTableRecipe, readSeconds, timeHeader } from "../recipes/kineticTable.ts";
import { initialConfig, runPipeline } from "../recipes/pipeline.ts";
import { detectRecipe, parseSource } from "../recipes/presets.ts";

const FIX = new URL("../../../e2e-fixtures/plate-exports/", import.meta.url);
const fixture = (name: string) => textOf(new Uint8Array(readFileSync(new URL(name, FIX))));

/** Column 1 blank, columns 2–12 the substrate halving from 1600, rows A–H
 *  replicates: the fixture's design. */
function kineticMap(): PlateMap {
  let m: PlateMap = {};
  m = assignRole(m, { r0: 0, r1: 7, c0: 0, c1: 0 }, "blank");
  m = assignSeries(m, { r0: 0, r1: 7, c0: 1, c1: 11 },
    { compound: "pNPP", mode: "dilution", top: 1600, factor: 2, list: [], direction: "right" });
  return m;
}

function stage(text: string, params: Record<string, string> = {}, map: PlateMap | null = null) {
  const m = parseSource(text);
  const recipe = detectRecipe(m);
  const staged = recipe.stage(m, params);
  const cfg = { ...initialConfig(staged), params, plateMap: map };
  const out = runPipeline(staged.staging, cfg, { wells: staged.wells, yTitle: staged.yTitle });
  return { recipe, staged, out, table: out.result!.table };
}

test("Gen5 kinetic export: recognised, 96 wells × 60 reads, temperature and OVRFLW reported", () => {
  const { recipe, staged, table } = stage(fixture("gen5-kinetic-96x60.txt"));
  assert.equal(recipe.id, "kinetic");
  assert.deepEqual(staged.notes, [
    "96 wells × 60 reads (0 to 29.5 min); Read 1:405.",
    "Temperature (T° Read 1:405) is not imported.",
    "24 readings marked “OVRFLW” (overflow) in 8 wells (A2, B2, C2, D2, E2, F2 …) read as missing.",
  ]);
  assert.equal(table.type, "xy");
  assert.equal(table.xTitle, "Time (min)");
  assert.equal(table.yTitle, "Read 1:405");
  assert.equal(table.x.length, 60);
  assert.equal(table.x[59], "29.5");
  assert.equal(table.datasets.length, 96);
  assert.equal(table.datasets[0].name, "A1");
  // OVRFLW cells are empty, never a number
  const a2 = table.datasets.find((d) => d.name === "A2")!;
  assert.deepEqual(a2.rows.slice(57).map((r) => r[0]), ["", "", ""]);
  assert.deepEqual(staged.wells, { column: 2, format: 96 });
});

test("Gen5 kinetic export grouped by the plate map equals the same data typed as an XY table", () => {
  const text = fixture("gen5-kinetic-96x60.txt");
  const { table, out } = stage(text, { names: "conc" }, kineticMap());
  assert.equal(out.error, "");
  assert.deepEqual(table.datasets.map((d) => d.name),
    ["Blank", "1600", "800", "400", "200", "100", "50", "25", "12.5", "6.25", "3.125", "1.5625"]);
  assert.deepEqual(table.datasets[1].subTitles, ["A2", "B2", "C2", "D2", "E2", "F2", "G2", "H2"]);
  // the same file read by hand: split the lines, time h:mm:ss to minutes,
  // well A1 … H12 in columns 3 … 98, grouped by column number
  const lines = text.split(/\r?\n/);
  const h = lines.findIndex((l) => l.startsWith("Time\tT"));
  const body = lines.slice(h + 1, h + 61).map((l) => l.split("\t"));
  const head = lines[h].split("\t");
  const minutes = body.map((r) => {
    const [hh, mm, ss] = r[0].split(":").map(Number);
    return String(hh * 60 + mm + ss / 60);
  });
  const col = (well: string) => head.indexOf(well);
  const cell = (r: string[], well: string) => (r[col(well)] === "OVRFLW" ? "" : r[col(well)]);
  const groups: [string, number][] = [["Blank", 1], ...Array.from({ length: 11 }, (_, k): [string, number] =>
    [String(1600 / 2 ** k), k + 2])];
  const hand = normalizeTable({
    type: "xy", x: minutes, xTitle: "Time (min)", yTitle: "Read 1:405",
    datasets: groups.map(([name, c]) => ({
      name, rows: body.map((r) => "ABCDEFGH".split("").map((row) => cell(r, `${row}${c}`))),
    })),
  });
  const o = { ...DEFAULT_KINETIC, blankIndex: 0 };
  assert.deepEqual(kineticPayload(table, o), kineticPayload(hand, o));
});

test("Gen5 well data table (report layout): Kinetic read, times written 0:00:30 s", () => {
  // Gen5 User's Guide PN 5321001 rev D p.342, first rows and wells A1–A3
  const text = ["420", "", "Kinetic read\tA1\tA2\tA3", "0:00:00 s\t0.069\t0.062\t0.057",
    "0:00:30 s\t0.083\t0.078\t0.072", "0:01:00 s\t0.097\t0.095\t0.088"].join("\n");
  const { recipe, table } = stage(text);
  assert.equal(recipe.id, "kinetic");
  assert.deepEqual(table.x, ["0", "0.5", "1"]);
  assert.deepEqual(table.datasets.map((d) => d.rows.map((r) => r[0])),
    [["0.069", "0.083", "0.097"], ["0.062", "0.078", "0.095"], ["0.057", "0.072", "0.088"]]);
});

test("SoftMax Pro kinetic column format: Time, Temperature, wells; ~End ends the table", () => {
  const { recipe, staged, table } = stage(fixture("softmax-kinetic-columns.txt"), { unit: "s" });
  assert.equal(recipe.id, "kinetic");
  assert.equal(table.xTitle, "Time (s)");
  assert.deepEqual(table.x.slice(0, 3), ["0", "30", "60"]);
  assert.equal(table.datasets.length, 24);
  assert.ok(staged.notes.includes("Temperature (Temperature(°C)) is not imported."), staged.notes.join(" | "));
});

test("time cells and headers", () => {
  assert.equal(readSeconds("0:05:30", null), 330);
  assert.equal(readSeconds("46:18:22", null), 46 * 3600 + 18 * 60 + 22);
  assert.equal(readSeconds("0:00:30 s", null), 30);
  assert.equal(readSeconds("1 h 30 min", null), 5400);
  assert.equal(readSeconds("90", "s"), 90);
  assert.equal(readSeconds("1,5", "min"), 90);       // decimal comma
  assert.equal(readSeconds("5:30", null), null);      // minutes or hours: refused
  assert.equal(readSeconds("90", null), null);        // no unit to read it in
  assert.deepEqual(timeHeader("Time [s]"), { unit: "s" });
  assert.deepEqual(timeHeader("Kinetic read"), { unit: null });
  assert.equal(timeHeader("Date Time"), null);
});

test("edge cases: unreadable times, repeated wells, text cells, several tables, hours", () => {
  const block = (label: string, v: number) => [label, "", "Time\tA1\tA1\tB01\tNote",
    `0:00:00\t${v}\t9\t1\tx`, `0:05\t${v}\t9\t1\tx`, `0:10:00\t?????\t9\t2\tx`, `0:20:00\t${v + 1}\t9\t3\tx`, ""];
  const text = [...block("Read 1:450", 1), ...block("Read 2:620", 5)].join("\n");
  const reads = findKineticReads(parseSource(text));
  assert.equal(reads.length, 2);
  const { staged, table } = stage(text, { table: "2", unit: "h" });
  assert.deepEqual(staged.notes, [
    "2 wells × 3 reads (0 to 0.333333333333 h); Read 2:620.",
    "2 kinetic tables in the file (Read 1:450, Read 2:620); choose which one to read under “Kinetic table”.",
    "1 reading marked “?????” in 1 well (A1) read as missing.",
    "1 read without a readable time left out (“0:05”).",
    "Not read as wells: “Note”.",
    "Wells named twice (the second left out): A1.",
  ]);
  assert.deepEqual(table.datasets.map((d) => d.name), ["A1", "B1"]);
  assert.deepEqual(table.datasets[0].rows.map((r) => r[0]), ["5", "", "6"]);
  assert.equal(table.xTitle, "Time (h)");
});

test("not a kinetic table: one well, no time column, Incucyte's Date Time / Elapsed", () => {
  assert.equal(kineticTableRecipe.detect(parseSource("Time\tA1\n0:00:00\t1\n0:01:00\t2\n")), 0);
  assert.equal(kineticTableRecipe.detect(parseSource("Read\tA1\tA2\n1\t1\t2\n")), 0);
  assert.equal(kineticTableRecipe.detect(parseSource("Date Time\tElapsed\tB2\tB3\nx\t0\t1\t2\n")), 0);
  assert.throws(() => kineticTableRecipe.stage(parseSource("a\tb\n1\t2\n")), /No kinetic table found/);
});

test("concentration names for the kinetic rates module: substrate as a number, controls by role", () => {
  assert.equal(concGroup({ role: "sample", compound: "pNPP", conc: 0.5 }), "0.5");
  assert.equal(concGroup({ role: "sample", compound: "pNPP" }), "pNPP");
  assert.equal(concGroup({ role: "blank" }), "Blank");
  assert.equal(concGroup(undefined), "");
});
