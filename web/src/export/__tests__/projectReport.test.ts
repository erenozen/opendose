// The whole-project report (P-134): navigator order, info sheets, the
// exclusions and checks it carries, and the two writers. The report's
// tables, sentences and legends are the strings the sheets produce, so
// each writer is checked to hand them on unchanged: every cell of a
// results table read back from the HTML and from the .docx equals the
// cell Copy for Word reads off the sheet. Run: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { strFromU8, unzipSync } from "fflate";
import { exclusionSentence, setReasons } from "../../project/exclusions.ts";
import { analysisTable, leftOutClause } from "../../project/leftOut.ts";
import { makeDataSheet, makeGraphSheet, makeInfoSheet, makeProject, makeResultsSheet } from "../../project/ops.ts";
import { DEFAULT_PREFS, projectPrefs } from "../../project/prefs.ts";
import { emptyDesign } from "../../project/studyDesign.ts";
import { normalizeTable, toggleExcluded, type CellRef } from "../../project/table.ts";
import type { DataTableModel, GraphSheet, Project, ResultsSheet } from "../../project/types.ts";
import { localizeText } from "../../lib/numberStyle.ts";
import {
  checksOf, designFields, exclusionsOf, familyPlans, infoOf, mapText, probed, projectInfoSheets, reportCounts,
  type ReportDoc,
} from "../projectReport.ts";
import { reportHtml, sectionHtml } from "../projectReportHtml.ts";
import { columnWidths, docxParts, reportDocx, tableXml } from "../projectReportDocx.ts";
import type { WordSection } from "../wordTable.ts";

const prefs = projectPrefs(DEFAULT_PREFS);

function twoGroups(): DataTableModel {
  return normalizeTable({
    type: "column",
    datasets: [
      { name: "Control", rows: [["23.1"], ["25.4"], ["21.8"], ["24.9"]] },
      { name: "Treated", rows: [["28.4"], ["30.2"], ["27.1"], ["31.5"]] },
    ],
  });
}

test("families in the navigator's order: its groups first, then the tables in no group", () => {
  const p: Project = {
    ...makeProject(prefs, [
      makeDataSheet("a", "A", twoGroups()),
      makeResultsSheet("ra", "a", "column", {}, "A t test"),
      makeDataSheet("b", "B", twoGroups()),
      makeGraphSheet("gb", "b", null, "column-scatter", { scheme: "default", titles: { x: "", y: "" } } as GraphSheet["settings"], "B graph"),
      makeResultsSheet("rb", "b", "column", {}, "B t test"),
      makeDataSheet("c", "C", twoGroups()),
      { ...makeInfoSheet("i1", "Project info"), notes: "Pilot" },
      { ...makeInfoSheet("i2", "About C"), parentId: "c" },
    ], "P"),
    groups: [{ id: "g1", section: "data", name: "Group" }],
  };
  p.sheets = p.sheets.map((s) => (s.id === "c" ? { ...s, groupId: "g1" } : s));
  const plans = familyPlans(p);
  assert.deepEqual(plans.map((f) => f.data.id), ["c", "a", "b"]);
  // children in project order, as the navigator lists them
  assert.deepEqual(plans[2].children.map((s) => s.id), ["gb", "rb"]);
  assert.deepEqual(plans[0].info.map((s) => s.id), ["i2"]);
  assert.deepEqual(projectInfoSheets(p).map((s) => s.id), ["i1"]);
});

test("the study design record: only what was recorded, in the form's words", () => {
  assert.deepEqual(designFields(undefined), []);
  assert.deepEqual(designFields(emptyDesign()), []);
  const d = { ...emptyDesign(), randomised: "yes" as const, randomisationMethod: "computer list", seed: "42",
    blinding: { outcome: "blinded" as const }, sex: "both" as const, strain: "C57BL/6J mice" };
  assert.deepEqual(designFields(d), [
    { label: "How units were allocated to groups", value: "Randomised" },
    { label: "Randomisation method", value: "computer list" },
    { label: "Seed", value: "42" },
    { label: "Blinding: outcome assessment", value: "Blinded" },
    { label: "Sex", value: "Female and male" },
    { label: "Species and strain", value: "C57BL/6J mice" },
  ]);
  const info = infoOf({ ...makeInfoSheet("i", "Info"), notes: "  n = 6 mice  ", design: d,
    constants: [{ name: "Dose", value: "10" }, { name: " ", value: "x" }, { name: "Date", value: " " }] });
  assert.equal(info.notes, "n = 6 mice");
  assert.deepEqual(info.constants, [{ label: "Dose", value: "10" }]);
  assert.match(info.designSentence ?? "", /at random \(computer list; seed 42\)/);
});

test("exclusions: the Exclusions block's lists and its methods sentence, from the same functions", () => {
  const ref: CellRef = { kind: "y", dataset: 0, row: 2, sub: 0 };
  const t = setReasons(toggleExcluded(twoGroups(), ref), [ref], "pipetting error");
  const sheet = makeResultsSheet("r", "d", "column", {}, "t test") as ResultsSheet;
  assert.equal(exclusionsOf(sheet, twoGroups(), "Data"), null);
  const e = exclusionsOf(sheet, t, "Data")!;
  assert.deepEqual(e.lead, ["1 value is excluded in “Data”: kept in the table (struck through) and left out "
    + "of these results and the graphs."]);
  assert.deepEqual(e.values, [{ where: "Control, row 3", value: "21.8", reason: "pipetting error" }]);
  assert.deepEqual(e.groups?.[0], ["Group", "Entered", "Excluded", "Analysed", "Reasons"]);
  assert.deepEqual(e.groups?.[1].slice(0, 4), ["Control", "4", "1", "3"]);
  assert.equal(e.sentence, `${exclusionSentence(t)}.`);
  // a merge has no Exclusions block on its sheet, so none in the report
  assert.equal(exclusionsOf({ ...sheet, analysis: "mv_merge" }, t, "Data"), null);
  // a value left out of this analysis only: listed, and the clause joins the sentence
  const left = { ...sheet, leftOut: [{ dataset: 1, row: 0, sub: 0, value: "28.4", reason: "outlier check" }] };
  const e2 = exclusionsOf(left, t, "Data")!;
  assert.equal(e2.leftOut.length, 1);
  assert.equal(e2.leftOut[0].where, "Treated, row 1");
  assert.equal(e2.sentence, `${[exclusionSentence(analysisTable(t, left.leftOut)),
    leftOutClause(t, left.leftOut)].join("; ")}.`);
});

test("checks: warnings first, every note with its fixes, deviations from the plan, passed chips last", () => {
  const out = checksOf({
    banners: [{ tone: "info", title: "Small n", body: "Only 3 per group.", fixes: ["Add replicates"] }],
    chips: [{ state: "ok", label: "Normality", detail: "Passed." },
      { state: "bad", label: "Equal variances", detail: "SDs differ 4-fold." }],
    question: true,
  }, [{ text: "one-tailed instead of two-tailed" }]);
  assert.deepEqual(out.map((c) => [c.tone, c.title]), [
    ["warn", "Departs from the analysis plan"], ["warn", "Equal variances"], ["info", "Small n"],
    ["info", "Open question: what does each value represent?"], ["ok", "Normality"],
  ]);
  assert.equal(out[0].detail, "One-tailed instead of two-tailed. No reason recorded.");
  assert.equal(out[2].detail, "Only 3 per group. What to try: Add replicates.");
});

// ------------------------------------------------------------ writers

const SECTIONS: WordSection[] = [
  { heading: "Unpaired t test", rows: [], headRows: 0 },
  { rows: [
    [{ text: "", header: true, colSpan: 1 }, { text: "Value", header: true, colSpan: 1 }],
    [{ text: "P value", header: true, colSpan: 1 }, { text: "< 0.0001", header: false, colSpan: 1 }],
    [{ text: "Mean diff. (95% CI)", header: true, colSpan: 1 }, { text: "5.45 [3.1, 7.8]", header: false, colSpan: 1 }],
    [{ text: "Note <a & b>", header: false, colSpan: 2 }],
  ], headRows: 1 },
];

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

function doc(): ReportDoc {
  return {
    title: "Assay & <3>", date: "2026-12-13T10:20:30.000Z", app: "OpenDose 1.0.0 (build abc)",
    software: "Analyses were performed in OpenDose version 1.0.0.",
    info: [{ name: "Project info", notes: "Pilot study", constants: [], design: [], designSentence: null }],
    families: [
      { id: "d1", name: "Two groups", kind: "Column table", info: [], items: [
        { kind: "analysis", id: "r1", name: "t test", analysis: "t test", frozen: true, error: null,
          sentence: "Treated exceeded control (P < 0.0001).", sections: SECTIONS,
          checks: [{ tone: "warn", title: "Equal variances", detail: "SDs differ." }],
          exclusions: null, methods: "Data were analysed by an unpaired t test.", statistics: "P < 0.05 was significant." },
        { kind: "graph", id: "g1", name: "Graph of two groups", frozen: false, png: PNG, width: 800, height: 600,
          legend: "Mean and SD, n = 4.", others: [{ table: "Other", results: "Fit 2", reason: null }] },
      ] },
      { id: "d2", name: "Empty table", kind: "XY table", info: [], items: [] },
    ],
    citation: { plain: "Ozen E. OpenDose.", bibtex: "@software{opendose,\n}" },
  };
}

/** The cells of every <table> in an HTML string, unescaped. */
function htmlCells(html: string): string[][][] {
  const un = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"")
    .replace(/&#39;/g, "'").replace(/&amp;/g, "&");
  return [...html.matchAll(/<table[^>]*>([\s\S]*?)<\/table>/g)].map((t) =>
    [...t[1].matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map((r) =>
      [...r[1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/g)].map((c) => un(c[1]))));
}

/** The cells of every w:tbl in document.xml (merged cells once). */
function docxCells(xml: string): string[][][] {
  const un = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"")
    .replace(/&apos;/g, "'").replace(/&amp;/g, "&");
  return [...xml.matchAll(/<w:tbl>([\s\S]*?)<\/w:tbl>/g)].map((t) =>
    [...t[1].matchAll(/<w:tr>([\s\S]*?)<\/w:tr>/g)].map((r) =>
      [...r[1].matchAll(/<w:tc>([\s\S]*?)<\/w:tc>/g)].map((c) =>
        un([...c[1].matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((x) => x[1]).join("")))));
}

const sheetCells = SECTIONS.filter((s) => s.rows.length).map((s) => s.rows.map((r) => r.map((c) => c.text)));

test("HTML: self-contained (no script, no fetch), the tables cell for cell as the sheet's Copy for Word", () => {
  const html = reportHtml(doc());
  assert.ok(html.startsWith("<!DOCTYPE html>"));
  assert.doesNotMatch(html, /<script|<link|src="http|url\(/i);
  assert.match(html, /<img src="data:image\/png;base64,iVBORw0KGgoBAgM=" width="800" height="600"/);
  assert.deepEqual(htmlCells(html), sheetCells);
  // escaped, never raw markup
  assert.match(html, /<title>Assay &amp; &lt;3&gt;: project report<\/title>/);
  assert.match(html, /Note &lt;a &amp; b&gt;/);
  // numbers align right, labels do not
  assert.match(sectionHtml(SECTIONS[1]), /<td class="num">&lt; 0.0001<\/td>/);
  assert.match(sectionHtml(SECTIONS[1]), /<th scope="row">P value<\/th>/);
  // every family, the empty one said so; frozen said so; the other tables named
  assert.match(html, /<h2>Two groups<\/h2>[\s\S]*<h2>Empty table<\/h2>\s*<p class="sub">XY table<\/p>\s*<p class="empty">No analysis yet\.<\/p>/);
  assert.match(html, /Frozen: reported from the results stored when the sheet was frozen\./);
  assert.match(html, /Data from other tables on this graph: “Other” \(“Fit 2”\)\./);
  assert.match(html, /<span class="tone">To check: Equal variances\.<\/span> SDs differ\./);
  assert.match(html, /<p class="report-made">Made 2026-12-13 10:20 UTC with OpenDose 1\.0\.0 \(build abc\)\./);
  assert.match(html, /Project report: 2 data tables, 1 analysis and 1 graph\./);
});

test(".docx: the parts Word needs, every family a Heading 1, the tables cell for cell, the figure inline", () => {
  const parts = unzipSync(reportDocx(doc()));
  for (const name of ["[Content_Types].xml", "_rels/.rels", "word/document.xml", "word/styles.xml",
    "word/settings.xml", "word/_rels/document.xml.rels", "docProps/core.xml", "docProps/app.xml",
    "word/media/figure1.png"]) assert.ok(parts[name], name);
  assert.deepEqual(parts["word/media/figure1.png"], PNG);
  const xml = strFromU8(parts["word/document.xml"]);
  const h1 = [...xml.matchAll(/<w:pStyle w:val="Heading1"\/>.*?<w:t xml:space="preserve">([^<]*)<\/w:t>/g)]
    .map((m) => m[1]);
  assert.deepEqual(h1, ["Project information", "Two groups", "Empty table", "How to cite OpenDose"]);
  assert.deepEqual(docxCells(xml), sheetCells);
  assert.match(xml, /<a:blip r:embed="rIdImg1"\/>/);
  assert.match(strFromU8(parts["word/_rels/document.xml.rels"]), /Id="rIdImg1" Type="[^"]+\/image" Target="media\/figure1.png"/);
  assert.match(strFromU8(parts["[Content_Types].xml"]), /Extension="png" ContentType="image\/png"/);
  assert.match(xml, /No analysis yet\./);
  assert.match(xml, /Note &lt;a &amp; b&gt;/);
  // 800 px at 96 per inch is 7620000 EMU: wider than the A4 text column, so shrunk to it, aspect kept
  const ext = /<wp:extent cx="(\d+)" cy="(\d+)"\/>/.exec(xml)!;
  assert.equal(Number(ext[1]), (11906 - 2 * 1134) * 635);
  assert.ok(Math.abs(Number(ext[2]) / Number(ext[1]) - 0.75) < 1e-6);
  assert.match(strFromU8(parts["docProps/core.xml"]), /<dc:title>Assay &amp; &lt;3&gt;: project report<\/dc:title>/);
});

test(".docx tables: rows padded to the widest, merged cells spanned, header rows repeated", () => {
  const xml = tableXml([[{ text: "A", header: true, colSpan: 1 }, { text: "B", header: true, colSpan: 1 }],
    [{ text: "wide", header: false, colSpan: 2 }], [{ text: "short", header: false, colSpan: 1 }]], 1);
  assert.equal((xml.match(/<w:gridCol /g) ?? []).length, 2);
  assert.match(xml, /<w:tr><w:trPr><w:tblHeader\/><\/w:trPr>/);
  assert.match(xml, /<w:gridSpan w:val="2"\/>/);
  // columns sized to their text, shrunk to the A4 text column when wider
  assert.deepEqual(columnWidths([[{ text: "ab", colSpan: 1 }, { text: "abcdef", colSpan: 1 }]], 2), [485, 770]);
  const wide = columnWidths([Array.from({ length: 6 }, () => ({ text: "x".repeat(48), colSpan: 1 }))], 6);
  assert.ok(wide.reduce((a, b) => a + b, 0) <= 11906 - 2 * 1134);
  assert.match(xml, /<w:gridCol w:w="\d+"\/>/);
  // the short row gets an empty cell to fill the grid
  const rows = [...xml.matchAll(/<w:tr>([\s\S]*?)<\/w:tr>/g)];
  assert.equal((rows[2][1].match(/<w:tc>/g) ?? []).length, 2);
});

test("a project with no data tables still makes a report that says so", () => {
  const empty = { ...doc(), info: [], families: [] };
  assert.match(reportHtml(empty), /This project has no data tables yet\./);
  assert.match(strFromU8(docxParts(empty)["word/document.xml"]), /This project has no data tables yet\./);
  assert.deepEqual(reportCounts(empty), { families: 0, analyses: 0, graphs: 0, undrawn: [] });
});

test("decimal comma: every number of the report as the sheets show it, names and code untouched", () => {
  const style = { decimal: ",", thousands: "none" } as const;
  const d = mapText(doc(), (s) => localizeText(s, style));
  const a = d.families[0].items[0];
  assert.ok(a.kind === "analysis");
  assert.equal(a.sections[1].rows[2][1].text, localizeText("5.45 [3.1, 7.8]", style));
  assert.equal(a.sentence, localizeText("Treated exceeded control (P < 0.0001).", style));
  assert.equal(a.methods, "Data were analysed by an unpaired t test.");
  assert.equal(d.title, doc().title);
  assert.equal(d.citation.plain, doc().citation.plain);
});

test("a probe's value is read for its own sheet only, whenever it was left", () => {
  assert.equal(probed({ value: null, changed: 0 }, "a"), null);
  // left before the report's own effect ran: still there for its sheet
  assert.equal(probed({ value: "legend of a", changed: 1, sheetId: "a" }, "a"), "legend of a");
  // the previous sheet's value is never taken for the next one's
  assert.equal(probed({ value: "legend of a", changed: 1, sheetId: "a" }, "b"), null);
});
