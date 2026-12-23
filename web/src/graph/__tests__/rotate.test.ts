// Horizontal orientation: the finished figure rotated (apply.ts rotate).
// Run: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyFormat, tagTrace, type Trace } from "../apply.ts";
import { normalizeFormat } from "../format.ts";

const ctx = { dark: false, scheme: "default" as const, datasets: ["A", "B"], categorical: true };

test("bars, error bars, axes, lines and labels swap X and Y", () => {
  const traces: Trace[] = [tagTrace({ type: "bar", x: [0], y: [5], error_y: { type: "data", array: [1] },
    hovertemplate: "%{x}: %{y:.3g}" }, { ds: 0, role: "bar" }),
  tagTrace({ type: "bar", x: [1], y: [8] }, { ds: 1, role: "bar" })];
  const layout = {
    xaxis: { type: "category", title: { text: "Group" } }, yaxis: { title: { text: "Weight (g)" }, range: [0, 10] },
    shapes: [{ type: "line", xref: "x", yref: "y", x0: 0, x1: 1, y0: 9, y1: 9 },
      { type: "line", xref: "paper", yref: "y", x0: 0, x1: 1, y0: 6, y1: 6 }],
    annotations: [{ x: 0.5, y: 9, xref: "x", yref: "y", text: "**", yanchor: "bottom", xanchor: "center", yshift: 2 }],
  };
  const f = normalizeFormat({ orientation: "horizontal" });
  const { traces: t, layout: l } = applyFormat(traces, layout, f, ctx);
  assert.equal(t[0].orientation, "h");
  assert.deepEqual([t[0].x, t[0].y], [[5], [0]]);
  assert.deepEqual(t[0].error_x.array, [1]);
  assert.equal(t[0].hovertemplate, "%{y}: %{x:.3g}");
  assert.equal(l.xaxis.title.text, "Weight (g)");
  assert.deepEqual(l.xaxis.range, [0, 10]);
  assert.equal(l.yaxis.type, "category");
  assert.equal(l.yaxis.autorange, "reversed");
  assert.equal(l.yaxis.automargin, true);   // long group names are not cut off
  const [b, c] = l.shapes;
  assert.deepEqual([b.xref, b.yref, b.x0, b.y0, b.y1], ["x", "y", 9, 0, 1]);
  assert.deepEqual([c.xref, c.yref, c.x0, c.y0], ["x", "paper", 6, 0]);
  const a = l.annotations[0];
  assert.deepEqual([a.x, a.y, a.xanchor, a.yanchor, a.xshift], [9, 0.5, "left", "middle", 2]);
});
