// Plate layouts as text: a pasted grid of labels (8 × 12 or 16 × 24, row
// letters and column numbers optional), a pasted or opened well list
// (Well, then role, compound or condition, concentration, replicate), and
// the layout file OpenDose writes (the same well list as CSV), so a layout
// goes out to a colleague and comes back identical. Pure, unit-tested.
//
// A label reads as (case and spaces ignored):
//   "", "-", "empty", "none"                    empty well
//   "blank", "medium", "media", "background"    blank
//   "vehicle", "veh", "DMSO", "negative", "neg", "NC"
//                                               vehicle (negative control)
//   "positive", "pos", "PC", "kill", "max"      kill / positive control
//   a control followed by ": name" or "(name)"  the control serves only that
//                                               compound ("Vehicle: Line S")
//   anything else                               a compound; a number at the
//                                               end (with an optional unit:
//                                               "Drug A 10", "Drug A 10 nM",
//                                               "DrugA_0.1uM") is its
//                                               concentration
// So "Compound 1" reads as compound "Compound" at 1: name compounds without
// a trailing number, or use the well list, which keeps them apart.
import { parseSource } from "../../../share/recipes/presets.ts";
import { wellId } from "../../../share/recipes/incucyte.ts";
import { plateNumber } from "../../../share/recipes/plate.ts";
import {
  compoundsOf, dims, parseWell, roleCounts, ROW_LETTERS, wellName, type PlateFormat, type PlateMap, type WellInfo,
  type WellRole,
} from "./model.ts";

export interface LayoutRead {
  format: PlateFormat;
  wells: PlateMap;
  /** How the text was read: a grid of labels or a well list. */
  kind: "grid" | "list";
  /** The concentration unit the labels or the list header name, or "". */
  unit: string;
  /** Everything not read exactly as found. */
  warnings: string[];
}

const BLANK = /^(blank|medium|media|background|bkg)$/;
const NEGATIVE = /^(vehicle|veh|dmso|negative|neg|negative control|nc|vehicle control)$/;
const POSITIVE = /^(positive|pos|positive control|pc|kill|kill control|max)$/;
const EMPTY = /^(|-|–|empty|none|n\/a|na)$/;
const UNIT = "(pM|nM|µM|μM|uM|mM|M|ng\\/mL|µg\\/mL|μg\\/mL|ug\\/mL|mg\\/mL|%)";
const CONC_END = new RegExp(`^(.*?)[\\s_@,;:-]*([+-]?(?:\\d+\\.?\\d*|\\.\\d+)(?:[eE][+-]?\\d+)?)\\s*${UNIT}?$`);

const unitText = (u: string) => u.replace(/^(μ|u)/, "µ");

/** What one label says; null when it cannot be read. */
export function readLabel(text: string): { info: WellInfo | null; unit: string } {
  const raw = text.trim();
  const lower = raw.toLowerCase();
  if (EMPTY.test(lower)) return { info: null, unit: "" };
  const scoped = /^(.+?)\s*(?::\s*(.+)|\((.+)\))$/.exec(raw);
  const head = (scoped ? scoped[1] : raw).trim().toLowerCase();
  const scope = scoped ? (scoped[2] ?? scoped[3]).trim() : "";
  const control = (role: WellRole): WellInfo => (scope && role !== "blank" ? { role, compound: scope } : { role });
  if (BLANK.test(head)) return { info: control("blank"), unit: "" };
  if (NEGATIVE.test(head)) return { info: control("negative"), unit: "" };
  if (POSITIVE.test(head)) return { info: control("positive"), unit: "" };
  // "Drug A (10 µM)" reads as "Drug A 10 µM"
  const m = CONC_END.exec(raw.replace(/\s*\(([^()]+)\)\s*$/, " $1"));
  if (m) {
    const conc = plateNumber(m[2]);
    const compound = m[1].trim() || "Sample";
    if (conc !== null) return { info: { role: "sample", compound, conc }, unit: unitText(m[3] ?? "") };
  }
  return { info: { role: "sample", compound: raw }, unit: "" };
}

const ROLE_WORDS: Record<string, WellRole> = {
  blank: "blank", vehicle: "negative", negative: "negative", "negative control": "negative",
  positive: "positive", "positive control": "positive", kill: "positive", sample: "sample",
  compound: "sample", empty: "empty",
};

const H_WELL = /^(well|wells|well\s*(id|name|position)|position)$/i;
const H_ROLE = /^(role|type|well\s*type|content)$/i;
const H_COMPOUND = /^(compound|condition|sample|treatment|drug|name|label|group)$/i;
const H_CONC = /^(concentration|conc\.?|dose)\b/i;
const H_REP = /^(replicate|rep\.?)$/i;

function readList(m: string[][]): LayoutRead | null {
  for (let h = 0; h < Math.min(m.length, 40); h++) {
    const head = (m[h] ?? []).map((c) => c.trim());
    const wc = head.findIndex((c) => H_WELL.test(c));
    if (wc < 0) continue;
    const rc = head.findIndex((c) => H_ROLE.test(c));
    const cc = head.findIndex((c) => H_COMPOUND.test(c));
    const kc = head.findIndex((c) => H_CONC.test(c));
    const pc = head.findIndex((c) => H_REP.test(c));
    const headerUnit = kc >= 0 ? /[([]\s*([^)\]]+?)\s*[)\]]/.exec(head[kc])?.[1] ?? "" : "";
    const wells: PlateMap = {};
    const warnings: string[] = [];
    const units = new Set<string>(headerUnit ? [unitText(headerUnit)] : []);
    const unread: string[] = [];
    const twice: string[] = [];
    let any = false;
    for (const row of m.slice(h + 1)) {
      const cell = (i: number) => (i >= 0 ? (row[i] ?? "").trim() : "");
      if (!row.some((c) => c.trim())) continue;
      const w = wellId(cell(wc));
      if (!w) { unread.push(cell(wc) || "(empty)"); continue; }
      any = true;
      let info: WellInfo | null;
      const roleWord = cell(rc).toLowerCase();
      const role = rc >= 0 ? ROLE_WORDS[roleWord] : undefined;
      if (rc >= 0 && roleWord && !role) {
        // a content column of labels ("Vehicle", "Drug A 10") reads like a grid cell
        const r = readLabel(cell(rc));
        info = r.info;
        if (r.unit) units.add(r.unit);
      } else if (role === "empty") {
        info = null;
      } else if (role && role !== "sample") {
        info = cell(cc) && role !== "blank" ? { role, compound: cell(cc) } : { role };
      } else if (role === "sample" || (kc >= 0 && (readLabel(cell(cc)).info?.role ?? "sample") === "sample")) {
        // a compound with its concentration in its own column ("10" or "10 nM")
        const kText = cell(kc);
        const unit = /\s*([a-zµμ%/]+)$/i.exec(kText)?.[1] ?? "";
        const conc = kText ? plateNumber(kText.slice(0, kText.length - unit.length).trim()) : null;
        if (kText && conc === null) warnings.push(`${w}: the concentration “${kText}” is not a number.`);
        if (unit && conc !== null) units.add(unitText(unit));
        if (!cell(cc) && conc === null && role !== "sample") info = null;
        else {
          info = { role: "sample", compound: cell(cc) || "Sample", ...(conc !== null ? { conc } : {}) };
        }
      } else {
        const r = readLabel(cell(cc));
        info = r.info;
        if (r.unit) units.add(r.unit);
      }
      const rep = plateNumber(cell(pc));
      if (info && info.role === "sample" && rep !== null) info = { ...info, rep };
      if (w in wells) { twice.push(w); continue; }
      if (info) wells[w] = info;
    }
    if (!any) continue;
    if (twice.length) warnings.push(`Wells listed twice (the first kept): ${twice.slice(0, 6).join(", ")}.`);
    if (unread.length) warnings.push(`Rows without a well name were skipped: ${unread.slice(0, 4).join(", ")}.`);
    return finish(wells, "list", units, warnings);
  }
  return null;
}

function finish(wells: PlateMap, kind: "grid" | "list", units: Set<string>, warnings: string[]): LayoutRead {
  if (units.size > 1) {
    throw new Error(`The layout gives concentrations in more than one unit (${[...units].join(", ")}). `
      + "Convert them to one unit first.");
  }
  const format: PlateFormat = Object.keys(wells).some((w) => {
    const p = parseWell(w)!;
    return p[0] > 7 || p[1] > 11;
  }) ? 384 : 96;
  return { format, wells, kind, unit: [...units][0] ?? "", warnings };
}

function readGrid(m: string[][]): LayoutRead | null {
  const rows = m.map((r) => r.map((c) => c.trim()));
  // labelled: a row of 1, 2, 3 … and rows starting A, B, C …
  for (let h = 0; h < rows.length; h++) {
    const head = rows[h];
    const c1 = head.findIndex((c) => c === "1");
    if (c1 < 1 || head[c1 + 1] !== "2") continue;
    let nc = 0;
    while (head[c1 + nc] === String(nc + 1)) nc++;
    const body: string[][] = [];
    for (let r = h + 1; r < rows.length && body.length < 16; r++) {
      if ((rows[r][c1 - 1] ?? "").toUpperCase() !== ROW_LETTERS[body.length]) break;
      body.push(rows[r].slice(c1, c1 + nc));
    }
    if (body.length >= 2) return gridMap(body, nc);
  }
  // bare: 8 rows of 12 cells, or 16 of 24
  for (const [nr, nc] of [dims(384), dims(96)]) {
    const fit = rows.filter((r) => r.length >= nc && r.length <= nc + 1);
    if (rows.length === nr && fit.length === nr) return gridMap(rows.map((r) => r.slice(r.length - nc)), nc);
  }
  return null;
}

function gridMap(body: string[][], nc: number): LayoutRead {
  const wells: PlateMap = {};
  const units = new Set<string>();
  for (let r = 0; r < body.length; r++) {
    for (let c = 0; c < nc; c++) {
      const { info, unit } = readLabel(body[r][c] ?? "");
      if (unit) units.add(unit);
      if (info) wells[wellName(r, c)] = info;
    }
  }
  const warnings: string[] = [];
  const known = (nc === 12 && body.length === 8) || (nc === 24 && body.length === 16);
  if (!known) {
    warnings.push(`The grid is ${body.length} × ${nc}, not 8 × 12 or 16 × 24; it was read from well A1 and the `
      + "other wells are empty.");
  }
  return finish(wells, "grid", units, warnings);
}

/** A Tecan D300e report's "Tabular" sheet (one row per well), as the D300e
 *  Dispensing Software User Guide, appendix A "Reports" (p.86 to 88) shows
 *  it: Plate ID, Plate, Dispensed Well (A01), …, Well Contents (the fluid,
 *  or "2 Fluids"), Single Fluid Concentration, Units. The dispensed well is
 *  where the fluid is (a randomised plate also lists the non-random well).
 *  The first plate is read; wells with several fluids are left out (a plate
 *  map holds one compound per well) and reported. */
function readD300(m: string[][]): LayoutRead | null {
  for (let h = 0; h < Math.min(m.length, 40); h++) {
    const head = (m[h] ?? []).map((c) => c.trim().toLowerCase());
    const wc = head.indexOf("dispensed well");
    const fc = head.indexOf("well contents");
    const kc = head.indexOf("single fluid concentration");
    if (wc < 0 || fc < 0 || kc < 0) continue;
    const uc = head.indexOf("units");
    const pc = head.indexOf("plate");
    const wells: PlateMap = {};
    const units = new Set<string>();
    const mixed: string[] = [];
    const plates: string[] = [];
    for (const row of m.slice(h + 1)) {
      const cell = (i: number) => (i >= 0 ? (row[i] ?? "").trim() : "");
      const w = wellId(cell(wc));
      if (!w) continue;
      const plate = cell(pc);
      if (!plates.includes(plate)) plates.push(plate);
      if (plate !== plates[0]) continue;
      const fluid = cell(fc);
      if (!fluid) continue;
      if (/^\d+\s+fluids$/i.test(fluid)) { mixed.push(w); continue; }
      const conc = plateNumber(cell(kc));
      if (cell(uc)) units.add(unitText(cell(uc)));
      wells[w] = { role: "sample", compound: fluid, ...(conc !== null ? { conc } : {}) };
    }
    const warnings: string[] = [];
    if (plates.length > 1) {
      warnings.push(`The report lists ${plates.length} plates; plate ${plates[0] || "1"} was read.`);
    }
    if (mixed.length) {
      warnings.push(`${mixed.length} well${mixed.length === 1 ? "" : "s"} with more than one fluid left out `
        + `(${mixed.slice(0, 6).join(", ")}${mixed.length > 6 ? " …" : ""}): a plate map holds one compound per well.`);
    }
    warnings.push("Mark the vehicle, blank and control wells on the map: the report names fluids, not roles.");
    return finish(wells, "list", units, warnings);
  }
  return null;
}

/** A pasted or opened layout: a D300e report, a well list, else a grid of
 *  labels. Throws with a sentence saying what to paste when none is found. */
export function readLayout(text: string): LayoutRead {
  const m = parseSource(text);
  const got = readD300(m) ?? readList(m) ?? readGrid(m);
  if (!got || !Object.keys(got.wells).length) {
    throw new Error("No layout found: paste a grid of labels (8 × 12 or 16 × 24, row letters and column "
      + "numbers optional) or a list with a Well column (Well, Role, Compound, Concentration).");
  }
  return got;
}

const ROLE_OUT: Record<WellRole, string> = {
  blank: "Blank", negative: "Vehicle", positive: "Positive", sample: "Sample", empty: "Empty",
};

const csvCell = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);

/** The layout file: a CSV well list, wells in plate order, read back by
 *  readLayout to the same map. */
export function layoutCsv(wells: PlateMap, format: PlateFormat, unit: string): string {
  const [nr, nc] = dims(format);
  const lines = [["Well", "Role", "Compound", `Concentration (${unit || "units"})`, "Replicate"].map(csvCell).join(",")];
  for (let r = 0; r < nr; r++) {
    for (let c = 0; c < nc; c++) {
      const w = wells[wellName(r, c)];
      if (!w) continue;
      lines.push([wellName(r, c), ROLE_OUT[w.role], w.compound ?? "",
        w.conc !== undefined ? String(w.conc) : "", w.rep !== undefined ? String(w.rep) : ""].map(csvCell).join(","));
    }
  }
  return `${lines.join("\n")}\n`;
}

/** One sentence on what a layout holds. */
export function layoutSummary(got: Pick<LayoutRead, "wells">): string {
  const n = roleCounts(got.wells);
  const compounds = compoundsOf(got.wells);
  const parts = [
    n.blank ? `${n.blank} blank` : "", n.negative ? `${n.negative} vehicle` : "",
    n.positive ? `${n.positive} positive control` : "",
    n.sample ? `${n.sample} compound wells (${compounds.slice(0, 4).join(", ")}${compounds.length > 4 ? " …" : ""})` : "",
  ].filter(Boolean);
  return `${Object.keys(got.wells).length} wells: ${parts.join(", ")}`;
}
