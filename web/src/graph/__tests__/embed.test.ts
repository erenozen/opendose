// Embedded data / results tables (embed.ts cells; apply.ts drawing).
// Run: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeTable } from "../../project/table.ts";
import { applyFormat } from "../apply.ts";
import { embedCells, withEmbedCells, withoutEmbedCells } from "../embed.ts";
import { normalizeFormat } from "../format.ts";

const table = normalizeTable({ type: "xy", x: ["1", "2", "3"], xTitle: "Dose",
  datasets: [{ name: "A", rows: [["10", "12"], ["20", ""], ["", ""]] }, { name: "B<b>", rows: [["5"], ["6"], [""]] }] });

test("data cells: X, one value as typed, replicates as their mean; empty rows left out", () => {
  assert.deepEqual(embedCells({ source: "data" }, table, null), [["Dose", "A", "B<b>"], ["1", "11", "5"], ["2", "20", "6"]]);
});

test("results cells: fitted parameters of each data set", () => {
  const res = { datasets: [{ name: "A", fit: { param_order: ["Slope", "Yintercept"],
    params: { Slope: { value: 2.5 }, Yintercept: { value: -1 } }, goodness: { r_squared: 0.98765 } } }] };
  assert.deepEqual(embedCells({ source: "results" }, table, res), [["", "A"], ["Slope", "2.5"], ["Yintercept", "-1"], ["R²", "0.9877"]]);
});

test("drawn as one annotation per cell on a box, text escaped", () => {
  const f = withEmbedCells(normalizeFormat({ embed: { source: "data", corner: "top-right" } }), table, null);
  const { layout } = applyFormat([], {}, f, { dark: false, scheme: "default", datasets: [] });
  assert.equal(layout.annotations.length, 9);
  assert.ok(layout.annotations.some((a: { text: string }) => a.text === "<b>B&lt;b&gt;</b>"));
  assert.equal(layout.shapes.filter((s: { type: string }) => s.type === "rect").length, 1);
});

test("cells are drawn, never saved: withoutEmbedCells gives back the stored format", () => {
  const stored = normalizeFormat({ embed: { source: "data", corner: "top-right", maxRows: 5 } });
  const drawn = withEmbedCells(stored, table, null);
  assert.ok("cells" in drawn.embed!);
  assert.deepEqual(withoutEmbedCells(drawn), stored);
  assert.equal(withoutEmbedCells(stored), stored);
});
