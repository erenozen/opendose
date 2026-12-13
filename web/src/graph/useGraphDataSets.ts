// The other tables' data sets of a graph (P-133), as the graph card and
// the layout / batch-export renderer draw them: their results computed if
// nobody has yet, each checked against the graph's own X space, and the
// drawn ones appended to the graph's result. A graph without `dataSets`
// gets its own result and format back untouched (the same objects).
import { useCallback, useEffect, useMemo, useReducer } from "react";
import { resolveOptions, resultKey, sheetRunner } from "../app/analysis";
import { useProject } from "../app/context";
import { analysisTable } from "../project/leftOut";
import { withExclusionsBlanked } from "../project/table";
import { xyDrawnN, xyN } from "../sheets/xy/fitLegend";
import { findSheet } from "../project/ops";
import type {
  DataSheet, DataTableModel, GraphDataSet, GraphSheet, Project, ResultsSheet, TableType,
} from "../project/types";
import { analysisDef, tableDef } from "../sheets/registry";
import type { GraphKindDef } from "../sheets/types";
import {
  composeFormat, frozenSlices, mergeDataSets, withArticle, slicesOf, splitFormat, type DataSetSlice,
  type DrawnResult,
} from "./dataSets";
import type { GraphFormat } from "./format";

/** One entry of `dataSets` and what became of it. `reason` is null when
 *  it is drawn, "" while its result is computed. */
export interface DataSetStatus {
  entry: GraphDataSet;
  tableName: string;
  resultsName: string;
  reason: string | null;
  /** n as the figure legend states it ("n = 2 replicates per X value"). */
  n: string | null;
  /** The data sets as drawn, for a frozen graph's table that is gone. */
  datasets?: string[];
}

export interface Source {
  entry: GraphDataSet;
  data: DataSheet;
  res: ResultsSheet;
  table: DataTableModel;
  options: unknown;
  key: string;
  run: ReturnType<typeof sheetRunner> | null;
}

/** What a graph kind's analysis is called in a sentence ("curve fit"). */
export function analysisNoun(type: TableType, analysis: string | null): string {
  const short = analysis ? analysisDef(type, analysis)?.short ?? analysis : "analysis";
  return short.charAt(0).toLowerCase() + short.slice(1);
}

export type Own = { table: DataTableModel; result: unknown; options: unknown; name: string };

/** The graph's other data sets with their tables and options as their
 *  analyses read them (null where a sheet is missing). */
export function dataSetSources(project: Project, sets: GraphDataSet[] | undefined): (Source | null)[] {
  return (sets ?? []).map((entry): Source | null => {
    const data = findSheet(project, entry.tableId);
    const res = findSheet(project, entry.resultsId);
    if (data?.kind !== "data" || res?.kind !== "results") return null;
    const table = analysisTable(data.table, res.leftOut);
    const def = analysisDef(table.type, res.analysis);
    const options = resolveOptions(def, res.options, table, project.prefs);
    return { entry, data, res, table, options, key: resultKey(res.analysis, options, table),
      run: def ? sheetRunner(def, table, options) : null };
  });
}

/** Which sources are drawn (each checked against the graph's own X
 *  space) and the graph's result with theirs after its own. */
export function drawDataSets(kind: GraphKindDef, own: Own, sets: GraphDataSet[],
  sources: (Source | null)[], resultOf: (res: ResultsSheet) => unknown):
  { status: DataSetStatus[]; result: unknown } {
  const space = kind.dataSetSpace!;
  const type = own.table.type;
  const noun = analysisNoun(type, kind.analysis);
  const mine = space(own.table, own.options, own.result);
  const status: DataSetStatus[] = [];
  const extras: { resultsId: string; tableName: string; result: DrawnResult }[] = [];
  sources.forEach((s, i) => {
    const entry = sets[i];
    if (!s) {
      status.push({ entry, tableName: "", resultsName: "", reason: "Its table or results sheet is missing.", n: null });
      return;
    }
    const result = s.res.frozen ? s.res.cached ?? null : resultOf(s.res) ?? null;
    let reason: string | null = null;
    if (s.data.table.type !== type) {
      reason = `It is ${withArticle(tableDef(s.data.table.type).label)} table now: this graph draws ${tableDef(type).label} tables.`;
    } else if (s.res.analysis !== kind.analysis) {
      reason = `“${s.res.name}” is no longer a ${noun}.`;
    } else if (result === null) {
      reason = "";
    } else if ("refused" in mine) {
      reason = `This graph's own data cannot share its X: ${mine.refused.charAt(0).toLowerCase()}${mine.refused.slice(1)}`;
    } else {
      const sp = space(s.table, s.options, result);
      reason = "refused" in sp ? sp.refused
        : sp.key === mine.key ? null : `Its X is ${sp.label}; this graph's X is ${mine.label}.`;
    }
    status.push({ entry, tableName: s.data.name, resultsName: s.res.name, reason,
      n: s.table.type === "xy" ? xyN(withExclusionsBlanked(s.table)) : null });
    if (reason === null) {
      extras.push({ resultsId: s.res.id, tableName: s.data.name, result: result as DrawnResult });
    }
  });
  const base = own.result as (DrawnResult & { error?: unknown }) | null;
  const result = base && !base.error && Array.isArray(base.datasets) && extras.length
    ? mergeDataSets(base, own.name, extras) : own.result;
  return { status, result };
}

/** A frozen graph's other data sets, as drawn when it was frozen: n is
 *  counted from the stored points, since the snapshot keeps no other
 *  table (an edit to one since does not reach the legend). */
export function frozenDataSetStatus(project: Project, graph: GraphSheet): DataSetStatus[] {
  return frozenSlices(project, graph).map((s) => ({
    entry: graph.dataSets?.find((d) => d.resultsId === s.resultsId) ?? { tableId: "", resultsId: s.resultsId },
    tableName: s.tableName, resultsName: s.resultsName, reason: null, n: xyDrawnN(s.datasets),
    datasets: s.datasets.map((d) => d.name),
  }));
}

/** The other tables' data sets a graph draws, frozen or not, outside
 *  React (layout source data, the statistics table). */
export function graphDataSetStatus(project: Project, graph: GraphSheet, kind: GraphKindDef | undefined,
  own: Own, resultOf: (res: ResultsSheet) => unknown): DataSetStatus[] {
  if (graph.frozen) return frozenDataSetStatus(project, graph);
  if (!kind?.dataSetSpace || !graph.dataSets?.length) return [];
  return drawDataSets(kind, own, graph.dataSets, dataSetSources(project, graph.dataSets), resultOf).status;
}

export function useGraphDataSets(graph: GraphSheet, kind: GraphKindDef | undefined, own: Own) {
  const { project, results } = useProject();
  const sets = !graph.frozen && kind?.dataSetSpace ? graph.dataSets : undefined;
  const sources = useMemo(() => dataSetSources(project, sets), [project, sets]);

  const [version, bump] = useReducer((x: number) => x + 1, 0);
  const ids = sources.map((s) => s?.res.id ?? "").join(" ");
  useEffect(() => {
    const offs = ids.split(" ").filter(Boolean).map((id) => results.subscribe(id, bump));
    return () => offs.forEach((off) => off());
  }, [ids, results]);

  useEffect(() => {
    for (const s of sources) {
      if (!s?.run || s.res.frozen) continue;
      const id = s.res.id;
      if (results.isCurrent(id, s.key) || results.isCancelled(id, s.key)
        || results.pending(id)?.key === s.key) continue;
      results.run(id, s.key, s.run, "visible");
    }
  }, [sources, results]);

  const drawn = useMemo(() => {
    void version; // a source's result arrived
    if (!kind || !sets?.length) return null;
    return drawDataSets(kind, own, sets, sources, (res) => results.get(res.id)?.result);
  // own is spread so a new object with the same parts does not redraw
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, sources, sets, own.table, own.options, own.result, own.name, results, version]);

  const result = drawn?.result ?? own.result;
  // A frozen graph draws the result stored when it was frozen, slices and all.
  const slices: DataSetSlice[] = useMemo(() => slicesOf(result), [result]);
  const dataSets = graph.dataSets;
  const compose = useCallback((f: GraphFormat) => composeFormat(f, dataSets, slices),
    [dataSets, slices]);
  const split = useCallback((f: GraphFormat) => splitFormat(f, dataSets, slices),
    [dataSets, slices]);
  const names = useMemo(() => (slices.length
    ? (result as DrawnResult).datasets.map((d) => d.name) : null), [result, slices]);
  const frozen = useMemo(() => (graph.frozen ? frozenDataSetStatus(project, graph) : null),
    [project, graph]);
  return { result, status: frozen ?? drawn?.status ?? [], names, compose, split };
}
