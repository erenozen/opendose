// Kinetic plate-reader tables: one row per read time, one column per well.
// Layouts read, with their published sources (docs/validation/
// import-fidelity.md, P-113):
//
//   Gen5 (BioTek / Agilent) well data table: "Kinetic read", A1, A2 …,
//   times "0:00:30 s" (Gen5 User's Guide PN 5321001 rev D, "Report
//   Examples, Well Data Table", p.342); its text file export: "Time",
//   "T° <read>" (temperature), A1, A2 …, times h:mm:ss, hours past 24.
//   SoftMax Pro "Kinetic Data Exported in Column Format": "Time",
//   "Temperature", A1, A2 …, times h:mm:ss (SoftMax Pro 7.2 User Guide
//   5305581 A, appendix C).
//
//   Time        T° 420   A1     A2    …
//   0:00:00              0.069  0.062 …
//   0:00:30              0.083  0.078 …
//
// Not read, for want of published header text: Tecan Spark, i-control and
// Magellan kinetic lists (the manuals name the options, not the cells) and
// BMG MARS kinetic table views. Gen5 writes the well IDs, not the wells,
// in its plate layout block; that block is not read (the plate map is).
//
// Temperature columns are named in the import report and not imported.
// Cells that hold text instead of a reading (Gen5's "OVRFLW", "MISSED",
// "?????", Tecan's "OVER") are read as missing and counted per mark, with
// the wells they are in: never dropped silently.
//
// The recipe gives an XY table, X = the read time in the unit chosen, one
// data set per well; a plate map groups the wells into conditions with the
// wells as replicates (the kinetic rates and growth curve modules read
// that table as it stands).
import type { WellInfo } from "../../sheets/assays/plate/model.ts";
import { wellId } from "./incucyte.ts";
import { plateNumber } from "./plate.ts";
import type { Recipe, RecipeParams, Staged } from "./presets.ts";
import { makeStaging } from "./staging.ts";

export type TimeUnit = "s" | "min" | "h";

const UNIT_SECONDS: Record<TimeUnit, number> = { s: 1, min: 60, h: 3600 };

/** A time header and the unit its plain numbers are in ("Time [s]" → s;
 *  "Time" and Gen5's "Kinetic read" → null: the cells say, as h:mm:ss). */
export function timeHeader(text: string): { unit: TimeUnit | null } | null {
  const t = text.trim().toLowerCase();
  if (t === "kinetic read") return { unit: null };
  const m = /^time\s*(?:[[(]\s*(s|sec|secs|seconds?|min|mins|minutes?|h|hr|hrs|hours?)\s*[\])])?$/.exec(t);
  if (!m) return null;
  const u = m[1];
  return { unit: !u ? null : u.startsWith("s") ? "s" : u.startsWith("m") ? "min" : "h" };
}

/** Seconds in a read time: "0:05:30" or Gen5's "0:05:30 s" (h:mm:ss,
 *  hours may pass 24), "30 s", "5 min", "1 h 30 min", or a plain number in
 *  `unit`. Null when it is not a time ("5:30" is: minutes and seconds, or
 *  hours and minutes, so it is refused and reported). */
export function readSeconds(text: string, unit: TimeUnit | null): number | null {
  const s = text.trim();
  if (!s) return null;
  const hms = /^(\d+):(\d{1,2}):(\d{1,2}(?:\.\d+)?)(?:\s*s)?$/.exec(s);
  if (hms) return Number(hms[1]) * 3600 + Number(hms[2]) * 60 + Number(hms[3]);
  const parts = [...s.matchAll(/(\d+(?:\.\d+)?)\s*(h|hr|hrs|hours?|min|mins|minutes?|s|sec|secs|seconds?)\b/gi)];
  if (parts.length && parts.map((p) => p[0]).join("").replace(/\s/g, "").length === s.replace(/\s/g, "").length) {
    return parts.reduce((a, p) => {
      const u = p[2].toLowerCase();
      return a + Number(p[1]) * (u.startsWith("h") ? 3600 : u.startsWith("m") ? 60 : 1);
    }, 0);
  }
  const n = plateNumber(s);
  if (n === null || unit === null) return null;
  return n * UNIT_SECONDS[unit];
}

// "T° 420", "T° Read 2:450,490", "Temperature"; the degree sign may arrive
// as another character when a cp1252 file is read as UTF-8 ("T\uFFFD 420")
const TEMP_RE = /^(t[^\w\s]{1,2}(\s|$)|temp\.?(\s|$)|temperature\b)/i;

export interface KineticRead {
  /** The read's label line above the table ("Read 1:450"), or "". */
  label: string;
  /** Read times in seconds, in file order. */
  seconds: number[];
  /** The time cells as written. */
  timeText: string[];
  /** Wells (A1 form), in file order, with the header as written. */
  wells: { well: string; header: string }[];
  /** values[w][t]. */
  values: (number | null)[][];
  /** Temperature lines left out ("T° Read 1:450"). */
  temperature: string[];
  /** Text found where a reading belongs, by text: how many cells and in which wells. */
  marks: { text: string; cells: number; wells: string[] }[];
  /** Time cells that were not times (those reads were left out). */
  badTimes: string[];
  /** Columns or rows beside the wells that were not read (name them). */
  other: string[];
  /** Wells named more than once (later copies left out). */
  repeated: string[];
}

const wellOf = (text: string | undefined) => (text === undefined ? null : wellId(text));

function labelAbove(m: string[][], row: number): string {
  for (let r = row - 1; r >= Math.max(0, row - 3); r--) {
    const cells = (m[r] ?? []).map((c) => c.trim()).filter(Boolean);
    if (!cells.length) continue;
    return cells.length <= 3 && cells.every((c) => plateNumber(c) === null) ? cells.join(" ") : "";
  }
  return "";
}

function tally(marks: Map<string, { cells: number; wells: Set<string> }>, text: string, well: string) {
  const k = marks.get(text) ?? { cells: 0, wells: new Set<string>() };
  k.cells++;
  k.wells.add(well);
  marks.set(text, k);
}

function finishMarks(marks: Map<string, { cells: number; wells: Set<string> }>): KineticRead["marks"] {
  return [...marks.entries()].map(([text, v]) => ({ text, cells: v.cells, wells: [...v.wells] }));
}

/** Time down rows: a header row with a time cell and at least two wells. */
function readDown(m: string[][], h: number): KineticRead | null {
  const head = m[h];
  const tc = head.findIndex((c) => timeHeader(c) !== null);
  if (tc < 0) return null;
  const unit = timeHeader(head[tc])!.unit;
  const cols: { col: number; well: string; header: string }[] = [];
  const temperature: string[] = [];
  const other: string[] = [];
  const repeated: string[] = [];
  const seen = new Set<string>();
  head.forEach((raw, c) => {
    const text = raw.trim();
    if (c === tc || !text) return;
    const w = wellOf(text);
    if (w) {
      if (seen.has(w)) repeated.push(text);
      else { seen.add(w); cols.push({ col: c, well: w, header: text }); }
    } else if (TEMP_RE.test(text)) temperature.push(text);
    else other.push(text);
  });
  if (cols.length < 2) return null;
  const seconds: number[] = [];
  const timeText: string[] = [];
  const badTimes: string[] = [];
  const values: (number | null)[][] = cols.map(() => []);
  const marks = new Map<string, { cells: number; wells: Set<string> }>();
  for (let r = h + 1; r < m.length; r++) {
    const row = m[r] ?? [];
    const tt = (row[tc] ?? "").trim();
    if (!tt && row.every((c) => !c.trim())) break;          // a blank line ends the table
    const sec = readSeconds(tt, unit);
    if (sec === null) {
      // a line of words (a summary block below the table) ends it too
      if (!cols.some((k) => plateNumber(row[k.col]) !== null)) break;
      badTimes.push(tt || "(empty)");
      continue;
    }
    seconds.push(sec);
    timeText.push(tt);
    cols.forEach((k, i) => {
      const cell = (row[k.col] ?? "").trim();
      const v = plateNumber(cell);
      values[i].push(v);
      if (v === null && cell) tally(marks, cell, k.well);
    });
  }
  if (!seconds.length) return null;
  return {
    label: labelAbove(m, h), seconds, timeText,
    wells: cols.map(({ well, header }) => ({ well, header })), values, temperature,
    marks: finishMarks(marks), badTimes, other, repeated,
  };
}

/** Every kinetic table in a sheet, in reading order. */
export function findKineticReads(m: string[][], maxScan = 4000): KineticRead[] {
  const out: KineticRead[] = [];
  for (let r = 0; r < Math.min(m.length, maxScan); r++) {
    const row = m[r] ?? [];
    if (!row.some((c) => timeHeader(c) !== null)) continue;
    const k = readDown(m, r);
    if (!k) continue;
    out.push(k);
    // skip the rows of the table just read
    r += k.seconds.length + k.badTimes.length;
  }
  return out;
}

/** Plate format holding every well (null beyond 384 wells). */
function formatOf(wells: string[]): 96 | 384 {
  return wells.some((w) => "ABCDEFGH".indexOf(w[0]) < 0 || Number(w.slice(1)) > 12) ? 384 : 96;
}

const numText = (v: number) => String(Number(v.toPrecision(12)));

/** Data-set name of a mapped well for kinetic work: a sample well is
 *  named by its concentration alone, so the kinetic rates module reads it
 *  as the substrate concentration; controls keep their role name. */
export function concGroup(w: WellInfo | undefined): string {
  if (!w) return "";
  if (w.role === "sample" && w.conc !== undefined) return numText(w.conc);
  if (w.role === "sample") return w.compound ?? "Sample";
  return w.role === "blank" ? "Blank" : w.role === "negative" ? "Vehicle" : "Positive control";
}

const UNIT_TITLE: Record<TimeUnit, string> = { s: "Time (s)", min: "Time (min)", h: "Time (h)" };

function plural(n: number, one: string, many = `${one}s`) { return `${n} ${n === 1 ? one : many}`; }

/** Sentences for the import report: what was read, and every cell or line
 *  that was not. */
export function kineticNotes(k: KineticRead, unit: TimeUnit, all: KineticRead[]): string[] {
  const span = k.seconds.length ? [Math.min(...k.seconds), Math.max(...k.seconds)] : [0, 0];
  const div = UNIT_SECONDS[unit];
  const notes = [
    `${plural(k.wells.length, "well")} × ${plural(k.seconds.length, "read")} `
    + `(${numText(span[0] / div)} to ${numText(span[1] / div)} ${unit})${k.label ? `; ${k.label}` : ""}.`,
  ];
  if (all.length > 1) {
    notes.push(`${all.length} kinetic tables in the file (${all.map((x, i) => x.label || `table ${i + 1}`).join(", ")}); `
      + "choose which one to read under “Kinetic table”.");
  }
  if (k.temperature.length) {
    notes.push(`Temperature (${k.temperature.join(", ")}) is not imported.`);
  }
  for (const mk of k.marks) {
    const where = mk.wells.slice(0, 6).join(", ") + (mk.wells.length > 6 ? " …" : "");
    notes.push(`${plural(mk.cells, "reading")} marked “${mk.text}”${/^(ovrflw|over)$/i.test(mk.text)
      ? " (overflow)" : ""} in ${plural(mk.wells.length, "well")} (${where}) `
      + "read as missing.");
  }
  if (k.badTimes.length) {
    notes.push(`${plural(k.badTimes.length, "read")} without a readable time left out `
      + `(${k.badTimes.slice(0, 4).map((t) => `“${t}”`).join(", ")}).`);
  }
  if (k.other.length) {
    notes.push(`Not read as wells: ${k.other.slice(0, 6).map((t) => `“${t}”`).join(", ")}`
      + `${k.other.length > 6 ? " …" : ""}.`);
  }
  if (k.repeated.length) {
    notes.push(`Wells named twice (the second left out): ${k.repeated.slice(0, 6).join(", ")}.`);
  }
  return notes;
}

export const kineticTableRecipe: Recipe = {
  id: "kinetic",
  label: "Plate reader, kinetic table",
  description: "A kinetic run as a table: one row per read time and one column per well. X = the "
    + "read time, one data set per well, or the plate map's conditions with the wells as replicates.",
  layouts: "Gen5 kinetic tables (Time or Kinetic read, T°, A1 …) and SoftMax Pro kinetic data in "
    + "column format (Time, Temperature, A1 …); see the import fidelity record for the exact layouts.",
  params: [
    { key: "unit", label: "Time unit", kind: "select", value: "min",
      choices: [["min", "Minutes"], ["s", "Seconds"], ["h", "Hours"]] },
    { key: "table", label: "Kinetic table", kind: "number", value: "1",
      note: "The kinetic table to read, counted from the top of the file." },
    { key: "names", label: "With a plate map, name samples by", kind: "select", value: "compound",
      choices: [["compound", "Compound and concentration"],
        ["conc", "Concentration only (kinetic rates: substrate)"]] },
  ],
  detect: (m) => (findKineticReads(m, 400).length ? 0.98 : 0),
  stage: (m, params?: RecipeParams): Staged => {
    const reads = findKineticReads(m);
    if (!reads.length) {
      throw new Error("No kinetic table found: no row with a time heading (“Time”, “Kinetic read”) "
        + "with wells (A1, A2 …) beside it.");
    }
    const want = Math.round(Number(params?.table ?? "1"));
    const k = reads[Math.min(reads.length, Math.max(1, Number.isFinite(want) ? want : 1)) - 1];
    const unit: TimeUnit = params?.unit === "s" || params?.unit === "h" ? params.unit : "min";
    const div = UNIT_SECONDS[unit];
    const rows: string[][] = [];
    k.seconds.forEach((sec, t) => {
      k.wells.forEach(({ well }, w) => {
        const v = k.values[w][t];
        rows.push([numText(sec / div), k.timeText[t], well, well, v === null ? "" : String(v)]);
      });
    });
    const st = makeStaging([UNIT_TITLE[unit], "Time as read", "Well", "Group", "Value"], rows,
      ["time", "meta", "subject", "group", "value"]);
    return {
      recipe: "kinetic", staging: st, pattern: null, aggregate: [], output: "xy",
      name: "Kinetic reads",
      yTitle: k.label || "Signal",
      notes: kineticNotes(k, unit, reads),
      wells: { column: 2, format: formatOf(k.wells.map((w) => w.well)),
        ...(params?.names === "conc" ? { names: "conc" as const } : {}) },
    };
  },
};
