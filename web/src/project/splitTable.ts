// Split a long table by a column (P-77) and the rule that says when two
// cells hold the same ID or the same group (shared with joinTables.ts,
// P-79). A long table is a multiple-variables table: one row per
// observation, its group (compound, plate, donor) in a column.
//
// The rule, stated once and shown in the dialogs:
// - a blank cell (spaces only) belongs to no group and matches nothing;
// - when every non-blank value of the columns compared is a number, the
//   values are compared as numbers, so 7, 07 and 7.0 are one group;
// - otherwise they are compared as text, exactly (case and inner spaces
//   count), after trimming spaces at both ends.
//
// Plain data + pure functions, like the rest of this folder.
import { pickRows } from "./table.ts";
import type { DataTableModel } from "./types.ts";

export type KeyRule = "number" | "text";

const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;

/** The cell as a plain number, or null (blank or text). */
function asNumber(v: string): number | null {
  const s = v.trim();
  if (!NUMBER.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** How the values of these columns are compared (see the rule above). */
export function keyRule(...columns: string[][]): KeyRule {
  let any = false;
  for (const col of columns) {
    for (const v of col) {
      if (v.trim() === "") continue;
      if (asNumber(v) === null) return "text";
      any = true;
    }
  }
  return any ? "number" : "text";
}

/** The comparison key of a cell under a rule; null for a blank cell. */
export function keyOf(v: string, rule: KeyRule): string | null {
  const s = (v ?? "").trim();
  if (s === "") return null;
  if (rule === "number") {
    const n = asNumber(s);
    // -0 and 0 are one group
    return n === null ? `t:${s}` : `n:${n === 0 ? 0 : n}`;
  }
  return `t:${s}`;
}

/** The rule in words, for the dialogs and the merge report. */
export function ruleText(rule: KeyRule): string {
  return rule === "number"
    ? "compared as numbers (7, 07 and 7.0 are the same)"
    : "compared as text, exactly (case counts), ignoring spaces at either end";
}

/** Values of one column of a multiple-variables table, one per row. */
export function columnValues(t: DataTableModel, col: number): string[] {
  const d = t.datasets[col];
  return t.x.map((_, r) => d?.rows[r]?.[0] ?? "");
}

export interface SplitGroup {
  /** The value as first written in the table (the family's name). */
  label: string;
  /** Rows of the source table (0-based), in table order. */
  rows: number[];
}

export interface SplitPlan {
  column: number;
  rule: KeyRule;
  /** In order of first appearance in the table. */
  groups: SplitGroup[];
  /** Rows whose cell in the column is blank: in no family. */
  blankRows: number[];
}

/** Rows that hold any value (empty rows at the end of a grid are not
 *  observations). */
function usedRow(t: DataTableModel, r: number): boolean {
  return t.datasets.some((d) => (d.rows[r]?.[0] ?? "").trim() !== "");
}

/** The groups a column makes: one per distinct value. */
export function splitPlan(t: DataTableModel, column: number): SplitPlan {
  const values = columnValues(t, column);
  const rule = keyRule(values);
  const byKey = new Map<string, SplitGroup>();
  const blankRows: number[] = [];
  values.forEach((v, r) => {
    if (!usedRow(t, r)) return;
    const k = keyOf(v, rule);
    if (k === null) { blankRows.push(r); return; }
    const g = byKey.get(k);
    if (g) g.rows.push(r);
    else byKey.set(k, { label: v.trim(), rows: [r] });
  });
  return { column, rule, groups: [...byKey.values()], blankRows };
}

/** The rows of one group as a table of the same layout: every column,
 *  row titles, exclusions and their reasons travel with their values. */
export function subsetTable(t: DataTableModel, rows: number[]): DataTableModel {
  return pickRows(t, rows);
}

/** The rows of one group as cells with a titles row, for filling a table
 *  of another layout the way Apply to new data fills one: the chosen
 *  columns in the order given. An excluded value keeps its exclusion
 *  (written with the import's trailing asterisk). */
export function subsetGrid(t: DataTableModel, rows: number[], columns: number[]): string[][] {
  const head = columns.map((c) => t.datasets[c]?.name ?? "");
  const body = rows.map((r) => columns.map((c) => {
    const d = t.datasets[c];
    const v = d?.rows[r]?.[0] ?? "";
    return v.trim() !== "" && d?.excluded?.includes(`${r}:0`) ? `${v.trim()}*` : v;
  }));
  return [head, ...body];
}

/** Above this many families the dialog asks first (each family is a
 *  table plus its results and graphs). */
export const SPLIT_WARN = 12;
/** Above this many the split is refused. */
export const SPLIT_MAX = 100;

/** "Screen: Cpd A". */
export function familyName(tableName: string, label: string): string {
  return `${tableName}: ${label}`;
}
