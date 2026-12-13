// Data sets of other tables drawn on one graph (P-133). A graph keeps its
// own table and results (`parentId`, `resultsId`) as data set 0..n-1, and
// `dataSets` lists results sheets of other tables whose points and fits it
// draws too, each at its own X values. Pure: the React side
// (useGraphDataSets.ts) reads the results and the graph kind's X space.
import { normalizeFormat, type DatasetFormat, type GraphFormat } from "./format.ts";
import type {
  DataSheet, GraphDataSet, GraphSheet, Project, ResultsSheet, Sheet,
} from "../project/types.ts";

/** Where a result's points and curve sit on X: two results share a graph
 *  only when their keys are equal. `label` says it in words, for the
 *  reason a table is refused. */
export interface XSpace { key: string; label: string }

/** What a graph kind says about one table and its results: its X space,
 *  or why it cannot be drawn (no fit yet, a failed fit). */
export type SpaceAnswer = XSpace | { refused: string };

/** The data sets one entry of `dataSets` adds: positions `start` to
 *  `start + count - 1` of the drawn result (and of Format graph). */
export interface DataSetSlice { resultsId: string; start: number; count: number }

/** A result as the XY plots draw it: one entry per data set. */
export interface DrawnResult { datasets: { name: string }[] }

export type MergedResult<R extends DrawnResult> = R & { dataSetSlices: DataSetSlice[] };

const isObj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);

/** `dataSets` as read from a file: entries without both ids, and repeats
 *  of a results sheet, are dropped. Absent (not []) when none remain, so
 *  files from before save back unchanged. */
export function parseGraphDataSets(raw: unknown): GraphDataSet[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: GraphDataSet[] = [];
  const seen = new Set<string>();
  for (const v of raw) {
    if (!isObj(v) || typeof v.tableId !== "string" || typeof v.resultsId !== "string") continue;
    if (!v.tableId || !v.resultsId || seen.has(v.resultsId)) continue;
    seen.add(v.resultsId);
    const datasets = normalizeFormat({ datasets: v.datasets }).datasets;
    out.push({ tableId: v.tableId, resultsId: v.resultsId, ...(datasets ? { datasets } : {}) });
  }
  return out.length ? out : undefined;
}

/** The graph with `sets` as its other data sets (the key removed when
 *  there are none). */
export function withDataSets(g: GraphSheet, sets: GraphDataSet[]): GraphSheet {
  if (sets.length) return { ...g, dataSets: sets };
  const { dataSets: _old, ...rest } = g;
  void _old;
  return rest;
}

/** An entry is whole when its table exists and its results sheet is one
 *  of that table's. */
function linked(byId: Map<string, Sheet>, d: GraphDataSet): boolean {
  const t = byId.get(d.tableId);
  const r = byId.get(d.resultsId);
  return t?.kind === "data" && r?.kind === "results" && r.parentId === d.tableId;
}

/** Every graph's `dataSets` without the entries whose table or results
 *  sheet is gone (a delete, a file with dangling links). Graphs that lose
 *  none are the same objects. */
export function pruneDataSets(p: Project): Project {
  const byId = new Map(p.sheets.map((s) => [s.id, s]));
  let changed = false;
  const sheets = p.sheets.map((s) => {
    if (s.kind !== "graph" || !s.dataSets) return s;
    const kept = s.dataSets.filter((d) => linked(byId, d));
    if (kept.length === s.dataSets.length) return s;
    changed = true;
    return withDataSets(s, kept);
  });
  return changed ? { ...p, sheets } : p;
}

/** The data sets an edit took off graphs (for the message after a
 *  delete): the graph's name and the table's, as they were before. */
export function droppedDataSets(before: Project, after: Project):
  { graph: string; table: string }[] {
  const was = new Map(before.sheets.map((s) => [s.id, s]));
  const now = new Map(after.sheets.map((s) => [s.id, s]));
  const out: { graph: string; table: string }[] = [];
  for (const s of before.sheets) {
    if (s.kind !== "graph" || !s.dataSets) continue;
    const g = now.get(s.id);
    if (g?.kind !== "graph") continue; // the graph itself went
    const kept = new Set((g.dataSets ?? []).map((d) => d.resultsId));
    for (const d of s.dataSets) {
      if (!kept.has(d.resultsId)) out.push({ graph: s.name, table: was.get(d.tableId)?.name ?? "" });
    }
  }
  return out;
}

/** Ids rewritten (a merge or a copy gives sheets new ids); entries whose
 *  sheets have no new id are dropped. */
export function remapDataSets(sets: GraphDataSet[] | undefined,
  map: (id: string) => string | undefined): GraphDataSet[] | undefined {
  if (!sets) return undefined;
  const out: GraphDataSet[] = [];
  for (const d of sets) {
    const tableId = map(d.tableId);
    const resultsId = map(d.resultsId);
    if (tableId && resultsId) out.push({ ...d, tableId, resultsId });
  }
  return out.length ? out : undefined;
}

/** "an XY", "a Column": the article for a table type's label. */
export function withArticle(label: string): string {
  return `${/^(XY|[AEIOU])/i.test(label) ? "an" : "a"} ${label}`;
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** One table that could add its data sets to a graph, or the reason it
 *  cannot. `resultsId` is null when the reason is about the table. */
export interface DataSetCandidate {
  tableId: string;
  tableName: string;
  resultsId: string | null;
  resultsName: string;
  reason: string | null;
}

export interface CandidateRules {
  /** The graph's table type ("xy") and its label ("XY"). */
  tableType: string;
  tableLabel: string;
  /** Labels of the other table types, for the reason. */
  typeLabel: (type: string) => string;
  /** The analysis the graph draws, and what to call it ("curve fit"). */
  analysis: string;
  analysisNoun: string;
  /** The graph's own X space. */
  space: XSpace;
  /** The X space of another table's results sheet (its options read
   *  as the analysis reads them). */
  spaceOf: (data: DataSheet, res: ResultsSheet) => SpaceAnswer;
}

/** Every other data table of the project, in navigator order: its
 *  results sheets of the graph's analysis that can be drawn here, and a
 *  reason for each table or results sheet that cannot. Nothing is
 *  guessed: a table of another type, without that analysis, or whose X
 *  is in another unit or scale is refused, saying why. */
export function dataSetCandidates(p: Project, graph: GraphSheet, rules: CandidateRules):
  DataSetCandidate[] {
  const out: DataSetCandidate[] = [];
  for (const data of p.sheets) {
    if (data.kind !== "data" || data.id === graph.parentId) continue;
    const base = { tableId: data.id, tableName: data.name, resultsId: null, resultsName: "" };
    if (data.table.type !== rules.tableType) {
      const other = rules.typeLabel(data.table.type);
      out.push({ ...base, reason: `${capital(withArticle(other))} table: this graph draws ${rules.tableLabel} tables.` });
      continue;
    }
    const fits = p.sheets.filter((s): s is ResultsSheet => s.kind === "results"
      && s.parentId === data.id && s.analysis === rules.analysis);
    if (!fits.length) {
      out.push({ ...base, reason: `No ${rules.analysisNoun} yet: add one from Analyze to draw it here.` });
      continue;
    }
    for (const r of fits) {
      const sp = rules.spaceOf(data, r);
      const reason = "refused" in sp ? sp.refused
        : sp.key === rules.space.key ? null
          : `Its X is ${sp.label}; this graph's X is ${rules.space.label}.`;
      out.push({ ...base, resultsId: r.id, resultsName: r.name, reason });
    }
  }
  return out;
}

/** The graph's result with the other tables' data sets after its own.
 *  A data set name that two tables share gets its table's name in front
 *  ("Assay 2: Drug A") on every table that has it, so the legend tells
 *  them apart; unique names stay as entered. */
export function mergeDataSets<R extends DrawnResult>(primary: R, primaryTable: string,
  extras: { resultsId: string; tableName: string; result: DrawnResult }[]): MergedResult<R> {
  const groups = [{ table: primaryTable, sets: primary.datasets },
    ...extras.map((e) => ({ table: e.tableName, sets: e.result.datasets }))];
  const count = new Map<string, number>();
  for (const g of groups) for (const d of g.sets) count.set(d.name, (count.get(d.name) ?? 0) + 1);
  const named = (table: string, sets: { name: string }[]) =>
    sets.map((d) => ((count.get(d.name) ?? 0) > 1 ? { ...d, name: `${table}: ${d.name}` } : d));
  const slices: DataSetSlice[] = [];
  let start = primary.datasets.length;
  for (const e of extras) {
    slices.push({ resultsId: e.resultsId, start, count: e.result.datasets.length });
    start += e.result.datasets.length;
  }
  return {
    ...primary,
    datasets: groups.flatMap((g) => named(g.table, g.sets)),
    dataSetSlices: slices,
  } as MergedResult<R>;
}

/** Slices of a drawn result (none on a graph of one table). */
export function slicesOf(result: unknown): DataSetSlice[] {
  const s = isObj(result) ? result.dataSetSlices : undefined;
  return Array.isArray(s) ? s as DataSetSlice[] : [];
}

/** Format graph's view of a graph with other data sets: each entry's
 *  styles at the positions its data sets are drawn. */
export function composeFormat(format: GraphFormat, sets: GraphDataSet[] | undefined,
  slices: DataSetSlice[]): GraphFormat {
  if (!slices.length || !sets) return format;
  const datasets: Record<string, DatasetFormat> = { ...(format.datasets ?? {}) };
  for (const sl of slices) {
    for (let k = 0; k < sl.count; k++) delete datasets[String(sl.start + k)];
    const own = sets.find((d) => d.resultsId === sl.resultsId)?.datasets ?? {};
    for (const [k, v] of Object.entries(own)) {
      if (Number(k) < sl.count) datasets[String(sl.start + Number(k))] = v;
    }
  }
  const { datasets: _old, ...rest } = format;
  void _old;
  return Object.keys(datasets).length ? { ...rest, datasets } : rest;
}

/** The inverse of composeFormat: the graph's own format, and each drawn
 *  entry's styles back by its table's data set index. Entries not drawn
 *  now keep theirs. */
export function splitFormat(format: GraphFormat, sets: GraphDataSet[] | undefined,
  slices: DataSetSlice[]): { format: GraphFormat; dataSets: GraphDataSet[] | undefined } {
  if (!slices.length || !sets) return { format, dataSets: sets };
  const own: Record<string, DatasetFormat> = {};
  const per = new Map<string, Record<string, DatasetFormat>>(slices.map((s) => [s.resultsId, {}]));
  for (const [k, v] of Object.entries(format.datasets ?? {})) {
    const i = Number(k);
    const sl = slices.find((s) => i >= s.start && i < s.start + s.count);
    if (sl) per.get(sl.resultsId)![String(i - sl.start)] = v;
    else own[k] = v;
  }
  const { datasets: _old, ...rest } = format;
  void _old;
  const out: GraphFormat = Object.keys(own).length ? { ...rest, datasets: own } : rest;
  const dataSets = sets.map((d) => {
    const mine = per.get(d.resultsId);
    if (!mine) return d;
    const { datasets: _old, ...rest } = d;
    void _old;
    return Object.keys(mine).length ? { ...rest, datasets: mine } : rest;
  });
  return { format: out, dataSets };
}

/** What a frozen graph drew from other tables: one entry per slice of
 *  the merged result it stored when it was frozen, with that slice's data
 *  sets as drawn, named from the project's sheets ("" when its results
 *  sheet or table is no longer in the project). */
export function frozenSlices(p: Project, graph: GraphSheet):
  { resultsId: string; tableName: string; resultsName: string; datasets: { name: string }[] }[] {
  if (!graph.frozen) return [];
  const result = graph.snapshot?.result;
  const all = isObj(result) && Array.isArray(result.datasets) ? result.datasets as { name: string }[] : [];
  const byId = new Map(p.sheets.map((s) => [s.id, s]));
  return slicesOf(result).map((sl) => {
    const res = byId.get(sl.resultsId);
    const data = res?.kind === "results" ? byId.get(res.parentId) : undefined;
    const named = res?.kind === "results" && data?.kind === "data";
    return { resultsId: sl.resultsId, tableName: named ? data.name : "", resultsName: named ? res.name : "",
      datasets: all.slice(sl.start, sl.start + sl.count) };
  });
}

/** The figure legend's sentence for the data sets drawn from other
 *  tables (after the graph's own n and test, which are its table's), or
 *  "" when there are none. A frozen graph's table that is no longer in
 *  the project is named by its data sets. */
export function alsoPlotted(drawn: { tableName: string; resultsName: string; n?: string | null;
  datasets?: string[] }[]): string {
  if (!drawn.length) return "";
  const each = drawn.map((d) => (d.tableName
    ? `“${d.tableName}” (“${d.resultsName}”${d.n ? `; ${d.n}` : ""})`
    : `${(d.datasets ?? []).map((n) => `“${n}”`).join(", ")} from a table no longer in this project${d.n ? ` (${d.n})` : ""}`));
  const list = each.length > 1 ? `${each.slice(0, -1).join(", ")} and ${each[each.length - 1]}` : each[0];
  return `Also plotted, each with the points and curve of its own analysis: ${list}.`;
}

const OPEN_EVENT = "opendose-data-sets";

/** "Data sets on graph…" from the command palette: the graph card of
 *  `graphId` opens the dialog. */
export function openDataSets(graphId: string): void {
  window.dispatchEvent(new CustomEvent<string>(OPEN_EVENT, { detail: graphId }));
}

export function onOpenDataSets(fn: (graphId: string) => void): () => void {
  const h = (e: Event) => fn((e as CustomEvent<string>).detail);
  window.addEventListener(OPEN_EVENT, h);
  return () => window.removeEventListener(OPEN_EVENT, h);
}
