// P-80: a figure in the project's decimal mark. The default returns the
// very same objects (pinned figures unchanged); otherwise Plotly gets
// `separators` and the text OpenDose wrote changes its separators only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { localizeFigure } from "../localizeFigure.ts";
import { DEFAULT_NUMBER_STYLE } from "../../lib/numberStyle.ts";
import { sanitizeReport, DEFAULT_REPORT } from "../../report/prefs.ts";
import { sanitizePrefs, DEFAULT_PREFS } from "../../project/prefs.ts";

const traces = [
  { type: "scatter", name: "IC50 = 1.23 µM", x: [0.5, 1.5], y: [2.25, 3], text: ["0.5", 7] },
  { type: "bar", name: "Control", hovertext: "Mean 12345.5" },
];
const layout = {
  xaxis: { title: { text: "Dose (mg/kg)" }, tickvals: [0.5, 1], ticktext: ["0.5", "1"] },
  yaxis2: { title: "Response 0.5" },
  annotations: [{ text: "P = 0.0321", x: 1, y: 2 }, { x: 0 }],
  legend: { title: { text: "Groups" } },
};

test("the default style returns the same traces and layout objects", () => {
  const out = localizeFigure(traces, layout, DEFAULT_NUMBER_STYLE);
  assert.equal(out.traces, traces);
  assert.equal(out.layout, layout);
  assert.equal("separators" in out.layout, false);
});

test("decimal comma: separators, tick text, titles, annotations, names and hover text", () => {
  const out = localizeFigure(traces, layout, { decimal: ",", thousands: "mark" });
  const l = out.layout as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  assert.equal(l.separators, ",.");
  assert.deepEqual(l.xaxis.ticktext, ["0,5", "1"]);
  assert.deepEqual(l.xaxis.tickvals, [0.5, 1], "positions are numbers and stay");
  assert.equal(l.xaxis.title.text, "Dose (mg/kg)");
  assert.equal(l.yaxis2.title, "Response 0,5");
  assert.equal(l.annotations[0].text, "P = 0,0321");
  assert.deepEqual(l.annotations[1], { x: 0 });
  assert.equal(out.traces[0].name, "IC50 = 1,23 µM");
  assert.deepEqual(out.traces[0].x, [0.5, 1.5], "data stay numbers");
  assert.deepEqual(out.traces[0].text, ["0,5", 7]);
  assert.equal((out.traces[1] as { hovertext: string }).hovertext, "Mean 12.345,5");
  // the inputs are not mutated
  assert.equal(layout.annotations[0].text, "P = 0.0321");
  assert.equal(traces[0].name, "IC50 = 1.23 µM");
});

test("reporting preferences keep decimal and thousands only when chosen", () => {
  assert.deepEqual(sanitizeReport({}), DEFAULT_REPORT);
  assert.equal("decimal" in sanitizeReport({ decimal: "." }), false);
  assert.deepEqual(sanitizeReport({ decimal: ",", thousands: "space" }),
    { ...DEFAULT_REPORT, decimal: ",", thousands: "space" });
  assert.deepEqual(sanitizeReport({ decimal: "x", thousands: "dots" }), DEFAULT_REPORT);
  // the whole preferences round trip through storage
  const p = sanitizePrefs(JSON.parse(JSON.stringify({ ...DEFAULT_PREFS,
    report: { ...DEFAULT_REPORT, decimal: ",", thousands: "mark" } })));
  assert.equal(p.report?.decimal, ",");
  assert.equal(p.report?.thousands, "mark");
});
