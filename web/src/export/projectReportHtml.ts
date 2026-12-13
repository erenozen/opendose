// The project report (projectReport.ts) as one self-contained HTML file:
// inline style sheet, figures as PNG data URIs, no script and nothing
// fetched, so it opens in any browser, offline, years from now. Its own
// print rules make the browser's "Save as PDF" the PDF route. The report
// is a document, not the app: ink on white, no app tokens (ruling 10).
import { base64Of } from "../share/prismBatch.ts";
import {
  countsPhrase, hasInfo, madeAt, reportCounts, stop, TONE_WORD, type ReportAnalysis, type ReportDoc,
  type ReportExclusions, type ReportFamily, type ReportGraph, type ReportInfo,
} from "./projectReport.ts";
import { htmlEscape, isNumericCell, type WordSection } from "./wordTable.ts";

const esc = (s: string) => htmlEscape(s).replace(/'/g, "&#39;");

const STYLE = `
:root { color-scheme: light dark; --ink: #111; --muted: #444; --rule: #111; --soft: #ddd; --paper: #fff;
  --well: #eee; }
@media screen and (prefers-color-scheme: dark) {
  :root { --ink: #eee; --muted: #aaa; --rule: #ccc; --soft: #555; --paper: #111; --well: #222; }
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--paper); color: var(--ink); font: 15px/1.55 system-ui, -apple-system, "Segoe UI",
  Roboto, "Helvetica Neue", Arial, sans-serif; }
main { max-width: 860px; margin: 0 auto; padding: 40px 24px 64px; }
h1 { font-size: 28px; line-height: 1.2; margin: 0 0 4px; }
h2 { font-size: 22px; line-height: 1.25; margin: 48px 0 4px; padding-top: 16px; border-top: 2px solid var(--rule); }
h3 { font-size: 18px; line-height: 1.3; margin: 32px 0 4px; }
h4 { font-size: 14px; margin: 20px 0 4px; color: var(--muted); }
p { margin: 0 0 8px; }
.sub, .what, .note { color: var(--muted); }
.what { margin-bottom: 12px; }
nav ol { padding-left: 20px; margin: 8px 0 0; }
a { color: inherit; }
dl { display: grid; grid-template-columns: minmax(160px, max-content) 1fr; gap: 4px 16px; margin: 8px 0; }
dt { color: var(--muted); } dd { margin: 0; }
.notes { white-space: pre-wrap; }
figure { margin: 24px 0; break-inside: avoid; }
figure img { display: block; max-width: 100%; height: auto; border: 1px solid var(--soft); }
figcaption { margin-top: 8px; }
.table-heading { font-weight: 600; margin: 16px 0 4px; }
.table-wrap { overflow-x: auto; margin: 0 0 12px; }
.table-wrap:focus-visible { outline: 2px solid var(--ink); outline-offset: 2px; }
table { border-collapse: collapse; font-size: 13px; font-variant-numeric: tabular-nums;
  border-top: 1.5px solid var(--rule); border-bottom: 1.5px solid var(--rule); }
th, td { padding: 3px 10px 3px 0; text-align: left; vertical-align: top; }
thead th { border-bottom: 1px solid var(--rule); font-weight: 600; }
td.num { text-align: right; white-space: nowrap; }
.checks { list-style: none; padding: 0; margin: 4px 0 8px; }
.checks li { padding: 4px 0 4px 12px; border-left: 3px solid var(--soft); margin-bottom: 4px; }
.checks li[data-tone="warn"] { border-left-color: var(--rule); }
.checks .tone { font-weight: 600; }
.empty { font-style: italic; color: var(--muted); }
pre { font-size: 12px; white-space: pre-wrap; background: var(--well); padding: 12px; }
footer { margin-top: 48px; padding-top: 12px; border-top: 1px solid var(--rule); color: var(--muted); font-size: 13px; }
@page { margin: 18mm 16mm; }
@media print {
  :root { --ink: #000; --muted: #333; --rule: #000; --soft: #ccc; --paper: #fff; --well: #eee; }
  body { font-size: 10.5pt; }
  main { max-width: none; padding: 0; }
  nav { display: none; }
  h2 { margin-top: 24px; }
  .family > h2 { break-before: page; margin-top: 0; }
  h2, h3, h4, .table-heading { break-after: avoid; }
  .table-wrap { overflow: visible; }
  table, .checks li { break-inside: avoid; }
  figure img { border: none; }
}
`;

function para(text: string, cls: string): string {
  return text ? `<p class="${cls}">${esc(text)}</p>` : "";
}

function infoHtml(i: ReportInfo, level: 3): string {
  const dl = (fields: { label: string; value: string }[]) => `<dl>${fields
    .map((f) => `<dt>${esc(f.label)}</dt><dd>${esc(f.value)}</dd>`).join("")}</dl>`;
  return [
    `<h${level}>${esc(i.name)}</h${level}>`,
    i.notes ? `<p class="notes">${esc(i.notes)}</p>` : "",
    i.constants.length ? `<p class="table-heading">Constants</p>${dl(i.constants)}` : "",
    i.design.length ? `<p class="table-heading">Study design</p>${dl(i.design)}` : "",
    i.designSentence ? `<p class="report-design">${esc(i.designSentence)}</p>` : "",
  ].join("\n");
}

/** One results table (or the heading line above one), cells as shown.
 *  `label` names the table's scrolling region (a wide table scrolls
 *  sideways on a phone, so the region takes keyboard focus). */
export function sectionHtml(s: WordSection, label = "Results table"): string {
  if (!s.rows.length) return s.heading ? `<p class="table-heading">${esc(s.heading)}</p>` : "";
  const cell = (c: WordSection["rows"][number][number], head: boolean) => {
    const tag = c.header || head ? "th" : "td";
    const cls = tag === "td" && isNumericCell(c.text) ? ' class="num"' : "";
    const span = c.colSpan > 1 ? ` colspan="${c.colSpan}"` : "";
    const scope = tag === "th" ? (head ? ' scope="col"' : ' scope="row"') : "";
    return `<${tag}${scope}${span}${cls}>${esc(c.text)}</${tag}>`;
  };
  const head = s.rows.slice(0, s.headRows).map((r) => `<tr>${r.map((c) => cell(c, true)).join("")}</tr>`);
  const body = s.rows.slice(s.headRows).map((r) => `<tr>${r.map((c) => cell(c, false)).join("")}</tr>`);
  return `<div class="table-wrap" tabindex="0" role="region" aria-label="${esc(label)}"><table class="report-table">${head.length ? `<thead>${head.join("")}</thead>` : ""}`
    + `<tbody>${body.join("")}</tbody></table></div>`;
}

function exclusionsHtml(e: ReportExclusions): string {
  const list = (xs: { where: string; value: string; reason: string; note?: string }[]) =>
    `<ul>${xs.map((v) => `<li>${esc(v.where)}: <strong>${esc(v.value)}</strong>, ${esc(v.reason)}`
      + `${v.note ? ` (${esc(v.note)})` : ""}</li>`).join("")}</ul>`;
  const groups = e.groups ? sectionHtml({ rows: e.groups.map((r, i) => r.map((text, j) =>
    ({ text, header: i === 0 || j === 0, colSpan: 1 }))), headRows: 1 }, "Exclusions by group") : "";
  return [
    "<h4>Exclusions</h4>",
    ...e.lead.map((l) => para(l, "exc-lead")),
    groups,
    e.values.length ? `<p class="table-heading">Excluded values</p>${list(e.values)}` : "",
    e.leftOut.length ? `<p class="table-heading">Left out of this analysis only</p>${list(e.leftOut)}` : "",
    e.sentence ? `<p class="table-heading">In the methods and the legend</p>${para(e.sentence, "report-exclusion-sentence")}` : "",
  ].join("\n");
}

function analysisHtml(a: ReportAnalysis, data: string): string {
  const out = [
    `<section class="analysis" data-sheet="${esc(a.name)}" id="${esc(a.id)}">`,
    `<h3>${esc(a.name)}</h3>`,
    `<p class="what">${esc(a.analysis)} of “${esc(data)}”.${a.frozen
      ? " Frozen: reported from the results stored when the sheet was frozen." : ""}</p>`,
  ];
  if (a.error) {
    out.push(para(`No results: ${a.error}`, "report-error"), "</section>");
    return out.join("\n");
  }
  if (a.sentence) out.push("<h4>Results sentence</h4>", para(a.sentence, "report-sentence"));
  if (a.sections.length) {
    let heading = "";
    const tables = a.sections.map((sec) => {
      if (!sec.rows.length) heading = sec.heading ?? heading;
      return sectionHtml(sec, heading || a.name);
    });
    out.push("<h4>Results</h4>", `<div class="report-results">${tables.join("\n")}</div>`);
  }
  if (a.checks.length) {
    out.push("<h4>Checks</h4>", `<ul class="checks report-checks">${a.checks.map((c) =>
      `<li data-tone="${c.tone}"><span class="tone">${TONE_WORD[c.tone]}: ${esc(stop(c.title))}</span> `
        + `${esc(c.detail)}</li>`).join("")}</ul>`);
  }
  if (a.exclusions) out.push(exclusionsHtml(a.exclusions));
  if (a.methods || a.statistics) {
    out.push("<h4>Methods</h4>", para(a.methods, "report-methods"),
      a.statistics !== a.methods ? para(a.statistics, "report-statistics") : "");
  }
  out.push("</section>");
  return out.join("\n");
}

function graphHtml(g: ReportGraph): string {
  const drawn = g.others.filter((o) => o.reason === null);
  const notDrawn = g.others.filter((o) => o.reason !== null);
  return [
    `<figure class="graph" data-sheet="${esc(g.name)}" id="${esc(g.id)}">`,
    g.png
      ? `<img src="data:image/png;base64,${base64Of(g.png)}" width="${Math.round(g.width)}" `
        // the caption under it carries the legend
        + `height="${Math.round(g.height)}" alt="${esc(g.name)}">`
      : para("The graph could not be drawn in time: export it from its graph sheet.", "report-error"),
    `<figcaption><strong>${esc(g.name)}.</strong> <span class="report-legend">${esc(g.legend)}</span></figcaption>`,
    drawn.length ? para(`Data from other tables on this graph: ${drawn.map((o) =>
      `“${o.table}” (“${o.results}”)`).join(", ")}.`, "note report-others") : "",
    notDrawn.length ? para(`Chosen but not drawn: ${notDrawn.map((o) =>
      `“${o.table || "a missing table"}”${o.reason ? ` (${o.reason.replace(/\.$/, "")})` : " (still computing)"}`)
      .join(", ")}.`, "note") : "",
    g.frozen ? para("Frozen: drawn from the data stored when the graph was frozen.", "note") : "",
    "</figure>",
  ].join("\n");
}

function familyHtml(f: ReportFamily, n: number): string {
  const analysed = f.items.some((i) => i.kind === "analysis");
  return [
    `<section class="family" data-family="${esc(f.name)}" id="family-${n}">`,
    `<h2>${esc(f.name)}</h2>`,
    `<p class="sub">${esc(f.kind)}</p>`,
    ...f.info.filter(hasInfo).map((i) => infoHtml(i, 3)),
    analysed ? "" : '<p class="empty">No analysis yet.</p>',
    ...f.items.map((it) => (it.kind === "graph" ? graphHtml(it) : analysisHtml(it, f.name))),
    "</section>",
  ].join("\n");
}

export function reportHtml(doc: ReportDoc): string {
  const title = doc.title.trim() || "OpenDose project";
  const info = doc.info.filter(hasInfo);
  const counts = reportCounts(doc);
  return [
    "<!DOCTYPE html>",
    '<html lang="en">',
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<meta name="generator" content="${esc(doc.app)}">`,
    `<title>${esc(title)}: project report</title>`,
    `<style>${STYLE}</style>`,
    "</head>",
    "<body>",
    "<main>",
    "<header>",
    `<h1>${esc(title)}</h1>`,
    `<p class="sub">Project report: ${esc(countsPhrase(counts))}.</p>`,
    "</header>",
    doc.families.length > 1 ? `<nav aria-label="Contents"><ol>${doc.families.map((f, i) =>
      `<li><a href="#family-${i + 1}">${esc(f.name)}</a></li>`).join("")}</ol></nav>` : "",
    info.length ? `<section class="info"><h2>Project information</h2>\n${info.map((i) => infoHtml(i, 3)).join("\n")}</section>` : "",
    ...doc.families.map((f, i) => familyHtml(f, i + 1)),
    doc.families.length ? "" : '<p class="empty">This project has no data tables yet.</p>',
    '<section class="citation">',
    "<h2>How to cite OpenDose</h2>",
    para(doc.software, "report-software"),
    para(doc.citation.plain, "report-citation"),
    `<pre>${esc(doc.citation.bibtex)}</pre>`,
    "</section>",
    `<footer><p class="report-made">Made ${esc(madeAt(doc.date))} with ${esc(doc.app)}. Results tables, `
      + "sentences and legends are as each sheet shows them, at the project's display precision.</p></footer>",
    "</main>",
    "</body>",
    "</html>",
    "",
  ].join("\n");
}
