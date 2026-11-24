// Merge tables (P-79): join a multiple-variables table to another on an ID
// column (keep every row of the first, or only the rows whose ID the other
// has), and append the rows of tables with the same columns (the reverse
// of a split, P-77). The result is a linked table, made by the mv_merge
// analysis (sheets/multivariable/merge.ts).
//
// Rules, stated in the results:
// - IDs are compared by the rule of splitTable.ts: as numbers when every
//   ID of both columns is one (7, 07 and 7.0 are one mouse), else as text,
//   exactly; a blank ID matches nothing.
// - An ID on more than one row of the table merged in stops the merge,
//   naming the ID and the rows: it cannot say which row belongs. An ID
//   repeated in the first table is fine (each copy gets the same values)
//   and is listed.
// - Rows keep the first table's order. A column of the other table with a
//   name the first already has gets the other table's name after it.
// - An excluded value stays excluded, with its reason.
//
// Plain data + pure functions, like the rest of this folder.
import { chainOf } from "./derived.ts";
import { columnValues, keyOf, keyRule, type KeyRule } from "./splitTable.ts";
import { pickRows } from "./table.ts";
import type { DataColumn, DataSheet, DataTableModel, Project, Sheet, VarType } from "./types.ts";

/** A table merged in, as the merge reads it (a copy kept in the merge's
 *  options, so the result is a function of its own inputs). */
export interface MergeInput {
  id: string;
  name: string;
  columns: { name: string; varType: VarType; values: string[]; excluded?: Record<number, string> }[];
  /** Why the table cannot be read (deleted, not a long table). */
  problem?: string;
}

/** A multiple-variables table as a merge input. */
export function mergeInput(id: string, name: string, t: DataTableModel): MergeInput {
  if (t.type !== "multivariable") return { id, name, columns: [], problem: `“${name}” is not a multiple-variables table` };
  const n = usedRows(t);
  return {
    id, name,
    columns: t.datasets.map((d, c) => {
      const values = columnValues(t, c).slice(0, n);
      const excluded: Record<number, string> = {};
      for (const k of d.excluded ?? []) {
        const [r, s] = k.split(":").map(Number);
        if (s === 0 && r < n) excluded[r] = d.exclusionReasons?.[k] ?? "";
      }
      return { name: d.name, varType: d.varType ?? "continuous", values,
        ...(Object.keys(excluded).length ? { excluded } : {}) };
    }),
  };
}

/** Rows up to the last that holds a value. */
function usedRows(t: DataTableModel): number {
  let n = 0;
  for (let r = 0; r < t.x.length; r++) {
    if (t.datasets.some((d) => (d.rows[r]?.[0] ?? "").trim() !== "")) n = r + 1;
  }
  return n;
}

export interface JoinReport {
  rule: KeyRule;
  /** Rows of the first table (with any value). */
  rows: number;
  /** Rows of the result. */
  out: number;
  matched: number;
  /** Rows of the first table whose ID the other table does not have. */
  unmatched: { row: number; id: string }[];
  /** Rows of the first table with a blank ID. */
  blank: number[];
  /** IDs of the other table that no row of the first has. */
  unused: { row: number; id: string }[];
  /** IDs on more than one row of the first table. */
  repeated: { id: string; rows: number[] }[];
  /** Columns of the other table renamed for a clash: [old, new]. */
  renamed: [string, string][];
}

export interface MergeOutcome {
  error?: string;
  table?: DataTableModel;
  report?: JoinReport;
  /** Append: rows contributed by each table, in order (the first first). */
  appended?: { name: string; rows: number }[];
}

const list = (rows: number[]) => {
  const shown = rows.slice(0, 6).map((r) => r + 1);
  return `${shown.slice(0, -1).join(", ")}${shown.length > 1 ? " and " : ""}${shown[shown.length - 1]}${rows.length > 6 ? " …" : ""}`;
};

const column = (name: string, values: string[], varType: VarType,
  excluded?: Record<number, string>): DataColumn => {
  const col: DataColumn = { name, varType, rows: values.map((v) => [v]) };
  const keys = Object.keys(excluded ?? {}).map(Number).filter((r) => r < values.length);
  if (keys.length) {
    col.excluded = keys.map((r) => `${r}:0`);
    const reasons = Object.fromEntries(keys.filter((r) => excluded![r]).map((r) => [`${r}:0`, excluded![r]]));
    if (Object.keys(reasons).length) col.exclusionReasons = reasons;
  }
  return col;
};

/** The first table with calculated columns kept as their values (the
 *  result is read-only) and only rows that hold a value. */
function base(t: DataTableModel): DataTableModel {
  const n = Math.max(1, usedRows(t));
  const kept = n === t.x.length ? t : pickRows(t, Array.from({ length: n }, (_, i) => i));
  return {
    ...kept,
    datasets: kept.datasets.map((d) => {
      const { formula: _f, formulaError: _e, ...rest } = d;
      void _f; void _e;
      return { ...rest, varType: d.varType ?? "continuous" };
    }),
  };
}

/** Join `other` to `first` on an ID column of each. */
export function joinTables(first: DataTableModel, firstName: string, other: MergeInput,
  key: string, otherKey: string, keep: "all" | "matches"): MergeOutcome {
  if (other.problem) return { error: `Could not merge: ${other.problem}.` };
  const t = base(first);
  const kc = t.datasets.findIndex((d) => d.name === key);
  if (kc < 0) return { error: `Choose the ID column of “${firstName}”.` };
  const oc = other.columns.findIndex((c) => c.name === otherKey);
  if (oc < 0) return { error: `Choose the ID column of “${other.name}”.` };
  const ids = columnValues(t, kc);
  const otherIds = other.columns[oc].values;
  const rule = keyRule(ids, otherIds);
  // the other table: one row per ID, or stop
  const at = new Map<string, number[]>();
  otherIds.forEach((v, r) => {
    const k = keyOf(v, rule);
    if (k === null) return;
    at.set(k, [...(at.get(k) ?? []), r]);
  });
  const dups = [...at.values()].filter((rows) => rows.length > 1);
  if (dups.length) {
    const say = dups.slice(0, 3).map((rows) => `“${otherIds[rows[0]].trim()}” is on rows ${list(rows)}`);
    return { error: `Could not merge: in “${other.name}”, ${say.join("; ")}${dups.length > 3 ? `; and ${dups.length - 3} more IDs repeat` : ""}. `
      + `Each ID must be on one row of the table merged in, or the merge cannot tell which row belongs. `
      + `Combine or remove the repeated rows in “${other.name}”, then the merge runs again.` };
  }
  const report: JoinReport = { rule, rows: ids.length, out: 0, matched: 0, unmatched: [], blank: [], unused: [],
    repeated: [], renamed: [] };
  const match: (number | null)[] = ids.map((v, r) => {
    const k = keyOf(v, rule);
    if (k === null) { report.blank.push(r); return null; }
    const hit = at.get(k)?.[0];
    if (hit === undefined) { report.unmatched.push({ row: r, id: v.trim() }); return null; }
    report.matched++;
    return hit;
  });
  const seen = new Map<string, number[]>();
  ids.forEach((v, r) => {
    const k = keyOf(v, rule);
    if (k !== null) seen.set(k, [...(seen.get(k) ?? []), r]);
  });
  report.repeated = [...seen.values()].filter((rows) => rows.length > 1).map((rows) => ({ id: ids[rows[0]].trim(), rows }));
  otherIds.forEach((v, r) => {
    const k = keyOf(v, rule);
    if (k !== null && !seen.has(k)) report.unused.push({ row: r, id: v.trim() });
  });
  const rows = keep === "all" ? ids.map((_, r) => r) : ids.map((_, r) => r).filter((r) => match[r] !== null);
  const kept = keep === "all" ? t : pickRows(t, rows);
  const taken = new Set(t.datasets.map((d) => d.name));
  const added = other.columns.flatMap((c, i) => {
    if (i === oc) return [];
    let name = c.name;
    if (taken.has(name)) {
      name = `${c.name} (${other.name})`;
      for (let k = 2; taken.has(name); k++) name = `${c.name} (${other.name} ${k})`;
      report.renamed.push([c.name, name]);
    }
    taken.add(name);
    const values = rows.map((r) => (match[r] === null ? "" : c.values[match[r]!] ?? ""));
    const excluded: Record<number, string> = {};
    rows.forEach((r, i2) => {
      const m = match[r];
      if (m !== null && c.excluded && m in c.excluded) excluded[i2] = c.excluded[m];
    });
    return [column(name, values, c.varType, excluded)];
  });
  report.out = rows.length;
  if (!rows.length) {
    return { report, error: `No ID of “${firstName}” is in “${other.name}”, so keeping only the matches leaves no rows.` };
  }
  return { report, table: { ...kept, datasets: [...kept.datasets, ...added] } };
}

/** Append the rows of tables with the same columns (matched by name),
 *  with an optional column naming the table each row came from. */
export function appendTables(first: DataTableModel, firstName: string, others: MergeInput[],
  sourceColumn: string): MergeOutcome {
  const t = base(first);
  const names = t.datasets.map((d) => d.name);
  const src = sourceColumn.trim();
  if (src && names.includes(src)) {
    return { error: `“${firstName}” already has a column “${src}”: name the new column something else.` };
  }
  const blocks: { name: string; cols: MergeInput["columns"]; n: number }[] = [];
  for (const o of others) {
    if (o.problem) return { error: `Could not append: ${o.problem}.` };
    const missing = names.filter((n) => !o.columns.some((c) => c.name === n));
    const extra = o.columns.filter((c) => !names.includes(c.name)).map((c) => c.name);
    if (missing.length || extra.length) {
      const say = [
        ...(missing.length ? [`it has no column ${missing.map((n) => `“${n}”`).join(", ")}`] : []),
        ...(extra.length ? [`its column${extra.length === 1 ? "" : "s"} ${extra.map((n) => `“${n}”`).join(", ")} ${extra.length === 1 ? "is" : "are"} not in “${firstName}”`] : []),
      ];
      return { error: `Could not append “${o.name}”: ${say.join(", and ")}. Rows go under columns of the same name, so the tables need the same columns.` };
    }
    const cols = names.map((n) => o.columns.find((c) => c.name === n)!);
    const clash = cols.find((c, i) => c.varType !== (t.datasets[i].varType ?? "continuous"));
    if (clash) {
      return { error: `Could not append “${o.name}”: “${clash.name}” holds ${clash.varType === "categorical" ? "text" : "numbers"} there `
        + `but ${clash.varType === "categorical" ? "numbers" : "text"} in “${firstName}”. Make the column the same kind in both.` };
    }
    blocks.push({ name: o.name, cols, n: Math.max(0, ...cols.map((c) => c.values.length)) });
  }
  const n0 = t.x.length;
  const total = n0 + blocks.reduce((a, b) => a + b.n, 0);
  const datasets: DataColumn[] = t.datasets.map((d, i) => {
    const excluded: Record<number, string> = {};
    for (const k of d.excluded ?? []) {
      const [r, s] = k.split(":").map(Number);
      if (s === 0) excluded[r] = d.exclusionReasons?.[k] ?? "";
    }
    const values = columnValues(t, i);
    let off = n0;
    for (const b of blocks) {
      const c = b.cols[i];
      for (let r = 0; r < b.n; r++) values.push(c.values[r] ?? "");
      for (const [r, why] of Object.entries(c.excluded ?? {})) excluded[off + Number(r)] = why;
      off += b.n;
    }
    return { ...column(d.name, values, d.varType ?? "continuous", excluded) };
  });
  if (src) {
    const values = [...Array(n0).fill(firstName), ...blocks.flatMap((b) => Array(b.n).fill(b.name))];
    datasets.unshift(column(src, values, "categorical"));
  }
  const rowTitles = [...t.rowTitles, ...Array(total - n0).fill("")];
  const { xExcluded: _x, ...rest } = t;
  void _x;
  return {
    table: { ...rest, x: Array(total).fill(""), rowTitles, datasets },
    appended: [{ name: firstName, rows: n0 }, ...blocks.map((b) => ({ name: b.name, rows: b.n }))],
  };
}

// ------------------------------------------------------------ the analysis' options

/** Analysis id of the merge (stored in results sheets: never rename). */
export const ANALYSIS_MV_MERGE = "mv_merge";

export interface MergeOptions {
  mode: "join" | "append";
  /** Sheet ids of the tables merged in (join: the first one). */
  with: string[];
  /** ID column of this table and of the table merged in (names). */
  key: string;
  otherKey: string;
  /** Join: every row of this table, or only rows whose ID both have. */
  keep: "all" | "matches";
  /** Append: name of a column naming each row's table ("" = none). */
  sourceColumn: string;
  /** Kept equal to the project by syncMergeInputs (below): this table's
   *  name and a copy of each table merged in, so the result is a pure
   *  function of the table and these options, and files carry what was
   *  merged. */
  firstName: string;
  inputs: MergeInput[];
}

export function defaultMergeOptions(t?: DataTableModel): MergeOptions {
  const key = t?.datasets.find((d) => d.varType === "categorical")?.name ?? t?.datasets[0]?.name ?? "";
  return { mode: "join", with: [], key, otherKey: "", keep: "all", sourceColumn: "", firstName: "", inputs: [] };
}

export function normalizeMergeOptions(raw: unknown, t?: DataTableModel): MergeOptions {
  const d = defaultMergeOptions(t);
  const r = raw && typeof raw === "object" ? raw as Partial<MergeOptions> : {};
  const str = (v: unknown, f: string) => (typeof v === "string" ? v : f);
  return {
    mode: r.mode === "append" ? "append" : "join",
    with: Array.isArray(r.with) ? r.with.filter((x): x is string => typeof x === "string") : [],
    key: str(r.key, d.key),
    otherKey: str(r.otherKey, ""),
    keep: r.keep === "matches" ? "matches" : "all",
    sourceColumn: str(r.sourceColumn, ""),
    firstName: str(r.firstName, ""),
    inputs: Array.isArray(r.inputs) ? r.inputs.filter((x): x is MergeInput => !!x && typeof x === "object"
      && typeof (x as MergeInput).id === "string" && Array.isArray((x as MergeInput).columns)) : [],
  };
}

/** What the merge makes from its table and options. */
export function mergeOutcome(t: DataTableModel, o: MergeOptions): MergeOutcome {
  const first = o.firstName || "this table";
  const inputs = o.with.map((id) => o.inputs.find((x) => x.id === id)
    ?? { id, name: "the table", columns: [], problem: "the table merged in has not been read yet" });
  if (o.mode === "append") {
    if (!inputs.length) return { error: "Choose the tables whose rows to append." };
    return appendTables(t, first, inputs, o.sourceColumn);
  }
  if (!inputs.length) return { error: "Choose the table to merge in." };
  return joinTables(t, first, inputs[0], o.key, o.otherKey, o.keep);
}

/** Tables that can be merged into `sourceId`: multiple-variables tables
 *  other than it and not computed from it (that would loop). */
export function mergeCandidates(p: Project, sourceId: string): DataSheet[] {
  return p.sheets.filter((s): s is DataSheet => s.kind === "data" && s.id !== sourceId
    && s.table.type === "multivariable" && !chainOf(p, s.id).some((c) => c.data.id === sourceId));
}

/** The inputs of a merge on `sourceId` that reads the tables `ids`. */
export function inputsFor(p: Project, sourceId: string, ids: string[], earlier: MergeInput[] = []): MergeInput[] {
  return ids.map((id) => {
    const s = p.sheets.find((x) => x.id === id);
    const was = earlier.find((x) => x.id === id)?.name ?? "the table merged in";
    if (!s || s.kind !== "data") return { id, name: was, columns: [], problem: `“${was}” is no longer in the project` };
    if (id === sourceId || chainOf(p, id).some((c) => c.data.id === sourceId)) {
      return { id, name: s.name, columns: [], problem: `“${s.name}” is computed from this table, so it cannot be merged into it` };
    }
    return mergeInput(id, s.name, s.table);
  });
}

/** The ID column of `cols` that goes with `key`: the same name, else the
 *  first text column, else the first. */
function pairedKey(key: string, cols: MergeInput["columns"]): string {
  return cols.find((c) => c.name === key)?.name ?? cols.find((c) => c.varType === "categorical")?.name
    ?? cols[0]?.name ?? "";
}

/** Options reading the tables `ids` (a new choice in the form): their
 *  copies, and the other table's ID column paired with this one's. */
export function withTables(p: Project, sourceId: string, o: MergeOptions, ids: string[]): MergeOptions {
  const inputs = inputsFor(p, sourceId, ids, o.inputs);
  const first = inputs[0];
  const otherKey = o.mode === "join" && first && !first.columns.some((c) => c.name === o.otherKey)
    ? pairedKey(o.key, first.columns) : o.otherKey;
  const src = p.sheets.find((s) => s.id === sourceId);
  return { ...o, with: ids, inputs, otherKey, firstName: src?.name ?? o.firstName };
}

/** Keep every merge's copies of its inputs (and its table's name) equal
 *  to the project. Run by the derived-table sync after every change, so a
 *  merged table follows edits to either table. */
export function syncMergeInputs(p: Project): Project {
  let changed = false;
  const sheets = p.sheets.map((s): Sheet => {
    if (s.kind !== "results" || s.analysis !== ANALYSIS_MV_MERGE || s.frozen) return s;
    const src = p.sheets.find((x) => x.id === s.parentId);
    if (!src || src.kind !== "data") return s;
    const o = normalizeMergeOptions(s.options, src.table);
    const inputs = inputsFor(p, src.id, o.with, o.inputs);
    if (o.firstName === src.name && JSON.stringify(inputs) === JSON.stringify(o.inputs)) return s;
    changed = true;
    return { ...s, options: { ...(s.options as object), firstName: src.name, inputs } };
  });
  return changed ? { ...p, sheets } : p;
}
