// More than one legend per graph (apply.ts legend / legendAt).
// Run: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyFormat, tagTrace, type Trace } from "../apply.ts";
import { normalizeFormat } from "../format.ts";

const ctx = { dark: false, scheme: "default" as const, datasets: ["WT", "KO", "Vehicle", "Drug"] };
const traces = (): Trace[] => ctx.datasets.map((n, ds) => tagTrace({ x: [1], y: [ds], name: n, mode: "markers" },
  { ds, role: "points", rows: [0] }));

test("data sets moved to legend 2 get their own box, with titles", () => {
  const f = normalizeFormat({ datasets: { 2: { legendBox: 2 }, 3: { legendBox: 2 } },
    legend: { title: "Genotype", extra: [{ title: "Treatment", position: "bottom-right" }] } });
  const { traces: t, layout: l } = applyFormat(traces(), {}, f, ctx);
  assert.deepEqual(t.map((x) => x.legend), [undefined, undefined, "legend2", "legend2"]);
  assert.equal(l.legend.title.text, "Genotype");
  assert.equal(l.legend2.title.text, "Treatment");
  assert.deepEqual([l.legend2.x, l.legend2.y, l.legend2.xanchor], [0.99, 0.01, "right"]);
  assert.equal(l.legend3, undefined);
});

test("legend 2 without a position sits outside right, below legend 1", () => {
  const f = normalizeFormat({ datasets: { 1: { legendBox: 2 } } });
  const { layout: l } = applyFormat(traces(), {}, f, ctx);
  assert.deepEqual([l.legend.x, l.legend.y, l.legend2.x, l.legend2.y], [1.02, 1, 1.02, 0.55]);
  assert.ok(l.margin.r >= 140);
});
