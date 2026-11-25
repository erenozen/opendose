// Import: filter rows on a column's value, reflow, Info & Notes from the
// lines above the data (importText.ts). Run: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_FILTER, DEFAULT_SOURCE, headerInfo, prepareImport, reflowRows } from "../importText.ts";

const csv = "Group,Dose,Value\nA,1,10\nB,1,12\nA,2,20\nB,2,22\nA,3,30\n";

test("keep rows where a column has a value (text or number)", () => {
  const src = { ...DEFAULT_SOURCE, titlesRow: true };
  const a = prepareImport(csv, src, { ...DEFAULT_FILTER, where: { col: 1, op: "eq", value: "a" } });
  assert.deepEqual(a.rows.map((r) => r[2]), ["10", "20", "30"]);
  const big = prepareImport(csv, src, { ...DEFAULT_FILTER, where: { col: 2, op: "ge", value: "2" } });
  assert.deepEqual(big.rows.map((r) => r[2]), ["20", "22", "30"]);
});

test("reflow: N per row, or N per column", () => {
  const m = [["1"], ["2"], ["3"], ["4"], ["5"], ["6"], ["7"]];
  assert.deepEqual(reflowRows(m, 3, "rows"), [["1", "2", "3"], ["4", "5", "6"], ["7", "", ""]]);
  assert.deepEqual(reflowRows(m, 2, "columns"), [["1", "5"], ["2", "6"], ["3", "7"], ["4", ""]]);
  const p = prepareImport("1\n2\n3\n4\n5\n6\n", DEFAULT_SOURCE, { ...DEFAULT_FILTER, reflow: { per: 3, by: "rows" } });
  assert.deepEqual(p.rows, [["1", "2", "3"], ["4", "5", "6"]]);
});

test("Info & Notes from the lines above the data", () => {
  const text = "Instrument: Victor X3\nOperator\tSam\nDate,2026-11-01\nfree text line\nX,Y\n1,2\n";
  const h = headerInfo(text, 4)!;
  assert.deepEqual(h.constants, [{ name: "Instrument", value: "Victor X3" }, { name: "Operator", value: "Sam" },
    { name: "Date", value: "2026-11-01" }]);
  assert.match(h.notes, /free text line/);
  assert.equal(headerInfo(text, 0), null);
});

test("imported header lines land in the table's Info sheet", async () => {
  const { withImportedInfo } = await import("../infoLinks.ts");
  const p = { title: "", prefs: {}, sheets: [{ id: "d", kind: "data", name: "Plate", table: {} }] } as never;
  let n = 0;
  const q = withImportedInfo(p, "d", { constants: [{ name: "Operator", value: "Sam" }], notes: "Run 1" }, () => `i${++n}`) as
    { sheets: { kind: string; parentId?: string; constants?: unknown; notes?: string; name: string }[] };
  const info = q.sheets[1];
  assert.deepEqual([info.kind, info.parentId, info.name, info.notes], ["info", "d", "Info: Plate", "Run 1"]);
  assert.deepEqual(info.constants, [{ name: "Operator", value: "Sam" }]);
  const r = withImportedInfo(q as never, "d", { constants: [{ name: "operator", value: "Ana" }], notes: "Run 2" }, () => "x") as typeof q;
  assert.equal(r.sheets.length, 2);
  assert.deepEqual(r.sheets[1].constants, [{ name: "Operator", value: "Ana" }]);
  assert.equal(r.sheets[1].notes, "Run 1\n\nRun 2");
});
