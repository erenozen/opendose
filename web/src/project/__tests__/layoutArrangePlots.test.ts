// Align plot areas in a layout (P-110, layoutArrange.ts): which graphs it
// works on, columns and rows of graph boxes, the boxes that make their
// plot-area edges coincide, and the shared Y range. Run: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  alignedRects, alignGroups, edgeSpread, plotAlignScope, sharedRange, type Margins, type Placed,
} from "../layoutArrange.ts";
import { PX_PER_MM } from "../layout.ts";

const K = PX_PER_MM;

// Two graphs stacked in a column: the top one has wide tick labels
// (left margin 72 px), the bottom one narrow ones (40 px).
const top: Placed = { id: "a", x: 15, y: 15, w: 90, h: 60 };
const bottom: Placed = { id: "b", x: 15, y: 80, w: 90, h: 60 };
const right: Placed = { id: "c", x: 110, y: 15, w: 80, h: 60 };

test("plotAlignScope: two or more selected graphs, else every graph on the page", () => {
  const all = [top, bottom, right];
  assert.deepEqual(plotAlignScope(all, []).map((g) => g.id), ["a", "b", "c"]);
  assert.deepEqual(plotAlignScope(all, ["a"]).map((g) => g.id), ["a", "b", "c"]);
  assert.deepEqual(plotAlignScope(all, ["a", "b"]).map((g) => g.id), ["a", "b"]);
  // a selected text block or picture does not count as a graph
  assert.deepEqual(plotAlignScope(all, ["a", "t1"]).map((g) => g.id), ["a", "b", "c"]);
});

test("alignGroups: stacked boxes are a column, boxes side by side a row", () => {
  const g = alignGroups([top, bottom, right]);
  assert.deepEqual(g.columns, [["a", "b"]]);
  assert.deepEqual(g.rows, [["a", "c"]]);
  assert.deepEqual(alignGroups([top]), { columns: [], rows: [] }, "one graph: nothing to align");
  const offset = { id: "d", x: 80, y: 80, w: 90, h: 60 };
  assert.deepEqual(alignGroups([top, offset]).columns, [],
    "less than half the narrower width shared: not a column");
  const chain = alignGroups([top, bottom, { id: "e", x: 20, y: 145, w: 80, h: 40 }]);
  assert.deepEqual(chain.columns, [["a", "b", "e"]], "A over B over C is one column");
});

test("alignedRects: the left axis lines coincide and the X axes have one length", () => {
  const groups = alignGroups([top, bottom]);
  const m = new Map<string, Margins>([
    ["a", { l: 72, r: 12, t: 10, b: 40 }],
    ["b", { l: 40, r: 30, t: 10, b: 40 }],
  ]);
  const before = edgeSpread(new Map([["a", top], ["b", bottom]]), m, groups);
  assert.equal(before, 32, "left edges 32 px apart before");
  const out = alignedRects([top, bottom], m, groups);
  const a = out.get("a")!, b = out.get("b")!;
  assert.ok(Math.abs((a.x * K + 72) - (b.x * K + 40)) < 1e-9, "left plot edges coincide");
  assert.ok(Math.abs(((a.x + a.w) * K - 12) - ((b.x + b.w) * K - 30)) < 1e-9, "right edges too");
  assert.ok(edgeSpread(out, m, groups) < 1e-9);
  // the wide-label graph keeps its place; the other moves right and narrows
  assert.ok(Math.abs(a.x - 15) < 1e-9, "the wide-label graph stays");
  assert.ok(b.x > 15 && b.x + b.w <= 15 + 90 + 1e-9, "inside its old box");
  assert.ok(a.x + a.w <= 15 + 90 + 1e-9);
  assert.equal(a.y, top.y, "a column leaves the vertical alone");
  assert.equal(b.h, bottom.h);
});

test("alignedRects: a row lines up tops and bottoms; boxes only shrink", () => {
  const groups = alignGroups([top, right]);
  const m = new Map<string, Margins>([
    ["a", { l: 60, r: 10, t: 8, b: 44 }],
    ["c", { l: 60, r: 10, t: 30, b: 60 }],
  ]);
  const out = alignedRects([top, right], m, groups);
  const a = out.get("a")!, c = out.get("c")!;
  assert.ok(Math.abs((a.y * K + 8) - (c.y * K + 30)) < 1e-9);
  assert.ok(Math.abs(((a.y + a.h) * K - 44) - ((c.y + c.h) * K - 60)) < 1e-9);
  for (const [r, o] of [[a, top], [c, right]] as const) {
    assert.ok(r.y >= o.y - 1e-9 && r.y + r.h <= o.y + o.h + 1e-9);
    assert.equal(r.x, o.x);
    assert.equal(r.w, o.w);
  }
});

test("alignedRects: invariant to the order of the panels", () => {
  const groups = alignGroups([bottom, top]);
  const m = new Map<string, Margins>([
    ["a", { l: 72, r: 12, t: 10, b: 40 }], ["b", { l: 40, r: 30, t: 10, b: 40 }]]);
  const one = alignedRects([top, bottom], m, alignGroups([top, bottom]));
  const two = alignedRects([bottom, top], m, groups);
  assert.deepEqual(one.get("a"), two.get("a"));
  assert.deepEqual(one.get("b"), two.get("b"));
});

test("alignedRects: panels that would leave no plot area keep their boxes", () => {
  const groups = { columns: [["a", "b"]], rows: [] };
  const m = new Map<string, Margins>([
    ["a", { l: 330, r: 0, t: 0, b: 0 }], ["b", { l: 0, r: 330, t: 0, b: 0 }]]);
  const out = alignedRects([top, bottom], m, groups);
  assert.deepEqual(out.get("a"), { x: top.x, y: top.y, w: top.w, h: top.h });
});

test("sharedRange: the union of linear or log ranges, else none", () => {
  assert.deepEqual(sharedRange([{ type: "linear", range: [0, 12] }, { type: "linear", range: [-2, 8] }]),
    { min: -2, max: 12 });
  const log = sharedRange([{ type: "log", range: [-1, 2] }, { type: "log", range: [0, 3] }])!;
  assert.ok(Math.abs(log.min - 0.1) < 1e-12 && Math.abs(log.max - 1000) < 1e-9);
  assert.equal(sharedRange([{ type: "linear", range: [0, 1] }, { type: "log", range: [0, 1] }]), null,
    "different scales");
  assert.equal(sharedRange([{ type: "category", range: [0, 1] }, { type: "category", range: [0, 2] }]),
    null);
  assert.equal(sharedRange([{ type: "linear", range: [5, 0] }, { type: "linear", range: [0, 1] }]), null,
    "a reversed axis");
  assert.equal(sharedRange([{ type: "linear", range: [0, 1] }]), null, "one graph");
  assert.equal(sharedRange([{ type: "linear", range: null }, { type: "linear", range: [0, 1] }]), null);
});
