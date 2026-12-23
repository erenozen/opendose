// Points coloured / shaped by a variable (apply.ts pointsByVariable).
// Run: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyFormat, tagTrace, type Trace } from "../apply.ts";
import { normalizeFormat } from "../format.ts";

const ctx = { dark: false, scheme: "default" as const, datasets: ["Ctrl", "Drug"], categorical: true,
  rowTitles: ["F", "M", "F", "M"] };
const traces = (): Trace[] => [0, 1].map((ds) => tagTrace({ type: "scatter", mode: "markers",
  x: [ds, ds, ds, ds], y: [1, 2, 3, 4], marker: { color: "#000000" } },
{ ds, role: "points", rows: [0, 1, 2, 3], keys: ["0:0", "1:0", "2:0", "3:0"] }));

test("colour by row title: one colour per level, a legend entry each", () => {
  const f = normalizeFormat({ pointsBy: { color: "rowTitle", shape: "rowTitle" } });
  const { traces: t } = applyFormat(traces(), {}, f, ctx);
  const c = t[0].marker.color as string[];
  assert.equal(c[0], c[2]);
  assert.notEqual(c[0], c[1]);
  assert.deepEqual(t[0].marker.symbol, ["circle", "square", "circle", "square"]);
  const legend = t.filter((x) => x.legendgroup === "pointsBy").map((x) => x.name);
  assert.deepEqual(legend, ["F", "M"]);
});

test("colour by subcolumn uses the replicate position", () => {
  const tr = [tagTrace({ type: "scatter", mode: "markers", x: [0, 0, 0], y: [1, 2, 3], marker: {} },
    { ds: 0, role: "points", keys: ["0:0", "0:1", "0:2"] })];
  const { traces: t } = applyFormat(tr, {}, normalizeFormat({ pointsBy: { color: "subcolumn" } }), ctx);
  assert.deepEqual(t.filter((x) => x.legendgroup === "pointsBy").map((x) => x.name),
    ["Replicate 1", "Replicate 2", "Replicate 3"]);
});
