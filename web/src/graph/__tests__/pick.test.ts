// Click a graph element to format it, edit titles in place (P-106): what a
// click lands on, where a dropped legend settles, and where an edited
// title is saved. Run: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  commitPick, editableInPlace, hitTest, pickLabel, pickText, samePick, snapLegend,
  type PlotGeometry, type PickTexts,
} from "../pick.ts";
import { plotConfig } from "../edits.ts";
import { applyFormat, tagTrace } from "../apply.ts";
import type { GraphFormat } from "../format.ts";

// A 600 x 400 graph: plot area 80..560 x 40..340, a title above, axis
// titles left and below, a legend at the top right inside.
const g: PlotGeometry = {
  plot: { left: 80, top: 40, right: 560, bottom: 340 },
  title: { left: 250, top: 8, right: 390, bottom: 26 },
  axisTitles: {
    x: { left: 290, top: 372, right: 350, bottom: 388 },
    y: { left: 12, top: 150, right: 28, bottom: 230 },
  },
  legend: { left: 470, top: 48, right: 552, bottom: 96 },
  axes: { x: true, y: true },
};

test("hitTest: titles, legend, then the axis bands beside the plot area", () => {
  assert.deepEqual(hitTest(g, 300, 15), { kind: "title" });
  assert.deepEqual(hitTest(g, 300, 4), { kind: "title" }, "4 px of slack around a title");
  assert.deepEqual(hitTest(g, 20, 190), { kind: "axisTitle", axis: "y" });
  assert.deepEqual(hitTest(g, 320, 380), { kind: "axisTitle", axis: "x" });
  assert.deepEqual(hitTest(g, 60, 200), { kind: "axis", axis: "y" }, "the Y tick labels");
  assert.deepEqual(hitTest(g, 300, 355), { kind: "axis", axis: "x" }, "the X tick labels");
  assert.deepEqual(hitTest(g, 500, 70), { kind: "legend", ds: null });
  assert.equal(hitTest(g, 300, 200), null, "inside the plot area: Plotly reports the mark");
  assert.equal(hitTest(g, 20, 20), null, "the corner beyond both axes");
  assert.equal(hitTest(g, 580, 200), null, "no right Y axis drawn");
  assert.deepEqual(hitTest({ ...g, axes: { ...g.axes, y2: true } }, 580, 200),
    { kind: "axis", axis: "y2" });
  assert.equal(hitTest({ ...g, axes: { x: true, y: false } }, 60, 200), null, "a hidden axis");
});

test("double click: same element, and only titles and legend entries edit in place", () => {
  assert.ok(samePick({ kind: "axis", axis: "y" }, { kind: "axis", axis: "y" }));
  assert.ok(!samePick({ kind: "axis", axis: "y" }, { kind: "axis", axis: "x" }));
  assert.ok(!samePick(null, { kind: "title" }));
  assert.ok(editableInPlace({ kind: "title" }));
  assert.ok(editableInPlace({ kind: "axisTitle", axis: "x" }));
  assert.ok(editableInPlace({ kind: "legend", ds: 1 }));
  assert.ok(!editableInPlace({ kind: "legend", ds: null }));
  assert.ok(!editableInPlace({ kind: "axis", axis: "y" }));
  assert.ok(!editableInPlace({ kind: "dataset", ds: 0 }));
});

test("snapLegend: the nearest Legend position Format graph offers", () => {
  assert.equal(snapLegend(0.2, 0.8), "top-left");
  assert.equal(snapLegend(0.8, 0.8), "top-right");
  assert.equal(snapLegend(0.2, 0.2), "bottom-left");
  assert.equal(snapLegend(0.8, 0.1), "bottom-right");
  assert.equal(snapLegend(0.5, 0.5), "top-right");
  assert.equal(snapLegend(1.1, 0.5), "right");
  assert.equal(snapLegend(0.5, 1.08), "top");
  assert.equal(snapLegend(0.5, -0.2), "bottom");
});

const texts = (format: GraphFormat = {}): PickTexts => ({
  format, titles: { x: "", y: "Signal" }, auto: { x: "Dose", y: "Response" },
  datasets: ["Control", "Drug"],
});

test("pickText: the text as stored, or the automatic text", () => {
  assert.equal(pickText({ kind: "title" }, texts()), null, "no title to edit");
  assert.equal(pickText({ kind: "title" }, texts({ title: "*Gapdh* mRNA" })), "*Gapdh* mRNA");
  assert.equal(pickText({ kind: "axisTitle", axis: "x" }, texts()), "Dose");
  assert.equal(pickText({ kind: "axisTitle", axis: "y" }, texts()), "Signal");
  assert.equal(pickText({ kind: "axisTitle", axis: "y2" }, texts({ y2: { title: "Rate" } })), "Rate");
  assert.equal(pickText({ kind: "legend", ds: 1 }, texts()), "Drug");
  assert.equal(pickText({ kind: "legend", ds: 1 }, texts({ datasets: { 1: { legend: "Drug, 10 µM" } } })),
    "Drug, 10 µM");
  assert.equal(pickText({ kind: "legend", ds: null }, texts()), null);
  assert.equal(pickText({ kind: "axis", axis: "y" }, texts()), null);
  assert.equal(pickLabel({ kind: "legend", ds: 0 }, ["Control"]), "Legend text of “Control”");
  assert.equal(pickLabel({ kind: "axisTitle", axis: "y" }, []), "Y axis title");
});

test("commitPick: saved where the format dialogs keep it", () => {
  const t1 = commitPick({ kind: "title" }, "IC~50~ of *Gapdh*", texts());
  assert.deepEqual(t1, { format: { title: "IC~50~ of *Gapdh*" } });
  assert.deepEqual(commitPick({ kind: "title" }, "  ", texts({ title: "Old" })), { format: {} },
    "a cleared title is removed");
  const y = commitPick({ kind: "axisTitle", axis: "y" }, "Viability (%)", texts());
  assert.deepEqual(y.titles, { x: "", y: "Viability (%)" });
  const x = commitPick({ kind: "axisTitle", axis: "x" }, "Dose", texts());
  assert.deepEqual(x.titles, { x: "", y: "Signal" }, "the automatic title stays automatic");
  const y2 = commitPick({ kind: "axisTitle", axis: "y2" }, "", texts({ y2: { title: "Rate" } }));
  assert.deepEqual(y2.format, {}, "a cleared right Y title goes");
  const l = commitPick({ kind: "legend", ds: 1 }, "Drug (n = 6)", texts());
  assert.deepEqual(l.format, { datasets: { 1: { legend: "Drug (n = 6)" } } });
  const back = commitPick({ kind: "legend", ds: 1 }, "Drug", texts(l.format));
  assert.deepEqual(back.format, {}, "the data set's own name is automatic again");
});

test("plotConfig: an editable graph drags its legend; a layout or frozen graph is untouched", () => {
  const base = { responsive: true };
  assert.equal(plotConfig(base, {}, false), base, "not editable: the same object");
  const cfg = plotConfig(base, {}, true) as Record<string, unknown>;
  assert.deepEqual(cfg.edits, { legendPosition: true });
  assert.equal(cfg.showAxisRangeEntryBoxes, false, "a click on an axis opens Format axes");
  const ann = plotConfig(base, { annotations: [{ id: "a", kind: "text", ref: "data", text: "x", x: 0, y: 0 }] },
    true) as Record<string, unknown>;
  assert.deepEqual(ann.edits, { annotationPosition: true, annotationTail: true, legendPosition: true });
});

test("a legend position sets an edit revision so a drop at the same place snaps back", () => {
  const traces = [tagTrace({ type: "scatter", x: [1], y: [1], name: "A" }, { ds: 0, role: "points" })];
  const ctx = { dark: false, scheme: "default" as never, datasets: ["A"], editRevision: 3 };
  const plain = applyFormat(traces, {}, { title: "T" }, ctx);
  assert.equal(plain.layout.editrevision, undefined, "no legend position: layout as before");
  const placed = applyFormat(traces, {}, { legend: { position: "top-left" } }, ctx);
  assert.equal(placed.layout.editrevision, "3");
});
