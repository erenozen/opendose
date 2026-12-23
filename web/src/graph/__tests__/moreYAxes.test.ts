// Third and fourth Y axes (apply.ts). Run: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyFormat, tagTrace, type Trace } from "../apply.ts";
import { normalizeFormat } from "../format.ts";

const ctx = { dark: false, scheme: "default" as const, datasets: ["Temp", "pH", "O2"] };
const traces = (): Trace[] => [[1, 2, 3], [7.1, 7.2, 7.0], [210, 190, 230]].map((y, ds) =>
  tagTrace({ x: [0, 1, 2], y, mode: "lines", line: { color: ["#111111", "#222222", "#333333"][ds] } },
    { ds, role: "points", rows: [0, 1, 2] }));

test("data sets on a third Y axis get their own offset right-hand axis", () => {
  const f = normalizeFormat({ datasets: { 1: { rightAxis: true }, 2: { yAxis: 3 } },
    yMore: [{ title: "O2 (µM)", min: 0, max: 300 }] });
  const { traces: t, layout: l } = applyFormat(traces(), {}, f, ctx);
  assert.deepEqual(t.map((x) => x.yaxis), [undefined, "y2", "y7"]);
  assert.equal(l.yaxis7.overlaying, "y");
  assert.equal(l.yaxis7.title.text, "O2 (µM)");
  assert.deepEqual(l.yaxis7.range, [0, 300]);
  assert.equal(l.yaxis7.linecolor, "#333333");
  assert.ok(l.xaxis.domain[1] < 1 && l.yaxis7.position > l.xaxis.domain[1]);
  assert.equal(l.yaxis8, undefined);
});

test("the numbers of the outermost axis have room, and a lone extra axis stands at the plot's edge", () => {
  const lone = applyFormat(traces(), {}, normalizeFormat({ datasets: { 2: { yAxis: 3 } } }), ctx).layout;
  assert.equal(lone.xaxis.domain[1], 1);
  assert.equal(lone.yaxis7.position, 1);
  assert.ok(lone.margin.r >= 56);
  const both = applyFormat(traces(), {}, normalizeFormat({ datasets: { 1: { yAxis: 3 }, 2: { yAxis: 4 } },
    yMore: [{}, { title: "O2" }] }), ctx).layout;
  assert.equal(both.yaxis7.position, both.xaxis.domain[1]);
  assert.equal(both.yaxis8.position, 1);
  assert.ok(both.margin.r >= 76);
});

test("with every data set on an extra axis, a hidden left axis keeps them drawn", () => {
  const two = traces().slice(0, 2);
  const { traces: t, layout: l } = applyFormat(two, {}, normalizeFormat({ datasets: { 0: { yAxis: 3 }, 1: { yAxis: 4 } } }), ctx);
  assert.deepEqual(t.map((x) => x.yaxis), ["y7", "y8", undefined]);
  assert.deepEqual([t[2].y, t[2].showlegend, l.yaxis.visible], [[null], false, false]);
});
