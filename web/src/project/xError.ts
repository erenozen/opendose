// X error on XY tables: one column, kept last, marked DataColumn.xError
// ("sd" or "sem"), holding the error of X on each row. It is never a data
// set: analyses, their panels and graphs get the table without it
// (withoutXError, applied by leftOut.ts analysisTable), and XY graphs draw
// its values as horizontal error bars. A project with one is saved in file
// format 3 (persist.ts), which versions that would read the column as data
// refuse to open. Pure.
import { normalizeTable, parseCell, withExclusionsBlanked } from "./table.ts";
import type { DataTableModel } from "./types.ts";
import { xNumbers } from "./xformat.ts";

export const X_ERROR_NAMES = { sd: "X SD", sem: "X SEM" } as const;

export const xErrorKind = (t: DataTableModel): "sd" | "sem" | null =>
  t.datasets.find((d) => d.xError)?.xError ?? null;

/** Add (kind) or remove (null) the X error column; changing its kind keeps
 *  the values and renames it. */
export function setXError(t: DataTableModel, kind: "sd" | "sem" | null): DataTableModel {
  if (t.type !== "xy") return t;
  const at = t.datasets.findIndex((d) => d.xError);
  if (kind === null) return at < 0 ? t : normalizeTable({ ...t, datasets: t.datasets.filter((_, i) => i !== at) });
  if (at >= 0) {
    return normalizeTable({ ...t, datasets: t.datasets.map((d, i) => (i === at
      ? { ...d, xError: kind, name: X_ERROR_NAMES[kind] } : d)) });
  }
  return normalizeTable({ ...t, datasets: [...t.datasets,
    { name: X_ERROR_NAMES[kind], rows: t.x.map(() => [""]), xError: kind }] });
}

/** The errors of X on a table's rows, with the X they belong to. */
export interface XErrorRows { x: (number | null)[]; error: (number | null)[] }

// The errors a table without its X error column still carries, for its
// graphs. A symbol key: copied with the table ({ ...t }), never written to
// a file and never part of an analysis' input or fingerprint.
const X_ERROR = Symbol("xError");
type Carrier = DataTableModel & { [X_ERROR]?: XErrorRows };

/** The X errors of a table, or of one that has had the column taken out
 *  by withoutXError (null: none). */
export function xErrorRows(t: DataTableModel): XErrorRows | null {
  const carried = (t as Carrier)[X_ERROR];
  if (carried) return carried;
  const col = withExclusionsBlanked(t).datasets.find((d) => d.xError);
  if (!col) return null;
  const error = col.rows.map((row) => {
    const v = parseCell(row[0] ?? "");
    return v === null ? null : Math.abs(v);
  });
  return error.some((v) => v !== null) ? { x: xNumbers(t), error } : null;
}

/** The table as analyses, panels and graphs see it: without its X error
 *  column, which is not a data set. The column is kept last, so every
 *  other data set keeps its index. The same table when it has none. */
export function withoutXError(t: DataTableModel): DataTableModel {
  if (!t.datasets.some((d) => d.xError)) return t;
  const rows = xErrorRows(t);
  const next: Carrier = { ...t, datasets: t.datasets.filter((d) => !d.xError) };
  if (rows) next[X_ERROR] = rows;
  return next;
}

/** `t` with the X error column of `from` (a frozen graph's copy of its
 *  table, which is saved, keeps the column). */
export function withXErrorOf(t: DataTableModel, from: DataTableModel): DataTableModel {
  const col = withExclusionsBlanked(from).datasets.find((d) => d.xError);
  return col && !t.datasets.some((d) => d.xError) ? { ...t, datasets: [...t.datasets, col] } : t;
}

/** The arms of the X error bar of a point drawn at `x` from row `row`: on
 *  a graph of log10(X) the ends are the logarithms of X ± error, so the
 *  arms differ; an end at or below zero has no logarithm and is not drawn. */
export function xErrorArms(e: XErrorRows, row: number, x: number): { plus: number; minus: number } | null {
  const same = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
  const at = (r: number) => {
    const x0 = e.x[r], err = e.error[r];
    if (x0 === null || x0 === undefined || err === null || err === undefined) return null;
    if (same(x0, x)) return { plus: err, minus: err };
    if (x0 > 0 && same(Math.log10(x0), x)) {
      return { plus: Math.log10(x0 + err) - x, minus: err < x0 ? x - Math.log10(x0 - err) : 0 };
    }
    return null;
  };
  const own = at(row);
  if (own) return own;
  for (let r = 0; r < e.x.length; r++) { const a = at(r); if (a) return a; }
  return null;
}
