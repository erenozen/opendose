// Rich text in labels (P-107): the markup, old labels kept as they were,
// the figure walk and the editor's wrap. Run: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  GREEK, insertText, markupToPlain, markupToPlotly, richLabels, wrapSelection,
} from "../richText.ts";
import { applyFormat } from "../apply.ts";

test("the acceptance title: italic gene name and a superscript", () => {
  assert.equal(markupToPlotly("*Gapdh* mRNA (10^-6^ M)"),
    "<i>Gapdh</i> mRNA (10<sup>-6</sup> M)");
  assert.equal(markupToPlain("*Gapdh* mRNA (10^-6^ M)"), "Gapdh mRNA (10-6 M)");
});

test("subscripts, Greek by name, nesting and escapes", () => {
  assert.equal(markupToPlotly("IC~50~ (\\muM)"), "IC<sub>50</sub> (μM)");
  assert.equal(markupToPlotly("Ca^2+^"), "Ca<sup>2+</sup>");
  assert.equal(markupToPlotly("*k*~cat~"), "<i>k</i><sub>cat</sub>");
  assert.equal(markupToPlotly("*TNF-\\alpha* KO"), "<i>TNF-α</i> KO");
  assert.equal(markupToPlotly("\\Delta\\Delta Ct"), "ΔΔ Ct");
  assert.equal(markupToPlotly("*E. coli ^lac^*"), "<i>E. coli <sup>lac</sup></i>");
  assert.equal(markupToPlotly("a \\* b \\^ c \\~ d \\\\"), "a * b ^ c ~ d \\");
  assert.equal(GREEK.mu, "\u03bc");
  assert.equal(Object.keys(GREEK).length, 35);
});

test("labels saved before the markup existed keep their meaning", () => {
  const old = [
    "Response (%)", "log[Agonist], M", "P < 0.05", "<i>Gapdh</i> mRNA", "a<sup>2</sup>",
    "Dose (µM)", "x < 3 & y > 2", "Ratio", "", "Time (h)",
    // unpaired or loose markers stay literal
    "P < 0.05 *", "* vs **", "***", "~5 µM", "~ 5 µM ~", "10^6 cells", "a^2 + b^2",
    "Response * dose * time", "C:\\data\\run", "100% ^",
  ];
  for (const s of old) assert.equal(markupToPlotly(s), s, s);
  // a backslash before a Greek name is the one new reading
  assert.equal(markupToPlotly("\\beta2 adrenergic"), "β2 adrenergic");
});

test("richLabels returns the same objects when nothing is marked", () => {
  const traces = [{ name: "Control", y: [1] }, { name: "Drug < 1", y: [2] }];
  const layout = { xaxis: { title: { text: "Dose" } }, yaxis: { title: "Y" },
    annotations: [{ name: "bracket-label", text: "**" }] };
  const out = richLabels(traces, layout);
  assert.equal(out.traces, traces);
  assert.equal(out.layout, layout);
});

test("richLabels compiles titles, tick labels, legend entries and user annotations only", () => {
  const traces = [{ name: "*Gapdh* KO", y: [1] }, { name: "WT", y: [2] }];
  const layout = {
    title: { text: "IC~50~" },
    xaxis: { title: { text: "Dose" }, ticktext: ["*Actb*", "WT"] },
    yaxis: { title: { text: "*Gapdh* mRNA (10^-6^ M)", font: { size: 13 } } },
    annotations: [{ name: "user:a1", text: "\\alpha = 0.05" },
      { name: "bracket-label", text: "*x*" }],
  };
  const out = richLabels(traces, layout);
  assert.equal(out.layout.title.text, "IC<sub>50</sub>");
  assert.equal(out.layout.yaxis.title.text, "<i>Gapdh</i> mRNA (10<sup>-6</sup> M)");
  assert.deepEqual(out.layout.yaxis.title.font, { size: 13 });
  assert.deepEqual(out.layout.xaxis.ticktext, ["<i>Actb</i>", "WT"]);
  assert.equal(out.layout.xaxis.title, layout.xaxis.title);
  assert.equal(out.layout.annotations[0].text, "α = 0.05");
  assert.equal(out.layout.annotations[1].text, "*x*");
  assert.equal(out.traces[0].name, "<i>Gapdh</i> KO");
  assert.equal(out.traces[1], traces[1]);
  // inputs untouched
  assert.equal(layout.yaxis.title.text, "*Gapdh* mRNA (10^-6^ M)");
  assert.equal(traces[0].name, "*Gapdh* KO");
});

test("applyFormat compiles markup with and without a format", () => {
  const layout = { yaxis: { title: { text: "*Gapdh*" } } };
  const plain = applyFormat([], layout, {}, { dark: false, scheme: "default", datasets: [] });
  assert.equal(plain.layout.yaxis.title.text, "<i>Gapdh</i>");
  const fmt = applyFormat([], layout, { title: "Ca^2+^ flux",
    annotations: [{ id: "a1", kind: "text", ref: "paper", x: 0.5, y: 0.5, text: "*n* = 6" }] },
  { dark: false, scheme: "default", datasets: [] });
  assert.equal(fmt.layout.title.text, "Ca<sup>2+</sup> flux");
  const ann = fmt.layout.annotations.find((a: { name: string }) => a.name === "user:a1");
  assert.equal(ann.text, "<i>n</i> = 6");
  // a discontinuous Y axis moves the title into one annotation; it is compiled too
  const gap = applyFormat([{ type: "scatter", x: [1, 2], y: [1, 100],
    meta: { odTag: { ds: 0, role: "points" } } }],
  { yaxis: { title: { text: "*Gapdh*" } } }, { y: { gap: { from: 10, to: 90 } } },
  { dark: false, scheme: "default", datasets: ["A"] });
  const t = gap.layout.annotations.find((a: { name: string }) => a.name === "gap-title");
  assert.equal(t.text, "<i>Gapdh</i>");
});

test("wrapSelection wraps the selection, keeps edge spaces out and places the caret", () => {
  assert.deepEqual(wrapSelection("Gapdh mRNA", 0, 5, "italic"),
    { value: "*Gapdh* mRNA", start: 1, end: 6 });
  assert.deepEqual(wrapSelection("10-6 M", 2, 4, "sup"), { value: "10^-6^ M", start: 3, end: 5 });
  assert.deepEqual(wrapSelection("a b ", 1, 4, "sub"), { value: "a ~b~ ", start: 3, end: 4 });
  // no selection: an empty pair with the caret inside
  assert.deepEqual(wrapSelection("IC", 2, 2, "sub"), { value: "IC~~", start: 3, end: 3 });
  assert.deepEqual(insertText("x  y", 1, 3, "α"), { value: "xαy", start: 2, end: 2 });
  assert.equal(markupToPlotly(wrapSelection("Gapdh mRNA", 0, 5, "italic").value),
    "<i>Gapdh</i> mRNA");
});
