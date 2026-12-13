// A graph card at phone width moves a side legend above the plot on screen
// only (graph/narrow.ts); the export puts the figure's legend back
// (export/figure.ts). Run: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { legendAbove } from "../narrow.ts";
import type { Layout } from "../apply.ts";

const side = { showlegend: true, legend: { font: { color: "#111" }, traceorder: "reversed" } } as Layout;

test("a legend at the right goes in one row above the plot; the figure's legend is kept", () => {
  const m = legendAbove(side, {})!;
  assert.deepEqual(m.screen.legend, { font: { color: "#111" }, traceorder: "reversed", orientation: "h",
    x: 0, xanchor: "left", y: 1.02, yanchor: "bottom" });
  assert.equal(m.figure.legend, side.legend);
  // the layout itself is not touched
  assert.deepEqual(side.legend, { font: { color: "#111" }, traceorder: "reversed" });
});

test("nothing moves: hidden, already horizontal, or placed in Format graph", () => {
  assert.equal(legendAbove({ ...side, showlegend: false } as Layout, {}), null);
  assert.equal(legendAbove(side, { legend: { show: "hide" } }), null);
  assert.equal(legendAbove(side, { legend: { position: "bottom" } }), null);
  assert.equal(legendAbove(side, { legend: { orientation: "v" } }), null);
  assert.equal(legendAbove({ legend: { orientation: "h", y: 1.02 } } as Layout, {}), null);
  // "auto" orientation is the graph's own: it moves
  assert.ok(legendAbove(side, { legend: { orientation: "auto" } }));
});
