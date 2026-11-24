import { useMemo } from "react";
import ColumnControls from "../../components/ColumnControls";
import { extractComparisons, resultBlocks } from "../../graph";
import { graphPStyle } from "../../graph/significance";
import ColumnPlot from "../../components/ColumnPlot";
import StatsResults from "../../components/StatsResults";
import WithheldResults from "../../guide/WithheldResults";
import type { ColumnGraphType, ColumnOptionsState } from "../../types";
import type { ControlsProps, PlotProps, ResultsProps } from "../types";
import SummaryPlot from "./SummaryPlot";
import SuperPlotView from "./SuperPlotView";
import { normalizeColumnGraph } from "./graphSettings";
import { resolveSummary } from "./rankSummary";
import { legendSentence } from "../../graph/legend";
import { boxPercentileMethod } from "../../graph/boxStats";
import { useProject } from "../../app/context";

import { superPlotOn } from "../common/superplot";
import { incompleteSubjects } from "./rmPosthoc";
import LogScaleChips from "./logScaleChips";
import LongTableButton from "../common/LongTableButton";
import MakeGraphButton from "./MakeGraphButton";

/** Paired analyses read rows as subjects: their tables can be filled from
 *  a long table, paired by subject ID (P-38, "From long table…"). */
const PAIRED_TTESTS = new Set(["paired", "ratio_paired", "wilcoxon"]);
const pairsRows = (o: ColumnOptionsState) => o.analysis === "rm_anova"
  || (o.analysis === "ttest" && PAIRED_TTESTS.has(o.ttestKind));

export function ColumnAnalysisControls({ sheet, table, options, onChange, readOnly }:
  ControlsProps<ColumnOptionsState>) {
  return (
    <>
      {!readOnly && table.type === "column" && table.subcolumnFormat === "replicates" && pairsRows(options) && (
        <div className="controls long-table-controls">
          <section>
            <LongTableButton target="paired" sheet={sheet} />
          </section>
        </div>
      )}
      <ColumnControls options={options}
        datasetNames={table.datasets.map((d) => d.name)}
        summaryData={table.subcolumnFormat !== "replicates"}
        xyTable={table.type === "xy"}
        incompleteSubjects={options.analysis === "rm_anova" ? incompleteSubjects(table) : 0}
        onChange={onChange} />
    </>
  );
}

export function ColumnAnalysisResults({ sheet, table, result, options }:
  ResultsProps<ColumnOptionsState, Record<string, unknown>>) {
  if (result && "withheld" in result) return <WithheldResults result={result} />;
  return (
    <>
      {/* "SD grows with the mean: analyse on the log scale?" (logScale.ts) */}
      <LogScaleChips sheet={sheet} result={result} options={options} />
      <StatsResults result={result} options={options} yUnit={table.yUnit}
        makeGraph={(kind) => <MakeGraphButton sheet={sheet} kind={kind} />} />
    </>
  );
}

export function ColumnGraph({ graph, table, titles, scheme, result, options, format,
  onFormatChange }: PlotProps) {
  const raw = graph.settings.column;
  const cs = useMemo(() => normalizeColumnGraph(raw), [raw]);
  // Box quartiles follow the column statistics of this table (graph/boxStats.ts).
  const { project } = useProject();
  const percentile = boxPercentileMethod(graph, project.sheets, options);
  // Comparisons of the bound results (ANOVA post tests, t tests, ...) feed
  // the pairwise brackets and the compact letter display.
  const comparisons = useMemo(() => extractComparisons(result,
    table.datasets.map((d) => d.name))?.comparisons, [result, table.datasets]);
  const pStyle = graphPStyle(format);
  const results = useMemo(() => resultBlocks(result, pStyle), [result, pStyle]);
  // "Under the graph" is the figure-legend card of the graph card
  // (report/GraphLegend.tsx, open in that mode); "In the figure" draws the
  // short legend sentence into the figure itself.
  const inFigure = useMemo(() => (cs.caption === "figure"
    ? legendSentence(graph, table, result, options) || undefined : undefined),
  [cs.caption, graph, table, result, options]);
  const superOn = table.subcolumnFormat === "replicates" && superPlotOn(cs.superplot, result);
  let plot;
  if (superOn) {
    plot = (
      <SuperPlotView table={table} settings={cs.superplot} spread={cs.spread} scheme={scheme}
        yTitle={titles.y} format={format} onFormatChange={onFormatChange}
        comparisons={comparisons} results={results} caption={inFigure} />
    );
  } else if (table.subcolumnFormat !== "replicates") {
    plot = (
      <SummaryPlot table={table} graphType={graph.graphType} scheme={scheme} yTitle={titles.y}
        format={format} onFormatChange={onFormatChange} comparisons={comparisons}
        results={results} />
    );
  } else {
    plot = (
      <ColumnPlot datasets={table.datasets}
        graphType={graph.graphType as ColumnGraphType}
        scheme={scheme} yTitle={titles.y} format={format} onFormatChange={onFormatChange}
        rowTitles={table.rowTitles} comparisons={comparisons} results={results}
        summary={resolveSummary(cs.summary, options)} spread={cs.spread} points={cs.points} caption={inFigure}
        percentile={percentile} whiskers={cs.whiskers} violin={cs.violin} />
    );
  }
  return plot;
}
