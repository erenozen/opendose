// Import recipes: presets that recognise common instrument and analysis
// software exports and stage them as typed long-format records, with a
// first guess at roles, a name pattern, the aggregation steps and the
// table type. Every guess can be changed in the recipe dialog.
import { findCqHeader, isUndeterminedCq } from "../../sheets/assays/qpcr/headers.ts";
import { guessDelimiter, guessParts, type NamePattern } from "./pattern.ts";
import { findPlateGrid, plateNumber, ROW_LABELS } from "./plate.ts";
import { parseText } from "./source.ts";
import { incucyteRecipe, wellId } from "./incucyte.ts";
import { findWellList, wellListFormat, wellOfRow, type WellList } from "./wellList.ts";
import { labchartRecipe } from "./labchart.ts";
import { multiReadRecipe, type PlateMapUse } from "./multiRead.ts";
import { kineticTableRecipe } from "./kineticTable.ts";
import { imagesRecipe } from "./multiFile.ts";
import {
  makeStaging, type AggFn, type OutputType, type Role, type Staging,
} from "./staging.ts";

export type RecipeId = "flowjo" | "cellprofiler" | "qupath" | "plate" | "qpcr" | "tidy"
  | "incucyte" | "labchart" | "multiread" | "images" | "kinetic";

/** A setting a recipe reads before staging (LabChart's time unit and
 *  down-sampling, how the reads of a plate run are laid out). Values are
 *  kept as text. */
export interface RecipeParam {
  key: string;
  label: string;
  kind: "number" | "select";
  choices?: [string, string][];
  /** Default (text; "" = blank). */
  value: string;
  placeholder?: string;
  note?: string;
}

export type RecipeParams = Record<string, string>;

/** The value of a parameter, or its default. */
export function paramValue(r: Recipe, params: RecipeParams | undefined, key: string): string {
  const v = params?.[key];
  return v !== undefined ? v : r.params?.find((p) => p.key === key)?.value ?? "";
}

/** What a recipe proposes for a file. */
export interface Staged {
  recipe: RecipeId;
  staging: Staging;
  pattern: NamePattern | null;
  /** Aggregation proposed: hierarchy column names (after the pattern is
   *  applied) to aggregate into, finest first, with the function. */
  aggregate: { level: string; fn: AggFn }[];
  output: OutputType;
  name: string;
  notes: string[];
  /** Staging column of well names (A1 …) with the plate format, so a
   *  plate map can set the groups (multiRead.ts, applyPlateMap). */
  wells?: { column: number; format: 96 | 384 } & PlateMapUse;
  /** Column and grouped tables get a replicate map (experiment = the
   *  subject column) so SuperPlots and replicate-mean statistics work. */
  replicateMap?: boolean;
  /** Titles for the table made (Y axis, X unit). */
  yTitle?: string;
}

export interface Recipe {
  id: RecipeId;
  label: string;
  description: string;
  /** 0 (not this format) .. 1 (certainly this format). */
  detect: (m: string[][]) => number;
  stage: (m: string[][], params?: RecipeParams) => Staged;
  /** Settings read before staging (shown on the Source step). */
  params?: RecipeParam[];
  /** The instrument layouts it recognises, in a sentence. */
  layouts?: string;
}

// ------------------------------------------------------------ parsing

/** Text of a file as a matrix of cells, numbers with a point decimal. */
export function parseSource(text: string): string[][] {
  return parseText(text);
}

const norm = (s: string) => s.trim().toLowerCase();

/** Index of the first row whose cells include all the `needles`
 *  (regexes tested against each trimmed, lower-cased cell). */
function headerRow(m: string[][], needles: RegExp[], maxScan = 80): number {
  for (let r = 0; r < Math.min(m.length, maxScan); r++) {
    const cells = m[r].map(norm);
    if (needles.every((re) => cells.some((c) => re.test(c)))) return r;
  }
  return -1;
}

function body(m: string[][], header: number): string[][] {
  return m.slice(header + 1).filter((r) => r.some((c) => c.trim() !== ""));
}

const GROUP_RE = /^(metadata_)?(group|treatment|treat|condition|genotype|drug|compound|arm|cohort|strain|class)$/;
const SUBJECT_RE = /^(metadata_)?(subject|animal|mouse|rat|donor|patient|individual|replicate|biorep|bio[ _]?rep|rep|experiment|id|subject[ _]?id|animal[ _]?id|mouse[ _]?id)$/;
const TIME_RE = /^(metadata_)?(time|timepoint|time[ _]?point|day|days|hour|hours|week|weeks|dose|conc|concentration|x)$/;
const VALUE_RE = /^(value|values|response|measurement|y|signal|od|intensity|result|volume|weight)$/;
const EVENT_RE = /^(event|status|censor|censored|dead|death)$/;

function firstNumeric(st: Staging, from = 0, exclude: (name: string) => boolean = () => false): number {
  return st.columns.findIndex((c, i) => i >= from && c.numeric && !exclude(c.name));
}

// ------------------------------------------------------------ FlowJo

const FLOWJO_SUMMARY = /^(mean|sd|median|cv|min|max|sem|average|std\.? ?dev\.?)$/i;

const flowjo: Recipe = {
  id: "flowjo",
  label: "FlowJo table (samples × statistics)",
  description: "Table Editor export: one row per sample file (.fcs), one column per gate statistic. "
    + "Group, animal and time point are read from the sample names.",
  detect: (m) => {
    const h = m[0] ?? [];
    const statHeads = h.slice(1).filter((c) => /\||freq\.|count|median|mean|geometric|cv/i.test(c)).length;
    const fcs = m.slice(1).filter((r) => /\.fcs$/i.test(r[0]?.trim() ?? "")).length;
    const summary = m.slice(1).some((r) => FLOWJO_SUMMARY.test(r[0]?.trim() ?? ""));
    return Math.min(1, (fcs >= 2 ? 0.6 : 0) + (statHeads ? 0.3 : 0) + (summary ? 0.1 : 0)
      + (/^(|name|sample:?)$/i.test(h[0]?.trim() ?? "") && statHeads ? 0.1 : 0));
  },
  stage: (m) => {
    const headers = [...(m[0] ?? [])];
    headers[0] = headers[0]?.trim() && !/^name$/i.test(headers[0].trim()) ? headers[0] : "Sample";
    const rows = body(m, 0).filter((r) => !FLOWJO_SUMMARY.test(r[0]?.trim() ?? "")
      && r[0]?.trim() !== "");
    const roles: Role[] = headers.map((_, i) => (i === 0 ? "meta" : "meta"));
    const st = makeStaging(headers, rows, roles);
    const v = firstNumeric(st, 1);
    if (v >= 0) st.columns[v].role = "value";
    const names = rows.map((r) => r[0] ?? "");
    const delimiter = guessDelimiter(names);
    const parts = guessParts(names, delimiter, true);
    const pattern: NamePattern = { column: 0, delimiter, stripExtension: true, parts };
    const subject = parts.find((p) => p.role === "subject");
    return {
      recipe: "flowjo", staging: st, pattern,
      aggregate: subject ? [{ level: subject.name, fn: "mean" }] : [],
      output: "column", name: "FlowJo statistics",
      notes: [`${rows.length} samples; summary rows (Mean, SD) dropped.`],
    };
  },
};

// ------------------------------------------------------------ CellProfiler

const cellprofiler: Recipe = {
  id: "cellprofiler",
  label: "CellProfiler per-object table",
  description: "One row per object (cell, nucleus) with ImageNumber, ObjectNumber, Metadata_ "
    + "columns and measurements. Aggregates objects per image, then per animal or well.",
  detect: (m) => {
    const r = headerRow(m, [/^imagenumber$/, /^objectnumber$/], 5);
    if (r < 0) return 0;
    return m[r].some((c) => /^metadata_/i.test(c)) ? 1 : 0.9;
  },
  stage: (m) => {
    const r = Math.max(0, headerRow(m, [/^imagenumber$/, /^objectnumber$/], 5));
    const headers = m[r];
    const roles: Role[] = headers.map((h) => {
      const n = norm(h);
      if (n === "imagenumber") return "level";
      if (n === "objectnumber") return "meta";
      if (GROUP_RE.test(n)) return "group";
      if (SUBJECT_RE.test(n) || /^metadata_(animal|mouse|subject|donor|patient)/.test(n)) return "subject";
      if (TIME_RE.test(n)) return "time";
      if (/^(location|number|parent|children)_/.test(n)) return "skip";
      return "meta";
    });
    const st = makeStaging(headers, body(m, r), roles);
    const v = firstNumeric(st, 0, (name) => /^(imagenumber|objectnumber)$/i.test(name)
      || /^(metadata|location|number|parent|children)_/i.test(name));
    if (v >= 0) st.columns[v].role = "value";
    // Metadata_Well or similar: unit of plating.
    if (!st.columns.some((c) => c.role === "group")) {
      const well = st.columns.findIndex((c) => /^metadata_(well|plate|condition|sample)/i.test(c.name));
      if (well >= 0) st.columns[well].role = "group";
    }
    const subject = st.columns.find((c) => c.role === "subject");
    return {
      recipe: "cellprofiler", staging: st, pattern: null,
      aggregate: [{ level: "ImageNumber", fn: "mean" },
        ...(subject ? [{ level: subject.name, fn: "mean" as AggFn }] : [])],
      output: "column", name: "CellProfiler objects",
      notes: [`${st.rows.length} objects in ${new Set(st.rows.map((x) => x[headers.findIndex((h) => norm(h) === "imagenumber")])).size} images.`],
    };
  },
};

// ------------------------------------------------------------ QuPath

const qupath: Recipe = {
  id: "qupath",
  label: "QuPath measurements",
  description: "Measure > Export measurements: one row per detection or annotation with the image "
    + "name, class and measurements (Nucleus: Area µm^2 …). Group and animal come from image names.",
  detect: (m) => {
    const r = headerRow(m, [/^image$/], 3);
    if (r < 0) return 0;
    const h = m[r].map(norm);
    const qp = ["class", "parent", "roi", "object id", "name"].filter((k) => h.includes(k)).length;
    const meas = h.some((c) => /^(nucleus|cell|cytoplasm|membrane|centroid)[: ]/.test(c));
    return Math.min(1, qp * 0.2 + (meas ? 0.4 : 0));
  },
  stage: (m) => {
    const r = Math.max(0, headerRow(m, [/^image$/], 3));
    const headers = m[r];
    const roles: Role[] = headers.map((h) => {
      const n = norm(h);
      if (n === "image") return "level";
      if (["name", "class", "parent", "roi", "object id", "object type"].includes(n)) return "meta";
      if (/^centroid/.test(n)) return "skip";
      return "meta";
    });
    const st = makeStaging(headers, body(m, r), roles);
    const v = firstNumeric(st, 0, (name) => /^centroid/i.test(name));
    if (v >= 0) st.columns[v].role = "value";
    const img = headers.findIndex((h) => norm(h) === "image");
    const names = st.rows.map((x) => x[img] ?? "");
    const delimiter = guessDelimiter(names);
    const parts = guessParts(names, delimiter, true);
    const subject = parts.find((p) => p.role === "subject");
    return {
      recipe: "qupath", staging: st,
      pattern: img >= 0 ? { column: img, delimiter, stripExtension: true, parts } : null,
      aggregate: [{ level: headers[img] ?? "Image", fn: "mean" },
        ...(subject ? [{ level: subject.name, fn: "mean" as AggFn }] : [])],
      output: "column", name: "QuPath measurements",
      notes: [`${st.rows.length} objects in ${new Set(names).size} images.`],
    };
  },
};

// ------------------------------------------------------------ plate grid

/** Whether a file reads as a long (tidy) table: a header row of short
 *  names (none of them a number), then many rows of the header's width
 *  with at least one numeric column. A small block of letters A, B …
 *  inside such a file (a "wool" column reading A, then B) is a label
 *  column, not a plate. */
export function looksLongTable(m: string[][]): boolean {
  const rows = m.map((r) => {
    let n = r.length;
    while (n > 0 && !r[n - 1]?.trim()) n--;
    return r.slice(0, n).map((c) => c.trim());
  }).filter((r) => r.length > 0);
  const head = rows[0] ?? [];
  if (head.length < 2 || head.some((c) => !c || c.length > 40 || plateNumber(c) !== null)) return false;
  const bodyRows = rows.slice(1);
  if (bodyRows.length < 5) return false;
  const shaped = bodyRows.filter((r) => r.length === head.length);
  if (shaped.length < 0.8 * bodyRows.length) return false;
  return head.some((_, c) => shaped.filter((r) => plateNumber(r[c]) !== null).length >= 0.8 * shaped.length);
}

/** How surely a file is a plate-reader grid (0 .. 0.95). Only a block of
 *  exactly 96, 384 or 1536 wells (labelled A–H/A–P with 12/24 columns, or
 *  a bare 8 × 12 / 16 × 24 block of numbers) is claimed outright. A
 *  smaller or padded block counts only with at least three labelled rows
 *  (A, B, C …) in a file that is not a long table, so a long table, or a
 *  column table with a header row, is never read as a plate. The grid rule itself is plate.ts (as
 *  engine/opendose/plate_io.py locate_plate). */
export function plateScore(m: string[][]): number {
  const g = findPlateGrid(m);
  if (!g || g.format === null) return 0;
  const exact = g.blockRows === g.rows && g.blockCols === g.cols;
  if (exact && g.format >= 96) return 0.95;
  if (looksLongTable(m)) return 0;
  if (g.labelledRows && g.blockRows >= 3) {
    return g.labelledColumns ? (exact ? 0.9 : 0.6) : (exact ? 0.5 : 0.3);
  }
  // two labelled rows, or a bare block that is not 8 x 12 / 16 x 24:
  // offered by name only (any table with a header row wins)
  return 0.05;
}

const plate: Recipe = {
  id: "plate",
  label: "Plate reader grid (8 × 12 or 16 × 24)",
  description: "A plate block with row letters A–H (or A–P) and columns 1–12 (or 1–24), "
    + "anywhere in the file. One record per well; columns become groups by default.",
  detect: plateScore,
  stage: (m) => {
    const g = findPlateGrid(m);
    if (!g) throw new Error("No plate block (rows A, B, C … with numbers beside them) was found.");
    const rows: string[][] = [];
    for (let r = 0; r < g.rows; r++) {
      for (let c = 0; c < g.cols; c++) {
        const v = g.values[r][c];
        rows.push([`${ROW_LABELS[r]}${c + 1}`, ROW_LABELS[r], String(c + 1), v === null ? "" : String(v)]);
      }
    }
    const st = makeStaging(["Well", "Row", "Column", "Value"], rows,
      ["meta", "subject", "group", "value"]);
    return {
      recipe: "plate", staging: st, pattern: null, aggregate: [], output: "column",
      name: "Plate", notes: [`${g.rows * g.cols}-well plate found at row ${g.top + 1}.`, ...g.warnings],
      // a plate map groups the wells, as for a well list of the same plate
      ...(g.format === 96 || g.format === 384 ? { wells: { column: 0, format: g.format, asSubject: true } } : {}),
    };
  },
};

// ------------------------------------------------------------ qPCR

// Header variants (Sample Name, Well Name, Target Name, Gene, Detector,
// CT, Cт, Cq Mean ...) are matched case-insensitively by the qPCR
// module's resolver, so the recipe and the qPCR wizard agree.
const qpcr: Recipe = {
  id: "qpcr",
  label: "qPCR Cq / Ct export",
  description: "Rows of Well, Sample, Target and Cq (Bio-Rad CFX, QuantStudio, LightCycler …), "
    + "or an RDML 1.1 to 1.3 file. Technical replicate wells are averaged per sample and target.",
  detect: (m) => (findCqHeader(m)?.complete ? 0.95 : 0),
  stage: (m) => {
    const h = findCqHeader(m);
    if (!h?.complete) throw new Error("No Cq table found: no header row names a sample, a target and a Cq (or Ct) column.");
    const { row: r, headers, idx } = h;
    const { cq, sample, target } = idx;
    const roles: Role[] = headers.map((_, i) => (i === cq ? "value" : i === sample ? "group"
      : i === target ? "time" : "meta"));
    const rows = body(m, r).filter((x) => (x[sample] ?? "").trim() !== "" || (x[cq] ?? "").trim() !== "");
    const st = makeStaging(headers, rows, roles);
    const undetermined = rows.filter((x) => isUndeterminedCq(x[cq] ?? "")).length;
    return {
      recipe: "qpcr", staging: st, pattern: null,
      aggregate: [{ level: "", fn: "mean" }],
      output: "grouped", name: "qPCR Cq",
      notes: [`${rows.length} wells, ${new Set(rows.map((x) => x[target])).size} targets.`
        + (undetermined ? ` ${undetermined} undetermined Cq read as missing.` : "")],
    };
  },
};

// ------------------------------------------------------------ tidy

const tidy: Recipe = {
  id: "tidy",
  label: "Long (tidy) table",
  description: "Any table with one observation per row and explicit columns for group, "
    + "replicate or subject, time and value. A well column (A1 or A01, or a row and a column "
    + "column) is recognised: a plate map then groups the wells, plate by plate.",
  layouts: "Well lists: BMG MARS table view (Well Row, Well Col, Content) and any sheet with a Well "
    + "column; see the import fidelity record for the exact layouts.",
  detect: (m) => {
    const wl = findWellList(m, 40);
    const h = (m[wl?.header ?? 0] ?? []).map(norm);
    const hits = [GROUP_RE, SUBJECT_RE, TIME_RE, VALUE_RE].filter((re) => h.some((c) => re.test(c))).length;
    return Math.max(h.length >= 2 ? 0.1 + hits * 0.15 : 0, wl ? 0.6 : 0);
  },
  stage: (m) => {
    // a well list may sit below a few lines about the run: start at its header
    const wl = findWellList(m);
    if (!wl) return tidyStage(m[0] ?? [], body(m, 0), null);
    // a well in a row and a column column (MARS) gets a Well column of its own
    const headers = wl.rowCol ? [...(m[wl.header] ?? []), "Well"] : m[wl.header] ?? [];
    const rows = wl.rowCol ? wl.rows.map((r) => [...headers.slice(0, -1).map((_, i) => r[i] ?? ""),
      wellOfRow(wl, r) ?? ""]) : wl.rows;
    return tidyStage(headers, rows, { ...wl, well: wl.rowCol ? headers.length - 1 : wl.well });
  },
};

function tidyStage(headers: string[], rows: string[][], wl: WellList | null): Staged {
  const plates = wl && wl.plate >= 0 ? new Set(wl.rows.map((r) => (r[wl.plate] ?? "").trim())).size : 1;
  const wellish = (i: number) => !!wl && (i === wl.well || i === wl.plate || i === wl.repeat
    || (wl.rowCol?.includes(i) ?? false));
  const roles: Role[] = headers.map((x, i) => {
    const n = norm(x);
    if (wl && i === wl.well) return plates > 1 ? "meta" : "subject";
    if (wellish(i)) return "meta";
    if (GROUP_RE.test(n) || (wl && /^content$/.test(n))) return "group";
    if (SUBJECT_RE.test(n)) return wl && plates <= 1 ? "level" : "subject";
    if (TIME_RE.test(n)) return "time";
    if (EVENT_RE.test(n)) return "event";
    if (VALUE_RE.test(n)) return "value";
    return "meta";
  });
  if (wl && !roles.includes("value")) roles[wl.value] = "value";
  const st = makeStaging(headers, rows, roles);
  if (!st.columns.some((c) => c.role === "value")) {
    const last = st.columns.map((_, i) => i).reverse()
      .find((i) => st.columns[i].numeric && st.columns[i].role === "meta");
    if (last !== undefined) st.columns[last].role = "value";
  }
  if (!st.columns.some((c) => c.role === "group")) {
    const text = st.columns.findIndex((c, i) => !c.numeric && c.role === "meta" && !wellish(i));
    if (text >= 0) st.columns[text].role = "group";
  }
  const time = st.columns.find((c) => c.role === "time");
  const event = st.columns.some((c) => c.role === "event");
  const notes: string[] = [];
  let wells: Staged["wells"];
  if (wl) {
    const names = rows.map((r) => (r[wl.well] ?? "").trim());
    const ids = names.map((w) => wellId(w)).filter((w): w is string => !!w);
    const padded = names.some((w) => /^[A-Pa-p]0\d$/.test(w));
    notes.push(`${wl.rowCol ? `Wells read from “${headers[wl.rowCol[0]]}” and “${headers[wl.rowCol[1]]}”`
      : `Well column “${headers[wl.well]}” recognised`}: ${new Set(ids).size} wells`
      + `${plates > 1 ? ` on ${plates} plates (“${headers[wl.plate]}”)` : ""}`
      + `${padded ? "; A01 is read as A1" : ""}; values from “${headers[wl.value]}”. `
      + "Group the wells with a plate map on the Columns step.");
    wells = { column: wl.well, format: wellListFormat(ids), asSubject: true, plate: wl.plate };
  }
  return {
    recipe: "tidy", staging: st, pattern: null, aggregate: [],
    output: event ? "survival" : time ? (time.numeric ? "xy" : "grouped") : "column",
    name: "Imported data", notes,
    ...(wells ? { wells } : {}),
  };
}

export const RECIPES: Recipe[] = [flowjo, cellprofiler, qupath, plate, qpcr,
  incucyteRecipe, labchartRecipe, multiReadRecipe, kineticTableRecipe, imagesRecipe, tidy];

export function recipeById(id: RecipeId): Recipe {
  return RECIPES.find((r) => r.id === id)!;
}

/** The recipe that recognises this file best (tidy as the fallback). */
export function detectRecipe(m: string[][]): Recipe {
  let best = tidy;
  let score = 0;
  for (const r of RECIPES) {
    const s = r.detect(m);
    if (s > score + 1e-9) { best = r; score = s; }
  }
  return best;
}
