// The probes the project report (useProjectReport.tsx) mounts beside a
// sheet drawn off screen: each computes one part exactly as the sheet's
// own pane does and leaves it in a ref, with the sheet it belongs to and
// the time it last changed.
import { useEffect, useMemo } from "react";
import { useAnalysisResult } from "../app/useAnalysisResult";
import { useProject } from "../app/context";
import { useChecks } from "../components/useChecks";
import { alsoPlotted } from "../graph/dataSets";
import { useGraphDataSets } from "../graph/useGraphDataSets";
import { analysisTable } from "../project/leftOut";
import { findSheet } from "../project/ops";
import { withExclusionsBlanked } from "../project/table";
import type { DataSheet, GraphSheet, ResultsSheet } from "../project/types";
import { useFamilyEquivalence } from "../report/estimation/useFamilyEquivalence";
import { legendFor } from "../report/legendFor";
import { reportPrefsOf } from "../report/prefs";
import { softwareLabel } from "../report/useReport";
import { valuesPhrase } from "../report/valuesAre";
import { analysisDef, graphDef } from "../sheets/registry";
import { checksOf, planDeviations, type Probe, type ReportCheck, type ReportOtherSet } from "./projectReport";
import { withoutXError } from "../project/xError";

/** The Checks row of a results sheet, as ResultsAnswer computes it. */
export function ChecksProbe({ sheet, probe }: { sheet: ResultsSheet; probe: React.RefObject<Probe<ReportCheck[]>> }) {
  const { project, readOnly: shared } = useProject();
  const data = findSheet(project, sheet.parentId) as DataSheet;
  const { result, options } = useAnalysisResult(sheet, data.table);
  // the pane passes the table the analysis sees
  const seen = useMemo(() => ({ ...data, table: analysisTable(data.table, sheet.leftOut) }), [data, sheet.leftOut]);
  const readOnly = !!data.frozen || !!data.derived || shared;
  const { guidance } = useChecks({ sheet, data: seen, result, options, readOnly });
  const label = analysisDef(data.table.type, sheet.analysis)?.label;
  useEffect(() => {
    if (result == null) return;
    probe.current = { value: checksOf(guidance, planDeviations(project, sheet, data, label)),
      changed: Date.now(), sheetId: sheet.id };
  }, [guidance, result, project, sheet, data, label, probe]);
  return null;
}

export interface LegendFacts { legend: string; others: ReportOtherSet[]; ready: boolean }

/** The figure legend of a graph, as its graph sheet computes it
 *  (components/FamilyWorkspace.tsx GraphCard and report/GraphLegend.tsx). */
export function LegendProbe({ graph, probe }: { graph: GraphSheet; probe: React.RefObject<Probe<LegendFacts>> }) {
  const { project } = useProject();
  const data = findSheet(project, graph.parentId) as DataSheet;
  const bound = graph.resultsId ? findSheet(project, graph.resultsId) : undefined;
  const boundRes = bound?.kind === "results" ? bound : undefined;
  const live = useAnalysisResult(!graph.frozen && boundRes ? boundRes : null, data.table);
  const snap = graph.frozen ? graph.snapshot : undefined;
  const leftOut = boundRes?.leftOut;
  const table = useMemo(() => (snap ? withoutXError(snap.table) : null) ?? withExclusionsBlanked(analysisTable(data.table, leftOut)),
    [snap, data.table, leftOut]);
  const options = snap ? snap.options : live.options;
  const result = snap ? snap.result : live.result;
  const kind = graphDef(data.table.type, graph.graphType);
  const sets = useGraphDataSets(graph, kind, { table, result, options, name: data.name });
  const equivalence = useFamilyEquivalence(graph);
  useEffect(() => {
    const drawn = sets.status.filter((d) => d.reason === null);
    const legend = legendFor({
      data, table, graph, result: graph.resultsId ? result : null, options, prefs: reportPrefsOf(project.prefs),
      software: softwareLabel(), valuesAre: valuesPhrase(project, data), equivalence, also: alsoPlotted(drawn),
    });
    const ready = (!boundRes || graph.frozen || result != null) && !sets.status.some((d) => d.reason === "");
    probe.current = { value: { legend, ready, others: sets.status.map((d) => ({
      table: d.tableName, results: d.resultsName, reason: d.reason })) }, changed: Date.now(), sheetId: graph.id };
  }, [data, table, graph, result, options, project, equivalence, sets.status, boundRes, probe]);
  return null;
}
