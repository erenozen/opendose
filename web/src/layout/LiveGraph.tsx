import { memo, Suspense, useMemo } from "react";
import { useProject } from "../app/context";
import { useAnalysisResult } from "../app/useAnalysisResult";
import { findSheet } from "../project/ops";
import { emptyTable, withExclusionsBlanked } from "../project/table";
import { analysisTable } from "../project/leftOut";
import type { DataSheet, DataTableModel, GraphSheet, ResultsSheet } from "../project/types";
import { graphDef, tableDef } from "../sheets/registry";
import { readFormat } from "../graph";
import { withYUnitTitle } from "../project/units";
import { pinIndex, withPinnedColors } from "../graph/nameColors";
import { useGraphDataSets } from "../graph/useGraphDataSets";
import { alsoPlotted } from "../graph/dataSets";
import { withEmbedCells } from "../graph/embed";
import { withoutXError } from "../project/xError";

/**
 * A graph sheet drawn by its own plot panel (looked up in the sheets
 * registry, exactly as the workbench does), with its results computed if
 * nobody has yet. Used by layout placeholders and by batch export, which
 * size the surrounding box; the panel's `.plot` fills it. Memoised: a
 * layout re-render (selection, another item's edit) does not redraw it.
 */
export default memo(LiveGraph);

/** Stands in for a missing table (nothing is drawn then). */
const EMPTY = emptyTable("xy");

function LiveGraph({ graph }: { graph: GraphSheet }) {
  const { project } = useProject();
  const data = findSheet(project, graph.parentId) as DataSheet | undefined;
  const res = findSheet(project, graph.resultsId) as ResultsSheet | undefined;
  const live = useAnalysisResult(
    !graph.frozen && res?.kind === "results" ? res : null,
    data?.kind === "data" ? data.table : null);
  const snap = graph.frozen ? graph.snapshot : undefined;
  // values left out of the bound analysis only (P-68) are not drawn
  const leftOut = res?.kind === "results" ? res.leftOut : undefined;
  const table: DataTableModel | null = useMemo(() => ((snap ? withoutXError(snap.table) : null)
    ?? (data?.kind === "data" ? withExclusionsBlanked(analysisTable(data.table, leftOut)) : null)),
  [snap, data, leftOut]);
  const kind = data?.kind === "data" ? graphDef(data.table.type, graph.graphType) : undefined;
  const options = snap ? snap.options : live.options;
  // data sets of other tables drawn after its own (P-133)
  const sets = useGraphDataSets(graph, kind, { table: table ?? EMPTY, result: snap ? snap.result : live.result,
    options, name: data?.name ?? "" });
  const result = sets.result;
  // Layouts and batch export draw the graph as formatted (read-only), with
  // the colours pinned to group names (graph/nameColors.ts, P-56).
  const pins = useMemo(() => pinIndex(project.groupColors), [project.groupColors]);
  const ownDatasets = kind?.formatDatasets;
  const { compose, names: allNames } = sets;
  const base = useMemo(() => compose(readFormat(graph.settings)), [graph.settings, compose]);
  const format = useMemo(() => {
    if (!pins.size || !table) return base;
    const names = allNames
      ?? (ownDatasets ? ownDatasets(table, graph, options) : table.datasets.map((d) => d.name));
    return withPinnedColors(base, names, pins);
  }, [base, graph, pins, table, ownDatasets, options, allNames]);
  // an embedded data / results table gets its cells here (graph/embed.ts)
  const formatEmbed = useMemo(() => withEmbedCells(format, table, result), [format, table, result]);
  if (!data || data.kind !== "data" || !table) {
    return <div className="plot empty-hint">This graph&apos;s data table is missing.</div>;
  }
  const Plot = kind?.PlotPanel ?? tableDef(data.table.type).PlotPanel;
  const auto = withYUnitTitle(kind ? kind.autoTitles(table, options) : { x: "", y: "" }, table);
  const titles = {
    x: graph.settings.titles.x.trim() || auto.x,
    y: graph.settings.titles.y.trim() || auto.y,
  };
  if (!Plot) return <div className="plot empty-hint">No plot for this graph type.</div>;
  return (
    <Suspense fallback={<div className="plot-pending" aria-busy="true" />}>
      <Plot graph={graph} table={table} options={options} result={result}
        titles={titles} scheme={graph.settings.scheme} format={formatEmbed}
        also={alsoPlotted(sets.status.filter((d) => d.reason === null))} />
    </Suspense>
  );
}
