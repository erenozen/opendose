// The project report (projectReport.ts) as a Word document (.docx),
// written by hand as minimal WordprocessingML and zipped with fflate, as
// export/pptx.ts writes PowerPoint: one document part, a style sheet with
// the built-in Title, Heading 1 to 3 and Caption styles (so Word's
// navigation pane and table of contents find every family), the figures
// as PNG parts drawn inline, and each results table as a Word table.
// Opens in Word, LibreOffice and Google Docs; scripts/docx-readback.py
// reads it back with python-docx. Reference: ECMA-376 Part 1
// (WordprocessingML, DrawingML pictures).
import { zipSync, strToU8 } from "fflate";
import {
  countsPhrase, hasInfo, madeAt, reportCounts, stop, TONE_WORD, type ReportAnalysis, type ReportDoc,
  type ReportExclusions, type ReportFamily, type ReportField, type ReportGraph, type ReportInfo,
} from "./projectReport.ts";
import { pxToEmu, xmlEscape } from "./pptx.ts";
import { isNumericCell, type WordSection } from "./wordTable.ts";

export const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS_W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const NS_R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const NS_WP = "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing";
const NS_A = "http://schemas.openxmlformats.org/drawingml/2006/main";
const NS_PIC = "http://schemas.openxmlformats.org/drawingml/2006/picture";
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const CT = "application/vnd.openxmlformats-officedocument";

/** A4 with 2 cm margins, in twentieths of a point. */
const PAGE = { w: 11906, h: 16838, margin: 1134 };
/** The text column, in EMU (1 twip = 635 EMU). */
const COLUMN_EMU = (PAGE.w - 2 * PAGE.margin) * 635;

// ------------------------------------------------------------ runs and paragraphs

interface Run { text: string; bold?: boolean; italic?: boolean; mono?: boolean }

function runXml(r: Run): string {
  // CT_RPr order: rFonts, b, i, ..., sz
  const props = [r.mono ? '<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New" w:cs="Courier New"/>' : "",
    r.bold ? "<w:b/>" : "", r.italic ? "<w:i/>" : "", r.mono ? '<w:sz w:val="18"/>' : ""].join("");
  const lines = r.text.split("\n");
  const body = lines.map((l, i) => `${i ? "<w:br/>" : ""}<w:t xml:space="preserve">${xmlEscape(l)}</w:t>`).join("");
  return `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ""}${body}</w:r>`;
}

function p(runs: Run[] | string,
  o: { style?: string; align?: "right"; keepNext?: boolean; samePage?: boolean } = {}): string {
  const list = typeof runs === "string" ? [{ text: runs }] : runs;
  // CT_PPr order: pStyle, keepNext, pageBreakBefore, ..., jc
  const props = [o.style ? `<w:pStyle w:val="${o.style}"/>` : "", o.keepNext ? "<w:keepNext/>" : "",
    o.samePage ? '<w:pageBreakBefore w:val="0"/>' : "", o.align ? `<w:jc w:val="${o.align}"/>` : ""].join("");
  return `<w:p>${props ? `<w:pPr>${props}</w:pPr>` : ""}${list.filter((r) => r.text).map(runXml).join("")}</w:p>`;
}

/** Heading 1 starts a page (a family a page), except the first. */
const heading = (text: string, level: 1 | 2 | 3, samePage = false) =>
  p(text, { style: `Heading${level}`, keepNext: true, samePage });

// ------------------------------------------------------------ tables

const BORDER = (side: string, sz: number) => `<w:${side} w:val="single" w:sz="${sz}" w:space="0" w:color="000000"/>`;

/** A results table: booktabs rules (a heavier rule above and below, a
 *  light one under the header), numbers aligned right, header rows
 *  repeated on a new page. Rows are padded to the widest row. */
/** Column widths in twips, from the longest text of each column (cells
 *  spanning one column), shrunk to the text column when the table is
 *  wider: Word and LibreOffice lay the table out from these. */
export function columnWidths(rows: { text: string; colSpan: number }[][], n: number): number[] {
  const chars = Array.from({ length: n }, () => 3);
  for (const r of rows) {
    let col = 0;
    for (const c of r) {
      if (c.colSpan <= 1 && col < n) chars[col] = Math.max(chars[col], Math.min(48, c.text.length));
      col += Math.max(1, c.colSpan);
    }
  }
  // about 95 twips a character at 9 pt, plus the cell's right margin
  const want = chars.map((k) => k * 95 + 200);
  const total = want.reduce((a, b) => a + b, 0);
  const room = PAGE.w - 2 * PAGE.margin;
  return total <= room ? want : want.map((w) => Math.floor(w * room / total));
}

/** A results table: booktabs rules (a heavier rule above and below, a
 *  light one under the header), numbers aligned right and kept on one
 *  line, header rows repeated on a new page. Rows are padded to the
 *  widest row. */
export function tableXml(rows: { text: string; header: boolean; colSpan: number }[][], headRows: number): string {
  const width = Math.max(1, ...rows.map((r) => r.reduce((n, c) => n + Math.max(1, c.colSpan), 0)));
  const widths = columnWidths(rows, width);
  const tr = (r: typeof rows[number], i: number) => {
    const head = i < headRows;
    const used = r.reduce((n, c) => n + Math.max(1, c.colSpan), 0);
    const cells = [...r, ...(used < width ? [{ text: "", header: false, colSpan: width - used }] : [])];
    let col = 0;
    const tcs = cells.map((c) => {
      const span = Math.max(1, c.colSpan);
      const w = widths.slice(col, col + span).reduce((a, b) => a + b, 0);
      col += span;
      const right = !c.header && !head && isNumericCell(c.text);
      // CT_TcPr order: tcW, gridSpan, tcBorders, noWrap
      const tcPr = `<w:tcW w:w="${w}" w:type="dxa"/>` + (span > 1 ? `<w:gridSpan w:val="${span}"/>` : "")
        + (head && i === headRows - 1 ? `<w:tcBorders>${BORDER("bottom", 6)}</w:tcBorders>` : "")
        + (right ? "<w:noWrap/>" : "");
      return `<w:tc><w:tcPr>${tcPr}</w:tcPr>`
        + `${p([{ text: c.text, bold: head || c.header }], { style: "TableText", align: right ? "right" : undefined })}</w:tc>`;
    }).join("");
    return `<w:tr>${head ? "<w:trPr><w:tblHeader/></w:trPr>" : ""}${tcs}</w:tr>`;
  };
  return "<w:tbl><w:tblPr><w:tblStyle w:val=\"ReportTable\"/>"
    + `<w:tblW w:w="${widths.reduce((a, b) => a + b, 0)}" w:type="dxa"/>`
    + `<w:tblBorders>${BORDER("top", 12)}${BORDER("bottom", 12)}</w:tblBorders>`
    + '<w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="0" w:type="dxa"/><w:right w:w="170" w:type="dxa"/></w:tblCellMar>'
    + "<w:tblLook w:val=\"04A0\" w:firstRow=\"1\" w:lastRow=\"0\" w:firstColumn=\"1\" w:lastColumn=\"0\" w:noHBand=\"1\" w:noVBand=\"1\"/></w:tblPr>"
    + `<w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join("")}</w:tblGrid>`
    + rows.map(tr).join("") + "</w:tbl>"
    // Word needs a paragraph between two tables, and one after the last
    + p("", { style: "Spacer" });
}

function sectionXml(s: WordSection): string {
  if (!s.rows.length) return s.heading ? p([{ text: s.heading, bold: true }], { keepNext: true }) : "";
  return tableXml(s.rows, s.headRows);
}

// ------------------------------------------------------------ pictures

interface Media { name: string; rel: string; png: Uint8Array }

function pictureXml(m: Media, id: number, w: number, h: number, alt: string): string {
  // at its export size, shrunk to the text column when wider
  let cx = pxToEmu(w);
  let cy = pxToEmu(h);
  if (cx > COLUMN_EMU) { cy = Math.round(cy * COLUMN_EMU / cx); cx = COLUMN_EMU; }
  return `<w:p><w:pPr><w:keepNext/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">`
    + `<wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${id}" name="Figure ${id}" descr="${xmlEscape(alt)}"/>`
    + `<wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>`
    + `<a:graphic><a:graphicData uri="${NS_PIC}"><pic:pic>`
    + `<pic:nvPicPr><pic:cNvPr id="${id}" name="${m.name}"/><pic:cNvPicPr/></pic:nvPicPr>`
    + `<pic:blipFill><a:blip r:embed="${m.rel}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>`
    + `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>`
    + `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>`
    + `</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
}

// ------------------------------------------------------------ the body

function fieldsXml(fields: ReportField[]): string {
  return fields.map((f) => p([{ text: `${f.label}: `, bold: true }, { text: f.value }])).join("");
}

function infoXml(i: ReportInfo, level: 2): string {
  return [
    heading(i.name, level),
    i.notes ? p(i.notes) : "",
    i.constants.length ? p([{ text: "Constants", bold: true }], { keepNext: true }) + fieldsXml(i.constants) : "",
    i.design.length ? p([{ text: "Study design", bold: true }], { keepNext: true }) + fieldsXml(i.design) : "",
    i.designSentence ? p(i.designSentence) : "",
  ].join("");
}

function exclusionsXml(e: ReportExclusions): string {
  const item = (v: { where: string; value: string; reason: string; note?: string }) =>
    p([{ text: `${v.where}: ` }, { text: v.value, bold: true },
      { text: `, ${v.reason}${v.note ? ` (${v.note})` : ""}` }], { style: "ListParagraph" });
  return [
    p([{ text: "Exclusions", bold: true }], { style: "Subhead" }),
    ...e.lead.map((l) => p(l)),
    e.groups ? tableXml(e.groups.map((r, i) => r.map((text, j) => ({ text, header: i === 0 || j === 0, colSpan: 1 }))), 1) : "",
    e.values.length ? p([{ text: "Excluded values", bold: true }], { keepNext: true }) + e.values.map(item).join("") : "",
    e.leftOut.length ? p([{ text: "Left out of this analysis only", bold: true }], { keepNext: true })
      + e.leftOut.map(item).join("") : "",
    e.sentence ? p([{ text: "In the methods and the legend: ", bold: true }, { text: e.sentence }]) : "",
  ].join("");
}

function analysisXml(a: ReportAnalysis, data: string): string {
  const out = [
    heading(a.name, 2),
    p([{ text: `${a.analysis} of “${data}”.${a.frozen
      ? " Frozen: reported from the results stored when the sheet was frozen." : ""}`, italic: true }]),
  ];
  if (a.error) return out.join("") + p(`No results: ${a.error}`);
  if (a.sentence) out.push(p([{ text: "Results sentence", bold: true }], { style: "Subhead" }), p(a.sentence));
  if (a.sections.length) {
    out.push(p([{ text: "Results", bold: true }], { style: "Subhead" }), ...a.sections.map(sectionXml));
  }
  if (a.checks.length) {
    out.push(p([{ text: "Checks", bold: true }], { style: "Subhead" }),
      ...a.checks.map((c) => p([{ text: `${TONE_WORD[c.tone]}: ${stop(c.title)} `, bold: true }, { text: c.detail }],
        { style: "ListParagraph" })));
  }
  if (a.exclusions) out.push(exclusionsXml(a.exclusions));
  if (a.methods || a.statistics) {
    out.push(p([{ text: "Methods", bold: true }], { style: "Subhead" }), a.methods ? p(a.methods) : "",
      a.statistics && a.statistics !== a.methods ? p(a.statistics) : "");
  }
  return out.join("");
}

function graphXml(g: ReportGraph, media: Media | null, id: number): string {
  const drawn = g.others.filter((o) => o.reason === null);
  const notDrawn = g.others.filter((o) => o.reason !== null);
  return [
    heading(g.name, 2),
    media ? pictureXml(media, id, g.width, g.height, g.legend ? `${g.name}. ${g.legend}` : g.name)
      : p("The graph could not be drawn in time: export it from its graph sheet."),
    p([{ text: `${g.name}. `, bold: true }, { text: g.legend }], { style: "Caption" }),
    drawn.length ? p(`Data from other tables on this graph: ${drawn.map((o) => `“${o.table}” (“${o.results}”)`).join(", ")}.`) : "",
    notDrawn.length ? p(`Chosen but not drawn: ${notDrawn.map((o) => `“${o.table || "a missing table"}”`
      + `${o.reason ? ` (${o.reason.replace(/\.$/, "")})` : " (still computing)"}`).join(", ")}.`) : "",
    g.frozen ? p("Frozen: drawn from the data stored when the graph was frozen.") : "",
  ].join("");
}

function familyXml(f: ReportFamily, media: Map<string, Media>, next: () => number, samePage: boolean): string {
  const analysed = f.items.some((i) => i.kind === "analysis");
  return [
    heading(f.name, 1, samePage),
    p([{ text: f.kind, italic: true }]),
    ...f.info.filter(hasInfo).map((i) => infoXml(i, 2)),
    analysed ? "" : p([{ text: "No analysis yet.", italic: true }]),
    ...f.items.map((it) => (it.kind === "graph" ? graphXml(it, media.get(it.id) ?? null, next())
      : analysisXml(it, f.name))),
  ].join("");
}

export function documentXml(doc: ReportDoc, media: Map<string, Media>): string {
  let pic = 0;
  const next = () => ++pic;
  const title = doc.title.trim() || "OpenDose project";
  const info = doc.info.filter(hasInfo);
  const body = [
    p(title, { style: "Title" }),
    p(`Project report: ${countsPhrase(reportCounts(doc))}.`, { style: "Subtitle" }),
    info.length ? heading("Project information", 1, true) + info.map((i) => infoXml(i, 2)).join("") : "",
    ...doc.families.map((f, i) => familyXml(f, media, next, !info.length && i === 0)),
    doc.families.length ? "" : p([{ text: "This project has no data tables yet.", italic: true }]),
    heading("How to cite OpenDose", 1),
    p(doc.software),
    p(doc.citation.plain),
    p([{ text: doc.citation.bibtex, mono: true }]),
    p([{ text: `Made ${madeAt(doc.date)} with ${doc.app}. Results tables, sentences and legends are as each `
      + "sheet shows them, at the project's display precision.", italic: true }]),
  ].join("");
  return `${XML_HEAD}<w:document xmlns:w="${NS_W}" xmlns:r="${NS_R}" xmlns:wp="${NS_WP}" xmlns:a="${NS_A}" `
    + `xmlns:pic="${NS_PIC}"><w:body>${body}`
    + `<w:sectPr><w:pgSz w:w="${PAGE.w}" w:h="${PAGE.h}"/><w:pgMar w:top="${PAGE.margin}" w:right="${PAGE.margin}" `
    + `w:bottom="${PAGE.margin}" w:left="${PAGE.margin}" w:header="709" w:footer="709" w:gutter="0"/></w:sectPr>`
    + "</w:body></w:document>";
}

// ------------------------------------------------------------ the other parts

function style(id: string, name: string, o: { type?: string; based?: string; ppr?: string; rpr?: string;
  next?: string; outline?: number } = {}): string {
  return `<w:style w:type="${o.type ?? "paragraph"}" w:styleId="${id}"><w:name w:val="${name}"/>`
    + (o.based ? `<w:basedOn w:val="${o.based}"/>` : "") + (o.next ? `<w:next w:val="${o.next}"/>` : "")
    + '<w:qFormat/>'
    + (o.ppr || o.outline !== undefined ? `<w:pPr>${o.ppr ?? ""}${o.outline !== undefined ? `<w:outlineLvl w:val="${o.outline}"/>` : ""}</w:pPr>` : "")
    + (o.rpr ? `<w:rPr>${o.rpr}</w:rPr>` : "") + "</w:style>";
}

export function stylesXml(): string {
  const font = '<w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/>';
  return `${XML_HEAD}<w:styles xmlns:w="${NS_W}">`
    + `<w:docDefaults><w:rPrDefault><w:rPr>${font}<w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="en-GB"/></w:rPr></w:rPrDefault>`
    + '<w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>'
    + '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>'
    + style("Title", "Title", { based: "Normal", next: "Normal", rpr: '<w:b/><w:sz w:val="48"/>', ppr: '<w:spacing w:after="60"/>' })
    + style("Subtitle", "Subtitle", { based: "Normal", next: "Normal", rpr: '<w:color w:val="404040"/>' })
    + style("Heading1", "heading 1", { based: "Normal", next: "Normal", outline: 0,
      ppr: '<w:keepNext/><w:pageBreakBefore/>'
        + `<w:pBdr>${BORDER("top", 12).replace("w:space=\"0\"", "w:space=\"6\"")}</w:pBdr>`
        + '<w:spacing w:before="0" w:after="120"/>',
      rpr: '<w:b/><w:sz w:val="36"/>' })
    + style("Heading2", "heading 2", { based: "Normal", next: "Normal", outline: 1,
      ppr: '<w:keepNext/><w:spacing w:before="360" w:after="80"/>', rpr: '<w:b/><w:sz w:val="28"/>' })
    + style("Heading3", "heading 3", { based: "Normal", next: "Normal", outline: 2,
      ppr: '<w:keepNext/><w:spacing w:before="240" w:after="60"/>', rpr: '<w:b/><w:sz w:val="24"/>' })
    + style("Subhead", "Report subhead", { based: "Normal", next: "Normal",
      ppr: '<w:keepNext/><w:spacing w:before="200" w:after="60"/>', rpr: '<w:color w:val="404040"/>' })
    + style("Caption", "caption", { based: "Normal", next: "Normal", ppr: '<w:spacing w:before="80" w:after="200"/>' })
    + style("ListParagraph", "List Paragraph", { based: "Normal", ppr: '<w:spacing w:after="60"/><w:ind w:left="284"/>' })
    + style("TableText", "Report table text", { based: "Normal", ppr: '<w:spacing w:before="20" w:after="20" w:line="240" w:lineRule="auto"/>',
      rpr: '<w:sz w:val="18"/>' })
    + style("Spacer", "Report spacer", { based: "Normal", ppr: '<w:spacing w:after="0" w:line="120" w:lineRule="exact"/>' })
    + '<w:style w:type="table" w:styleId="ReportTable"><w:name w:val="Report table"/><w:tblPr>'
    + '<w:tblCellMar><w:top w:w="20" w:type="dxa"/><w:bottom w:w="20" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>'
    + "</w:styles>";
}

const W3C = (iso: string) => `${iso.slice(0, 19)}Z`;

function contentTypesXml(): string {
  return `${XML_HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">`
    + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
    + '<Default Extension="xml" ContentType="application/xml"/>'
    + '<Default Extension="png" ContentType="image/png"/>'
    + `<Override PartName="/word/document.xml" ContentType="${CT}.wordprocessingml.document.main+xml"/>`
    + `<Override PartName="/word/styles.xml" ContentType="${CT}.wordprocessingml.styles+xml"/>`
    + `<Override PartName="/word/settings.xml" ContentType="${CT}.wordprocessingml.settings+xml"/>`
    + '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>'
    + `<Override PartName="/docProps/app.xml" ContentType="${CT}.extended-properties+xml"/>`
    + "</Types>";
}

function rels(list: { id: string; type: string; target: string }[]): string {
  return `${XML_HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
    + list.map((r) => `<Relationship Id="${r.id}" Type="${r.type}" Target="${r.target}"/>`).join("")
    + "</Relationships>";
}

function coreXml(title: string, date: string, app: string): string {
  return `${XML_HEAD}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" `
    + 'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" '
    + 'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">'
    + `<dc:title>${xmlEscape(title)}</dc:title><dc:creator>${xmlEscape(app)}</dc:creator>`
    + `<dcterms:created xsi:type="dcterms:W3CDTF">${W3C(date)}</dcterms:created>`
    + `<dcterms:modified xsi:type="dcterms:W3CDTF">${W3C(date)}</dcterms:modified>`
    + "</cp:coreProperties>";
}

/** Every part of the .docx, by path. */
export function docxParts(doc: ReportDoc): Record<string, Uint8Array> {
  const media = new Map<string, Media>();
  let n = 0;
  for (const f of doc.families) {
    for (const it of f.items) {
      if (it.kind === "graph" && it.png) {
        n++;
        media.set(it.id, { name: `figure${n}.png`, rel: `rIdImg${n}`, png: it.png });
      }
    }
  }
  const title = `${doc.title.trim() || "OpenDose project"}: project report`;
  const parts: Record<string, Uint8Array> = {
    "[Content_Types].xml": strToU8(contentTypesXml()),
    "_rels/.rels": strToU8(rels([
      { id: "rId1", type: `${REL}/officeDocument`, target: "word/document.xml" },
      { id: "rId2", type: "http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties",
        target: "docProps/core.xml" },
      { id: "rId3", type: `${REL}/extended-properties`, target: "docProps/app.xml" },
    ])),
    "word/document.xml": strToU8(documentXml(doc, media)),
    "word/styles.xml": strToU8(stylesXml()),
    "word/settings.xml": strToU8(`${XML_HEAD}<w:settings xmlns:w="${NS_W}"><w:defaultTabStop w:val="709"/>`
      + '<w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>'),
    "word/_rels/document.xml.rels": strToU8(rels([
      { id: "rId1", type: `${REL}/styles`, target: "styles.xml" },
      { id: "rId2", type: `${REL}/settings`, target: "settings.xml" },
      ...[...media.values()].map((m) => ({ id: m.rel, type: `${REL}/image`, target: `media/${m.name}` })),
    ])),
    "docProps/core.xml": strToU8(coreXml(title, doc.date, doc.app)),
    "docProps/app.xml": strToU8(`${XML_HEAD}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">`
      + `<Application>${xmlEscape(doc.app)}</Application></Properties>`),
  };
  for (const m of media.values()) parts[`word/media/${m.name}`] = m.png;
  return parts;
}

/** The report as .docx bytes: XML deflated, PNG stored. */
export function reportDocx(doc: ReportDoc): Uint8Array {
  const parts = docxParts(doc);
  const entries: Record<string, [Uint8Array, { level: 0 | 6 }]> = {};
  for (const [k, v] of Object.entries(parts)) entries[k] = [v, { level: k.endsWith(".png") ? 0 : 6 }];
  return zipSync(entries);
}
