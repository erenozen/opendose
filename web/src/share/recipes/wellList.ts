// Well-list plate exports: one row per well, the well named in one column
// (A1 or A01) or in a row and a column column, the reading beside it, and
// optionally a plate column for a run of several plates. Layouts read
// (docs/validation/import-fidelity.md, P-114):
//
//   BMG MARS table view (PHERAstar Software Manual Part III, MARS Data
//   Analysis, 0470F0027A, section 3.5 "Table View", p.33 to 34):
//     Well Row | Well Col | Content | (Group) | one column per data node
//   Any sheet with a Well column (a LIMS sheet, a list typed by hand):
//     Well | … | Value, wells written A1 or A01
//
// Not read, for want of a published layout: EnVision well lists (no
// public export specification; its plate-format CSV is a grid, which the
// plate rule reads) and Magellan "Table (well data in rows)", which has no
// well names.
//
// Two uses: the tidy recipe recognises the well (a plate map then groups
// the wells, plate by plate), and the plate wizard turns the list back
// into plate grids, so a well list and a grid of the same plate give the
// same plate table, the same Z′ and the same tables.
import { parseWell, ROW_LETTERS } from "../../sheets/assays/plate/model.ts";
import { wellId } from "./incucyte.ts";
import { plateNumber } from "./plate.ts";

const WELL_HEAD = /^(well|wells|well\s*(id|name|position|pos\.?|no\.?|#)|position)$/i;
const WELL_ROW = /^(well\s*row|row)$/i;
const WELL_COL = /^(well\s*col\.?|well\s*column|col\.?|column)$/i;
const PLATE_HEAD = /^(plate|plate\s*(id|no\.?|number|#|name|barcode)|barcode|plate\s*nr\.?)$/i;
const REPEAT_HEAD = /^(repeat|kinetic\s*cycle|measurement\s*no\.?)$/i;
const VALUE_HEAD = /^(signal|result|results|value|values|raw\s*data|od|absorbance|abs|fluorescence|luminescence|counts?|rfu|rlu|cpm|intensity|measurement|reading)\b/i;
const NOT_VALUE = /^(conc|concentration|dose|x|time|temp|temperature|replicate|rep)\b/i;

export interface WellList {
  /** Header row in the sheet. */
  header: number;
  headers: string[];
  /** The well column, or -1 when the well is in a row and a column column. */
  well: number;
  /** Row and column columns (MARS Well Row, Well Col), or null. */
  rowCol: [number, number] | null;
  plate: number;
  repeat: number;
  /** The reading's column. */
  value: number;
  /** Body rows (blank rows left out). */
  rows: string[][];
}

const norm = (s: string | undefined) => (s ?? "").trim();

/** The well of a body row (A1 form), or null. */
export function wellOfRow(wl: Pick<WellList, "well" | "rowCol">, r: string[]): string | null {
  if (wl.well >= 0) return wellId(norm(r[wl.well]));
  if (!wl.rowCol) return null;
  const row = norm(r[wl.rowCol[0]]).toUpperCase();
  const col = plateNumber(norm(r[wl.rowCol[1]]));
  if (row.length !== 1 || ROW_LETTERS.indexOf(row) < 0 || col === null) return null;
  return wellId(`${row}${col}`);
}

function share(rows: string[][], test: (r: string[]) => boolean, col?: number): number {
  const live = col === undefined ? rows : rows.filter((r) => norm(r[col]));
  return live.length ? live.filter(test).length / live.length : 0;
}

/** The table below a header that names the well (Well, Well ID, Well
 *  Position, Position; or Well Row and Well Col), when at least 90% of
 *  its rows name a well and some other column holds numbers. */
export function findWellList(m: string[][], maxScan = 80): WellList | null {
  for (let h = 0; h < Math.min(m.length, maxScan); h++) {
    const headers = (m[h] ?? []).map(norm);
    const well = headers.findIndex((c) => WELL_HEAD.test(c));
    const rc = headers.findIndex((c) => WELL_ROW.test(c));
    const cc = headers.findIndex((c) => WELL_COL.test(c));
    const rowCol: [number, number] | null = well < 0 && rc >= 0 && cc >= 0 ? [rc, cc] : null;
    if (well < 0 && !rowCol) continue;
    const rows: string[][] = [];
    for (let r = h + 1; r < m.length; r++) {
      const row = m[r] ?? [];
      if (row.every((c) => !norm(c))) {
        if (rows.length) break;
        continue;
      }
      rows.push(row);
    }
    const shape = { well, rowCol };
    if (rows.length < 2 || share(rows, (r) => wellOfRow(shape, r) !== null, well >= 0 ? well : undefined) < 0.9) continue;
    const plate = headers.findIndex((c) => PLATE_HEAD.test(c));
    const repeat = headers.findIndex((c) => REPEAT_HEAD.test(c));
    const taken = new Set([well, plate, repeat, ...(rowCol ?? [])]);
    const numeric = headers.map((_, c) => c).filter((c) => !taken.has(c)
      && share(rows, (r) => plateNumber(norm(r[c])) !== null, c) >= 0.5 && rows.some((r) => norm(r[c])));
    const value = numeric.find((c) => VALUE_HEAD.test(headers[c]))
      ?? numeric.find((c) => !NOT_VALUE.test(headers[c])) ?? -1;
    if (value < 0) continue;
    return { header: h, headers, well, rowCol, plate, repeat, value, rows };
  }
  return null;
}

/** Plate format holding every well. */
export function wellListFormat(wells: string[]): 96 | 384 {
  return wells.some((w) => {
    const p = parseWell(w);
    return !!p && (p[0] > 7 || p[1] > 11);
  }) ? 384 : 96;
}

export interface WellListPlates {
  format: 96 | 384;
  /** One grid per plate (and per repeat, when a repeat column varies). */
  plates: (number | null)[][][];
  /** Plate names in order ("Plate 1", or the plate column's values). */
  names: string[];
  /** The column the readings came from. */
  valueColumn: string;
  warnings: string[];
}

/** A well list as plate grids, plate by plate in order of appearance.
 *  Wells named twice on one plate keep the first reading; readings that
 *  are not numbers (overflow marks) are missing; both are reported. */
export function wellListPlates(wl: WellList): WellListPlates {
  const key = (r: string[]) => [wl.plate >= 0 ? norm(r[wl.plate]) : "", wl.repeat >= 0 ? norm(r[wl.repeat]) : ""];
  const keys: string[] = [];
  const byKey = new Map<string, string[][]>();
  for (const r of wl.rows) {
    if (!wellOfRow(wl, r)) continue;
    const k = key(r).join("\u0001");
    if (!byKey.has(k)) { byKey.set(k, []); keys.push(k); }
    byKey.get(k)!.push(r);
  }
  const wells = wl.rows.map((r) => wellOfRow(wl, r)).filter((w): w is string => !!w);
  const format = wellListFormat(wells);
  const [nr, nc] = format === 384 ? [16, 24] : [8, 12];
  const repeats = new Set(wl.rows.map((r) => (wl.repeat >= 0 ? norm(r[wl.repeat]) : ""))).size;
  const warnings: string[] = [];
  const twice: string[] = [];
  const marks = new Map<string, number>();
  const names: string[] = [];
  const plates = keys.map((k, i) => {
    const [plate, repeat] = k.split("\u0001");
    names.push([plate ? `plate ${plate}` : `plate ${i + 1}`, repeats > 1 && repeat ? `repeat ${repeat}` : ""]
      .filter(Boolean).join(", "));
    const grid = Array.from({ length: nr }, () => Array<number | null>(nc).fill(null));
    const seen = new Set<string>();
    for (const r of byKey.get(k)!) {
      const w = wellOfRow(wl, r)!;
      const [row, col] = parseWell(w)!;
      if (seen.has(w)) { twice.push(`${w} (${names[i]})`); continue; }
      seen.add(w);
      const cell = norm(r[wl.value]);
      const v = plateNumber(cell);
      if (v === null && cell) marks.set(cell, (marks.get(cell) ?? 0) + 1);
      grid[row][col] = v;
    }
    return grid;
  });
  if (twice.length) {
    warnings.push(`Wells listed twice on one plate (the first reading kept): ${twice.slice(0, 6).join(", ")}`
      + `${twice.length > 6 ? " …" : ""}.`);
  }
  for (const [text, n] of marks) {
    warnings.push(`${n} reading${n === 1 ? "" : "s"} marked “${text}” read as missing.`);
  }
  if (repeats > 1) {
    warnings.push(`The “${wl.headers[wl.repeat]}” column has ${repeats} values: each repeat was read as its own plate.`);
  }
  return { format, plates, names, valueColumn: wl.headers[wl.value] || `column ${wl.value + 1}`, warnings };
}
