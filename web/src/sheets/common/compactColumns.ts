// Simple view: how wide an assay's long table needs its columns, so the
// readings are in view without scrolling sideways (DataGrid.tsx).
import type { DataTableModel, Project } from "../../project/types.ts";

/** A long table with an assay's analysis on it (a standard curve, blots,
 *  Cq records ...). */
export function isAssayTable(p: Project, dataId: string): boolean {
  return p.sheets.some((s) => s.kind === "results" && s.parentId === dataId && s.analysis.startsWith("assay_"));
}

const MIN = 5;
const MAX = 18;
/** In digit widths of the header's type size: letters are narrower than
 *  digits, and cells are set larger than their header. */
const LETTER = 0.87;
const CELL = 1.17;
/** Rows read for a width: a long table's later rows look like its first. */
const ROWS = 200;

/** Digit widths (ch) that show each column's name and longest value
 *  whole, within limits; and the row titles'. */
export function columnChars(t: DataTableModel): { title: number; columns: number[] } {
  const digits = (v: string) => v.length * (/[a-z]/i.test(v) ? LETTER : 1);
  const longest = (name: string, values: string[]) => Math.ceil(10 * Math.min(MAX, Math.max(MIN,
    digits(name), ...values.slice(0, ROWS).map((v) => digits(v) * CELL)))) / 10;
  return {
    title: Math.min(MAX, Math.max(3, ...t.rowTitles.slice(0, ROWS).map((v) => v.length))),
    columns: t.datasets.map((d) => longest(d.name, d.rows.map((r) => r[0] ?? ""))),
  };
}
