// Treatment (+/−) table under the X axis (apply.ts drawTreatments).
// Run: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyFormat, tagTrace, type Trace } from "../apply.ts";
import { normalizeFormat } from "../format.ts";

const ctx = { dark: false, scheme: "default" as const, datasets: ["A", "B", "C"], categorical: true };
const bars = (): Trace[] => [0, 1, 2].map((ds) => tagTrace({ type: "bar", x: [ds], y: [ds + 1] }, { ds, role: "bar" }));

test("one row of marks per treatment, under the groups in order", () => {
  const f = normalizeFormat({ treatments: [{ label: "Drug A", marks: "+ - +" }, { label: "Drug B", marks: "- + +" }] });
  const { layout: l } = applyFormat(bars(), { xaxis: { title: { text: "" } } }, f, ctx);
  const ann = l.annotations as { text: string; x: number; xref: string; yshift: number }[];
  const row1 = ann.filter((a) => a.xref === "x" && a.yshift === -34).map((a) => [a.x, a.text]);
  assert.deepEqual(row1, [[0, "+"], [1, "−"], [2, "+"]]);
  assert.ok(ann.some((a) => a.text === "Drug B" && a.yshift === -52));
  assert.ok(l.margin.b >= 34 + 2 * 18);
});
