// A lab house style (P-109): saved from one graph, applied to graphs of
// other kinds, it sets the same fonts and widths everywhere, keeps what
// it does not cover, and clears what it leaves automatic. Run:
// npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyStyle, describeStyle, normalizeStyle, styleFromGraph } from "../figureStyle.ts";
import { applyFormat } from "../apply.ts";
import { normalizeFormat, type GraphFormat } from "../format.ts";

const PT = 96 / 72;
const source: GraphFormat = normalizeFormat({
  theme: "classic", frame: "box",
  font: { family: "arial", size: 7 * PT, tickSize: 6 * PT },
  x: { lineWidth: PT, ticks: "in" }, y: { lineWidth: PT, ticks: "in", tickLen: 4 },
  datasets: { 0: { lineWidth: 1.5 * PT, errorWidth: PT, color: "#d55e00" }, 1: { lineWidth: 1.5 * PT } },
  title: "Mine",
});

test("a style saved from a graph holds its fonts, widths, frame and palette, not its colours or titles", () => {
  const s = styleFromGraph("Lab style", source, "colorblind", 2, 1790000000000);
  assert.deepEqual(s, {
    id: "style-" + (1790000000000).toString(36), name: "Lab style", savedAt: 1790000000000,
    theme: "classic", font: { family: "arial", size: 7 * PT, tickSize: 6 * PT }, frame: "box",
    axisLineWidth: PT, ticks: "in", tickLen: 4, lineWidth: 1.5 * PT, errorWidth: PT, scheme: "colorblind",
  });
  assert.equal(describeStyle(s),
    "classic theme, Arial 7 pt, axis lines 1 pt, data lines 1.5 pt, error bars 1 pt, box frame, colorblind colours");
  // stored and read back unchanged; junk is refused
  assert.deepEqual(normalizeStyle(JSON.parse(JSON.stringify(s))), s);
  assert.equal(normalizeStyle({ name: "  " }), null);
  assert.equal(normalizeStyle([1]), null);
  // out-of-range sizes are clamped as Format graph clamps them; an unknown scheme is dropped
  assert.deepEqual(normalizeStyle({ name: "X", font: { size: 999 }, lineWidth: -1, scheme: "neon" }),
    { id: "style-X", name: "X", savedAt: 0, font: { size: 72 }, lineWidth: 0 });
});

test("applied to a column, an XY and a grouped graph: the same fonts and widths on each", () => {
  const style = styleFromGraph("Lab style", source, "colorblind", 2, 1);
  const targets: [string, GraphFormat, number][] = [
    ["column", normalizeFormat({ datasets: { 2: { color: "#000000", size: 9 } }, title: "Col" }), 3],
    ["xy", normalizeFormat({ font: { family: "serif", legendSize: 20 }, y: { min: 0, max: 100 } }), 2],
    ["grouped", normalizeFormat({ x: { ticks: "out", lineWidth: 3 }, theme: "classic" }), 4],
  ];
  for (const [kind, f, n] of targets) {
    const { format: out, scheme } = applyStyle(f, "default", style, n);
    assert.equal(scheme, "colorblind", kind);
    assert.equal(out.theme, "classic", kind);
    assert.equal(out.frame, "box", kind);
    assert.deepEqual(out.font, style.font, kind);
    for (const ax of ["x", "y"] as const) {
      assert.equal(out[ax]?.lineWidth, PT, `${kind} ${ax}`);
      assert.equal(out[ax]?.ticks, "in", `${kind} ${ax}`);
    }
    for (let i = 0; i < n; i++) {
      assert.equal(out.datasets?.[String(i)]?.lineWidth, 1.5 * PT, `${kind} ds ${i}`);
      assert.equal(out.datasets?.[String(i)]?.errorWidth, PT, `${kind} ds ${i}`);
    }
    // applying twice changes nothing more
    assert.deepEqual(applyStyle(out, scheme, style, n).format, out, kind);
  }
  // what the style does not cover stays: colours, titles, ranges
  const col = applyStyle(targets[0][1], "default", style, 3).format;
  assert.equal(col.title, "Col");
  assert.equal(col.datasets?.["2"]?.color, "#000000");
  const xy = applyStyle(targets[1][1], "default", style, 2).format;
  assert.deepEqual([xy.y?.min, xy.y?.max], [0, 100]);
});

test("what a style leaves automatic is cleared, so the look is the style's alone", () => {
  const bare = normalizeStyle({ name: "Plain" })!;
  const { format, scheme } = applyStyle(source, "mono", bare, 2);
  assert.equal(scheme, "mono");
  assert.deepEqual(format, normalizeFormat({ x: {}, y: {}, title: "Mine",
    datasets: { 0: { color: "#d55e00" } } }));
});

test("the classic theme stays an explicit choice: a new graph is drawn as before", () => {
  const layout = { xaxis: { title: { text: "X" } } };
  const out = applyFormat([], layout, {}, { dark: false, scheme: "default", datasets: [] });
  assert.equal(out.layout, layout);
});
