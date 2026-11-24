// Journal figure presets (P-108): every number in journals.json carries
// the guideline page it was read from and the guideline's words; the
// numbers themselves; what a preset does to the export settings and to
// the exported figure's text. Run: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applyTextRule, findJournal, fitSize, JOURNALS, JOURNALS_FETCHED, journalLetters, journalPrefs,
  journalSummary, textRule,
} from "../journals.ts";
import { DEFAULT_EXPORT, mmToPx, rasterSize } from "../settings.ts";

const get = (id: string, col: string) => findJournal({ journal: id, column: col })!;

test("every stated number names its guideline page and quotes it; the rest say why not", () => {
  assert.match(JOURNALS_FETCHED, /^\d{4}-\d{2}-\d{2}$/);
  assert.deepEqual(JOURNALS.map((j) => j.id), ["nature", "plos", "elife"]);
  for (const j of JOURNALS) {
    for (const c of j.columns) {
      assert.match(c.source, /^https:\/\//, `${j.id} ${c.id}`);
      assert.ok(c.quote.length > 5);
    }
    for (const k of ["maxHeightMm", "font", "minPt", "maxPt", "lineWeightPt", "panelLetters", "format",
      "dpi", "tiffCompression"] as const) {
      const f = j[k];
      if (f.value === null) assert.ok(f.note && f.note.length > 3, `${j.id}.${k} needs a note`);
      else {
        assert.match(f.source ?? "", /^https:\/\//, `${j.id}.${k}`);
        assert.ok((f.quote ?? "").length > 5, `${j.id}.${k}`);
      }
    }
  }
});

test("the numbers as the guidelines state them", () => {
  const n = get("nature", "single").journal;
  assert.deepEqual(n.columns.map((c) => c.widthMm), [89, 183]);
  assert.equal(n.maxHeightMm.value, 170);
  assert.equal(n.font.value, "arial");
  assert.deepEqual([n.minPt.value, n.maxPt.value], [5, 7]);
  assert.deepEqual(n.panelLetters.value, { case: "lower", bold: true, sizePt: 8 });
  assert.equal(n.format.value, "pdf");
  assert.equal(n.dpi.value, 450);
  assert.equal(n.lineWeightPt.value, null);
  const p = get("plos", "full").journal;
  assert.deepEqual([p.minPt.value, p.maxPt.value, p.dpi.value], [8, 12, 300]);
  assert.equal(p.tiffCompression.value, "lzw");
  assert.equal(p.format.value, "tiff");
  // PLOS states pixels at 300 dpi: 789 to 2250 wide, at most 2625 high
  for (const [col, px] of [["smallest", 789], ["full", 2250]] as const) {
    const c = get("plos", col).column;
    assert.equal(rasterSize(mmToPx(c.widthMm), 100, 300).w, px, col);
  }
  assert.equal(rasterSize(100, mmToPx(p.maxHeightMm.value!), 300).h, 2625);
  const e = get("elife", "single").journal;
  assert.deepEqual(e.columns.map((c) => c.widthMm), [100, 200]);
  assert.deepEqual([e.dpi.value, e.format.value, e.minPt.value, e.font.value], [300, "tiff", null, null]);
});

test("a preset sets the width, keeps the aspect under the maximum height, the format and DPI", () => {
  const { journal, column } = get("nature", "single");
  const s = journalPrefs({ ...DEFAULT_EXPORT, width: 800, height: 600, scaleText: true }, journal, column);
  assert.equal(s.width, 89 / 25.4 * 96);
  assert.equal(s.height, s.width * 0.75);
  assert.deepEqual([s.format, s.dpi, s.unit, s.scaleText], ["pdf", 450, "mm", false]);
  // a tall graph is cut to 170 mm
  const tall = journalPrefs({ ...DEFAULT_EXPORT, width: 300, height: 900 }, journal, column);
  assert.equal(tall.height, 170 / 25.4 * 96);
  // eLife states no height: the aspect is kept
  const el = get("elife", "page");
  const t2 = journalPrefs({ ...DEFAULT_EXPORT, width: 300, height: 900 }, el.journal, el.column);
  assert.equal(t2.height, t2.width * 3);
  assert.equal(journalSummary(journal, column),
    "89 mm wide, at most 170 mm high, text 5 to 7 pt in Arial or Helvetica, PDF, 450 dpi");
  const pl = get("plos", "full");
  assert.equal(journalSummary(pl.journal, pl.column),
    "190.5 mm wide, at most 222.25 mm high, text 8 to 12 pt in Arial (or Times, Symbol), TIFF, 300 dpi, TIFF with LZW");
});

test("text rule: 5 to 7 pt is 20/3 to 28/3 px; sizes are held inside it", () => {
  const r = textRule(get("nature", "single").journal);
  assert.equal(r.family, "arial");
  assert.equal(r.minPx, 5 * 96 / 72);
  assert.equal(r.maxPx, 7 * 96 / 72);
  assert.equal(fitSize(16, r), 28 / 3);
  assert.equal(fitSize(4, r), 20 / 3);
  assert.equal(fitSize(8, r), 8);
  assert.deepEqual(textRule(get("elife", "single").journal), { family: undefined, minPx: undefined, maxPx: undefined });
});

test("applyTextRule sets every text of the figure from its drawn sizes", () => {
  const r = textRule(get("nature", "single").journal);
  const layout = { xaxis: { title: { text: "Dose" } }, yaxis: { title: "Response", tickfont: { size: 4 } },
    annotations: [{ text: "*", font: { size: 14 } }, { text: "n = 6" }], legend: {} };
  const full = { font: { size: 13 }, xaxis: { tickfont: { size: 13 }, title: { text: "Dose", font: { size: 16 } } },
    yaxis: { tickfont: { size: 4 }, title: { text: "Response", font: { size: 16 } } },
    legend: { font: { size: 12 } }, annotations: [{ _index: 0, font: { size: 14 } }, { _index: 1, font: { size: 6 } }] };
  const data = [{ type: "scatter", text: ["a"], mode: "markers+text" }, { type: "scatter" }];
  const out = applyTextRule(data, layout, full, [{ index: 0, textfont: { size: 10 } }, { index: 1 }], r);
  const max = 28 / 3, min = 20 / 3;
  assert.equal(out.layout.font.size, max);
  assert.match(out.layout.font.family, /^Arial/);
  assert.equal(out.layout.xaxis.tickfont.size, max);
  assert.equal(out.layout.xaxis.title.font.size, max);
  assert.equal(out.layout.yaxis.tickfont.size, min);
  assert.deepEqual(out.layout.yaxis.title, { text: "Response", font: { family: out.layout.font.family, size: max } });
  assert.equal(out.layout.legend.font.size, max);
  assert.deepEqual(out.layout.annotations.map((a: { font: { size: number } }) => a.font.size), [max, min]);
  assert.equal(out.data[0].textfont.size, max);
  assert.equal(out.data[1], data[1]);
  // the inputs are untouched
  assert.equal(layout.yaxis.tickfont.size, 4);
});

test("panel letters where the journal states them, and nothing where it does not", () => {
  const cur = { show: false, style: "upper", format: "paren", fontSize: 12, bold: false, font: "serif",
    position: "outside" } as const;
  assert.deepEqual(journalLetters(get("nature", "double").journal, cur),
    { show: true, style: "lower", format: "plain", fontSize: 8, bold: true, font: "sans", position: "outside" });
  assert.equal(journalLetters(get("plos", "full").journal, cur), null);
  assert.equal(findJournal({ journal: "science", column: "single" }), null);
});
