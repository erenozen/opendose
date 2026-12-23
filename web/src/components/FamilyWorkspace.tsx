import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { resolveOptions } from "../app/analysis";
import { useCommands } from "../app/commands";
import { awaitingNumbers } from "../app/assayStarts";
import { useSimpleView } from "../app/simpleView";
import { isAssayTable } from "../sheets/common/compactColumns";
import { ANALYSIS_ASSAY_STDCURVE } from "../sheets/assays/stdcurve";
import { useProject } from "../app/context";
import { useAnalysisResult } from "../app/useAnalysisResult";
import { renameForOptions } from "../app/resultsName";
import {
  findSheet, updateResultsOptions, updateSheet, updateTable,
} from "../project/ops";
import { withEmbedCells, withoutEmbedCells } from "../graph/embed";
import { withExclusionsBlanked } from "../project/table";
import { excludedValues } from "../project/exclusions";
import { analysisTable } from "../project/leftOut";
import type {
  DataSheet, DataTableModel, GraphSheet, Project, ProjectPrefs, ResultsSheet, Sheet,
} from "../project/types";
import { analysisDef, graphDef, tableDef } from "../sheets/registry";
import PlaceholderPanel from "../sheets/common/PlaceholderPanel";
import OriginNote from "../sheets/manipulate/OriginNote";
import ResultsExport from "../sheets/common/ResultsExport";
import { useLocalizedNumbers } from "../sheets/common/localizedNumbers";
import { withYUnitTitle } from "../project/units";
import type { AnalysisDef, AsideProps, TableEdit } from "../sheets/types";
import type { SchemeId } from "../lib/palette";
import { fileStem } from "../export/settings";
import { isDefaultFormat, readFormat, type GraphFormat } from "../graph";
import { useFormatDialogs } from "../graph/useFormatDialogs";
import PlotPicker from "../graph/PlotPicker";
import { commitPick, pickLabel, pickText } from "../graph/pick";
import FigurePanel from "../graph/FigurePanel";
import { useGraphDataSets } from "../graph/useGraphDataSets";
import { alsoPlotted, onOpenDataSets, withDataSets } from "../graph/dataSets";
import { DataSetsDialog, DataSetsList } from "../graph/DataSetsDialog";

import ColumnSplitter from "./ColumnSplitter";
import { keyFacts } from "./answer/keyFacts";
import ExportPanel from "./ExportPanel";
import AssayStarts from "./AssayStarts";
import { MaybeFold } from "./Fold";
import GraphSettings from "./GraphSettings";
import { GenericMethodsText } from "./MethodsText";
import HSplitter from "./HSplitter";
import { SnowflakeIcon } from "./SheetIcon";
import { AnalysisBusy, EngineBootBanner } from "./EngineStatus";
import { PaneBoundary } from "./ErrorBoundary";
import { useGuideOptional } from "../guide/context";
import { FirstRunBanner } from "../guide/FirstRun";
import { Button, NumberRefs } from "./ui";
import { resolveInfoRefs } from "../project/infoRefs";
import EntryGuide from "../guide/EntryGuide";
import { DifferNote } from "../guide/ResultsGuide";
import EffectSizeCard from "../report/EffectSizeCard";
import GraphLegend from "../report/GraphLegend";
import { meaningOf } from "../report/meaning";
import ReportCard from "../report/ReportCard";
import StatsMethodsCard from "../report/StatsMethodsCard";
import ExclusionsCard from "../report/ExclusionsCard";
import LeaveOutDialog from "../report/LeaveOutDialog";
import { ExerciseOutcomeBanner, ExerciseWithheld } from "../share/ExercisePanes";
import { exerciseWithheld, testWithheld, useExercise } from "../share/exerciseStore";
import NotesStrip from "./NotesStrip";
import { ResultsEmptyLinks } from "./ResultsLinks";
import ResultsAnswer from "./ResultsAnswer";
import {
  nameColorIndex, pinIndex, stripNameColors, withNameColors, withPinnedColors,
} from "../graph/nameColors";
import { useDarkMode } from "../graph/useDarkMode";
import { withoutXError } from "../project/xError";

/**
 * The workbench for one family: the data table (left) with the active
 * analysis' parameters under it, and the active graph, results and methods
 * text (right). Which results / graph sheet is active follows the
 * navigator selection and the analysis tabs in the header.
 */
export default function FamilyWorkspace({ data }: { data: DataSheet }) {
  const api = useProject();
  const { project, apply, engineReady, engineError, bootEngine, engine } = api;
  const cmd = useCommands();
  const guide = useGuideOptional();
  const mainRef = useRef<HTMLElement>(null);
  const simple = useSimpleView();
  // The answer, graph legend, results and methods in the project's
  // decimal mark (P-80); the data table keeps what was typed.
  const rightRef = useRef<HTMLDivElement>(null);
  useLocalizedNumbers(rightRef);
  const def = tableDef(data.table.type);
  const resSheet = api.activeResults(data.id);
  const graph = api.activeGraph(data.id);
  const aDef = resSheet ? analysisDef(data.table.type, resSheet.analysis) : undefined;

  // An exercise link (P-126): results (and maybe the test) withheld.
  const exercise = useExercise();
  const withheld = exerciseWithheld(exercise);
  const testHidden = testWithheld(exercise);
  // What the analysis sees: values left out of it only (P-68) excluded;
  // the table itself when it leaves none out.
  const leftOut = resSheet?.leftOut;
  const aTable = useMemo(() => analysisTable(data.table, leftOut), [data.table, leftOut]);
  const { result, options, formOptions, status: resStatus } = useAnalysisResult(resSheet, aTable);
  // A graph may draw from a results sheet other than the active one.
  const graphRes = graph?.resultsId && graph.resultsId !== resSheet?.id
    ? findSheet(project, graph.resultsId) as ResultsSheet | undefined : undefined;
  const otherLeftOut = graphRes?.leftOut;
  const otherTable = useMemo(() => analysisTable(data.table, otherLeftOut),
    [data.table, otherLeftOut]);
  const other = useAnalysisResult(graphRes ?? null, graphRes ? otherTable : null);

  // The engine-ready reveal animates once per session.
  const reveal = engineReady && !api.switchedRef.current ? " reveal" : "";

  const dataId = data.id;
  const onTableChange: TableEdit = useCallback((fn, key) =>
    apply((p) => updateTable(p, dataId, fn), key ? `table:${key}` : null), [apply, dataId]);

  const editFamily: AsideProps["editFamily"] = (edit) => apply((p) => {
    let next = edit.table ? updateTable(p, data.id, edit.table) : p;
    for (const [aid, fn] of Object.entries(edit.options ?? {})) {
      for (const s of next.sheets) {
        if (s.kind === "results" && s.parentId === data.id && s.analysis === aid) {
          const d = analysisDef(data.table.type, aid);
          next = updateResultsOptions(next, s.id,
            (o) => fn(resolveOptions(d, o, withoutXError(data.table), next.prefs)));
        }
      }
    }
    return next;
  });

  // Derived tables (chains) are recomputed from their source: read-only.
  // So is everything in a project opened from a share link (src/share).
  const shared = api.readOnly;
  const readOnly = !!data.frozen || !!data.derived || shared;
  // Table types whose editor is final but whose analyses are not out yet.
  const entryOnly = def.status === "entry-only" || !def.analyses.length;
  const Editor = def.Editor;
  const Aside = def.EditorAside;
  const Controls = aDef?.ControlsPanel ?? def.ControlsPanel;
  const Results = aDef?.ResultsPanel ?? def.ResultsPanel;
  // Analyses without their own methods text get a generic, correct one.
  const Methods = aDef?.MethodsPanel ?? (aDef ? GenericMethodsText : undefined);

  const constants = useMemo(() => projectConstants(project), [project]);
  // The grid re-renders only when its own inputs change, not each time a
  // computation starts or a result arrives (a large grid is costly).
  const editor = useMemo(() => (
    <Editor sheet={data} table={data.table} readOnly={readOnly} onChange={onTableChange} />
  ), [Editor, data, readOnly, onTableChange]);
  // The graph follows edits once they pause (a moment for small tables,
  // half a second for large ones): redrawing on every keystroke or undo
  // step would hold up the grid, and only the last state is seen anyway.
  const settledTable = useSettledTable(data.table);
  // A large table scrolls inside its card: the browser then lays out and
  // composites only the rows in view instead of thousands on every edit.
  const largeTable = useMemo(() => cellCount(data.table) > LARGE_TABLE_CELLS, [data.table]);
  const graphData = useMemo(() => (settledTable === data.table ? data
    : { ...data, table: settledTable }), [data, settledTable]);
  // The same for the readers of the active analysis.
  const settledATable = useMemo(() => analysisTable(settledTable, leftOut), [settledTable, leftOut]);
  const answerData = useMemo(() => (settledATable === graphData.table ? graphData
    : { ...graphData, table: settledATable }), [graphData, settledATable]);

  // Simple view: the settings fold names the analysis and says when its
  // options are not the defaults; the full table starts open when the
  // answer pane has neither key figures nor a reading of it.
  const settingsDetail = useMemo(() => (aDef && resSheet ? `${aDef.tabLabel?.(options) ?? aDef.short}${
    changedOptions(aDef, options, withoutXError(data.table), project.prefs) ? ", changed from the defaults" : ""}` : ""),
  [aDef, resSheet, options, data.table, project.prefs]);
  const facts = useMemo(() => (simple ? keyFacts(result) : null), [simple, result]);
  // A standard curve's answer is its samples' concentrations: in the table.
  const waiting = simple && awaitingNumbers(data.table);
  const tableIsAnswer = useMemo(() => simple && !waiting && result != null && facts?.kind !== "figures"
    && (resSheet?.analysis === ANALYSIS_ASSAY_STDCURVE || !meaningOf({ analysisId: resSheet?.analysis ?? "", table: withoutXError(data.table), options, result })),
  [simple, waiting, result, facts, resSheet?.analysis, data.table, options]);
  // Nothing excluded: the way to leave values out waits under the table.
  const excluded = useMemo(() => excludedValues(settledATable).length > 0, [settledATable]);

  const importPane = Aside && !readOnly && (
    <div className="pane pane-import">
      {/* the plate importer is a fold of its own */}
      <MaybeFold on={simple && data.table.type === "survival"} title="Time unit and survival data entry">
        <Aside sheet={data} table={data.table} readOnly={readOnly}
          onChange={onTableChange} editFamily={editFamily} />
      </MaybeFold>
    </div>
  );
  const exclusions = resSheet && (
    <ExclusionsCard sheet={resSheet} table={withoutXError(data.table)} analysed={aTable} options={options}
      result={result} />
  );
  const differs = resSheet && (
    <DifferNote analysisId={resSheet.analysis} tableType={data.table.type}
      table={settledATable} options={options} result={result} />
  );
  const report = resSheet && (
    <ReportCard sheet={resSheet} table={settledATable} options={options} result={result} />
  );

  return (
    <main ref={mainRef} className={`workspace${simple ? " is-simple" : ""}`}>
      {simple && <AssayStarts />}
      {/* The engine runs in a worker: the editor works while it loads and
          while it computes; analyses queue until it is ready. */}
      <div className="left">
        {!simple && importPane && <>{importPane}<HSplitter /></>}
        <div className={`pane pane-table${largeTable ? " large-table" : ""}`}>
          {/* First run: "Example data" with the paste line, or what a
              paste was read as (DECISIONS 4). */}
          <FirstRunBanner data={data} pasteOnly={simple} />
          {data.frozen && (
            <FrozenNote what="data table" onUnfreeze={() => cmd.toggleFreeze(data.id)} />
          )}
          <OriginNote data={data} />
          {!readOnly && <EntryGuide data={data} />}
          {editor}
        </div>
        {simple && importPane && <><HSplitter />{importPane}</>}
        {!entryOnly && (
          <>
            <HSplitter />
            <div className="pane pane-controls">
              {resSheet && Controls && testHidden ? (
                <div className="controls">
                  <section>
                    <h3>Settings withheld</h3>
                    <p className="hint-block">
                      This exercise withholds which test the analysis runs: its settings
                      appear with the results.
                    </p>
                  </section>
                </div>
              ) : resSheet && Controls ? (
                <>
                  {resSheet.frozen && (
                    <FrozenNote what="results sheet"
                      onUnfreeze={() => cmd.toggleFreeze(resSheet.id)} />
                  )}
                  {/* Frozen or shared: the settings stay readable (and
                      Advanced still opens), but nothing can be changed. */}
                  <MaybeFold on={simple} title="Analysis settings" detail={settingsDetail}
                    startOpen={!waiting && facts?.kind === "error"}>
                  <fieldset className="controls-wrap" disabled={!!resSheet.frozen || shared}>
                    <PaneBoundary resetKey={resSheet.id}>
                      <Suspense fallback={<Pending />}>
                        <NumberRefs value={infoRef}>
                          <Controls sheet={resSheet} table={aTable} options={formOptions}
                            readOnly={!!resSheet.frozen || shared}
                            onChange={(o) => apply((p) => {
                              const prev = findSheet(p, resSheet.id);
                              const before = prev?.kind === "results" ? prev.options : undefined;
                              return renameForOptions(updateResultsOptions(p, resSheet.id, () => o),
                                resSheet.id, before, analysisDef);
                            }, `options:${resSheet.id}`)} />
                        </NumberRefs>
                      </Suspense>
                    </PaneBoundary>
                  </fieldset>
                  </MaybeFold>
                </>
              ) : (
                <div className="controls">
                  <section>
                    <h3>No analysis yet</h3>
                    <p className="hint-block">
                      Use Analyze in the toolbar to add one; its results and graph
                      appear next to this table.
                    </p>
                    {guide && <Button onClick={guide.openWizard}>Help me choose…</Button>}
                  </section>
                </div>
              )}
              {constants.length > 0 && <ConstantsList constants={constants} />}
            </div>
          </>
        )}
      </div>
      <ColumnSplitter mainRef={mainRef}
        wide={simple && data.table.type === "multivariable" && isAssayTable(project, data.id)} />
      <div className="right" ref={rightRef}>
        {/* Saved (or bundled example) results show at once; the live
            engine replaces them when it is up. Without any, the panes keep
            the shape of a result (skeletons) while the boot banner says
            what is happening, so its arrival moves nothing (DECISIONS 4);
            saved results stay visible, relabelled, if the engine fails. */}
        <EngineBootBanner engine={engine} ready={engineReady} live={resStatus.live}
          hasResult={result != null && !(engineError && (result as { error?: unknown }).error)}
          slim={simple} fitted={data.table.type === "xy"} onRetry={bootEngine} />
        {/* An exercise link (P-126): the task in place of the results
            until the student commits answers in Help me choose. */}
        {withheld && resSheet && Results
          ? <><ExerciseWithheld /><HSplitter /></> : <ExerciseOutcomeBanner />}
        {/* The answer first (DECISIONS 3): the key figures, the plain
            reading and the Checks row, above the graph and the table. */}
        {resSheet && Results && !withheld && (
          <>
            <ResultsAnswer sheet={resSheet} data={answerData} result={result} options={options}
              status={resStatus} readOnly={readOnly} waiting={waiting} />
            <HSplitter />
          </>
        )}
        {graph && (
          <>
            <div className={`pane pane-plot${reveal}`}>
              <GraphCard graph={graph} data={graphData}
                result={withheld ? null : graph.resultsId === resSheet?.id ? result : other.result}
                options={graph.resultsId === resSheet?.id ? options : other.options} />
            </div>
            <HSplitter />
          </>
        )}
        {resSheet && Results && !withheld && (
          <div className={`pane pane-results${reveal}`}
            data-live={resStatus.live ? "true" : "false"}
            aria-busy={resStatus.pending ? true : undefined}>
            {engineReady && <AnalysisBusy status={resStatus} engine={engine} />}
            {/* The full results (the headline and the guidance are in the
                answer pane above the graph); what was analysed under
                them; then the exclusions and the sentence. */}
            <MaybeFold on={simple} title="Full results table" startOpen={tableIsAnswer}>
            <ResultsExport name={resSheet.name}>
              {result == null ? (engineError
                ? <p className="empty-hint result-card">No results: the analysis engine did not load.</p>
                : <ResultsSkeleton />) : (
                <PaneBoundary resetKey={result}>
                  <Suspense fallback={<Pending />}>
                    <Results sheet={resSheet} table={aTable} options={options} result={result} />
                  </Suspense>
                </PaneBoundary>
              )}
              {/* Effect sizes of every comparison (src/report). */}
              <EffectSizeCard result={result} />
            </ResultsExport>
            {simple && differs}
            {simple && !excluded && exclusions}
            </MaybeFold>
            {/* The readers below pass over the whole table: they follow
                edits once they pause, as the graph does. */}
            <NotesStrip analysisId={resSheet.analysis} table={settledATable} options={options}
              result={result} />
            {!simple && differs}
            {(!simple || excluded) && exclusions}
            {!simple && report}
          </div>
        )}
        {resSheet && Methods && !withheld && (
          <>
            <HSplitter />
            <div className="pane pane-methods">
              <MaybeFold on={simple} title="Text for your paper" detail="Result sentence, legend, methods, citation">
              {simple && report}
              <PaneBoundary resetKey={result}>
                <Suspense fallback={null}>
                  <Methods sheet={resSheet} table={aTable} options={options} result={result} />
                </Suspense>
              </PaneBoundary>

              <StatsMethodsCard sheet={resSheet} result={result} />
              </MaybeFold>
            </div>
          </>
        )}
        {entryOnly ? (
          <div className={`pane pane-results${reveal}`}>
            <PlaceholderPanel label={def.label} hint={def.entryHint} />
          </div>
        ) : !graph && !resSheet && (
          <div className="pane pane-results">
            <div className="empty-hint result-card">
              No results or graphs for this table yet. Use Analyze in the toolbar, or:
              <ResultsEmptyLinks />
            </div>
          </div>
        )}
      </div>
    </main>
  );
}

/** Whether an analysis runs with options other than a new sheet's. How
 *  the first fit was started (autoFit) is not a setting. */
function changedOptions(def: AnalysisDef, options: unknown, table: DataTableModel, prefs: ProjectPrefs): boolean {
  const flat = (o: unknown) => JSON.stringify(Object.entries((o ?? {}) as Record<string, unknown>)
    .filter(([k, v]) => k !== "autoFit" && v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)));
  return flat(options) !== flat(resolveOptions(def, def.defaultOptions({ table, prefs }), table, prefs));
}

/** Cells beyond which a table counts as large (graph settles slower,
 *  the grid scrolls inside its card). */
const LARGE_TABLE_CELLS = 4000;
const SETTLE_MS = { small: 120, large: 500 };

function cellCount(t: DataTableModel): number {
  let n = t.x.length;
  for (const d of t.datasets) n += d.rows.length * (d.rows[0]?.length ?? 1);
  return n;
}

/** The table as it was when edits last paused (SETTLE_MS). */
function useSettledTable(table: DataTableModel): DataTableModel {
  const large = cellCount(table) > LARGE_TABLE_CELLS;
  const [settled, setSettled] = useState(table);
  useEffect(() => {
    if (settled === table) return;
    const t = setTimeout(() => setSettled(table), large ? SETTLE_MS.large : SETTLE_MS.small);
    return () => clearTimeout(t);
  }, [large, table, settled]);
  return settled;
}

/** The shape of a results card (a title and a six-row table) while the
 *  first result is computed, so its arrival moves nothing. */
function ResultsSkeleton() {
  return (
    <div className="result-card result-skeleton" aria-hidden="true">
      <span className="result-skeleton-title" />
      {Array.from({ length: 6 }, (_, i) => <span key={i} className="result-skeleton-row" />)}
    </div>
  );
}

/** Shown while a panel's code loads (sheets/lazy.ts): usually a moment. */
function Pending() {
  return <p className="empty-hint pane-pending" aria-busy="true">Loading…</p>;
}

function FrozenNote({ what, onUnfreeze }: { what: string; onUnfreeze: () => void }) {
  return (
    <div className="frozen-note" role="note">
      <SnowflakeIcon />
      <span>This {what} is frozen and does not change.</span>
      <Button size="sm" onClick={onUnfreeze}>Unfreeze</Button>
    </div>
  );
}

function GraphCard({ graph, data, result, options }: {
  graph: GraphSheet;
  data: DataSheet;
  result: unknown;
  options: unknown;
}) {
  const { apply, engineReady, project, readOnly: shared } = useProject();
  const kind = graphDef(data.table.type, graph.graphType);
  const def = tableDef(data.table.type);
  const Plot = kind?.PlotPanel ?? def.PlotPanel;
  const snap = graph.frozen ? graph.snapshot : undefined;
  // A graph of an analysis that leaves values out of itself (P-68) draws
  // without them, as it would without values excluded in the table.
  const bound = graph.resultsId ? findSheet(project, graph.resultsId) : undefined;
  const boundRes = bound?.kind === "results" ? bound : undefined;
  const boundLeftOut = boundRes?.leftOut;
  const table: DataTableModel = useMemo(
    () => (snap ? withoutXError(snap.table) : null) ?? withExclusionsBlanked(analysisTable(data.table, boundLeftOut)),
    [snap, data.table, boundLeftOut]);
  const opts = snap ? snap.options : options;
  // Data sets of other tables drawn after its own (P-133)
  const sets = useGraphDataSets(graph, kind, {
    table, result: snap ? snap.result : result, options: opts, name: data.name });
  const res = sets.result;
  const also = alsoPlotted(sets.status.filter((d) => d.reason === null));
  // the Y unit of the table on a title of its values (P-81)
  const auto = withYUnitTitle(kind ? kind.autoTitles(table, opts) : { x: "", y: "" }, table);
  const titles = graph.settings.titles;
  const resolved = {
    x: titles.x.trim() || auto.x,
    y: titles.y.trim() || auto.y,
  };
  // Kinds this graph can switch to: same group, drawing the raw table or
  // the analysis the graph is bound to.
  const boundAnalysis = boundRes ? boundRes.analysis : null;
  // A point clicked on the graph can be left out of that analysis only.
  const [leaveAt, setLeaveAt] = useState<{ dataset: number; row: number } | null>(null);
  const [choosing, setChoosing] = useState(false);
  useEffect(() => onOpenDataSets((id) => { if (id === graph.id) setChoosing(true); }), [graph.id]);
  const pickable = !!boundRes && !boundRes.frozen && !graph.frozen && !shared;
  const siblings = kind ? def.graphs.filter((g) => g.group === kind.group
    && (g.analysis === null || g.analysis === boundAnalysis || g.id === kind.id)) : [];
  const edit = (fn: (g: GraphSheet) => GraphSheet, key: string) =>
    apply((p) => updateSheet<Sheet>(p, graph.id, (s) => (s.kind === "graph" ? fn(s) : s)),
      `graph:${graph.id}:${key}`);
  // Format Graph / Format Axes / annotations (src/graph): stored sparsely in
  // settings.format, validated on read.
  // Other tables' data sets keep their styles on their own entries.
  const { compose, split } = sets;
  const format = useMemo(() => compose(readFormat(graph.settings)), [graph.settings, compose]);
  const graphId = graph.id;
  const setFormat = useCallback((all: GraphFormat, t?: { x: string; y: string },
    key = "format") =>
    apply((p) => updateSheet<Sheet>(p, graphId, (s) => {
      if (s.kind !== "graph") return s;
      const { format: f, dataSets } = split(withoutEmbedCells(all));
      const { format: _old, ...rest } = s.settings;
      void _old;
      return { ...s, ...(dataSets ? { dataSets } : {}), settings: { ...rest, ...(t ? { titles: t } : {}),
        ...(isDefaultFormat(f) ? {} : { format: f }) } };
    }), `graph:${graphId}:${key}`), [apply, graphId, split]);
  // Drags on the graph are their own undo steps, apart from dialog edits.
  const dragFormat = useCallback((f: GraphFormat) => setFormat(f, undefined, "drag"),
    [setFormat]);
  const ownDatasets = kind?.formatDatasets;
  const allNames = sets.names;
  const datasetNames = useMemo(() => allNames ?? (ownDatasets ? ownDatasets(table, graph, opts)
    : table.datasets.map((d) => d.name)), [allNames, ownDatasets, table, graph, opts]);
  // "Same colour for a group on every graph" (graph/nameColors.ts): only
  // in the format the graph is drawn with; drags save without it.
  const byName = !!project.prefs.colorByName;
  const nameIndex = useMemo(() => (byName ? nameColorIndex(project) : null), [byName, project]);
  const dark = useDarkMode();
  // Colours pinned to group names (P-56) come first; a graph's own wins.
  const pins = useMemo(() => pinIndex(project.groupColors), [project.groupColors]);
  const plotFormat = useMemo(() => {
    const pinned = withPinnedColors(format, datasetNames, pins);
    const named = nameIndex ? withNameColors(pinned, datasetNames, nameIndex, dark, graph.settings.scheme) : pinned;
    // an embedded data / results table gets its cells here (graph/embed.ts)
    return withEmbedCells(named, table, res);
  }, [pins, nameIndex, format, datasetNames, dark, graph.settings.scheme, table, res]);
  const plotDrag = useCallback((f: GraphFormat) => dragFormat(nameIndex || pins.size
    ? stripNameColors(f, format) : f), [dragFormat, nameIndex, pins, format]);
  const ownComparisons = kind?.comparisons;
  const comparisons = useMemo(() => (ownComparisons ? ownComparisons(res, table, opts) : undefined),
    [ownComparisons, res, table, opts]);
  const Options = kind?.OptionsPanel;
  const dialogs = useFormatDialogs({
    format, features: kind?.formatFeatures, datasets: datasetNames,
    hasRowTitles: table.rowTitles.some((r) => r.trim()), result: res,
    scheme: graph.settings.scheme, titles, autoTitles: auto, engineReady,
    onFormat: setFormat, comparisons,
  });

  return (
    <div className="plot-card">
      <div className="graph-head">
        <span className="graph-name">{graph.name}</span>
        {graph.frozen && (
          <span className="frozen-chip"><SnowflakeIcon /> Frozen: no longer follows the data</span>
        )}
        {siblings.length > 1 && !graph.frozen && !shared && (
          <select className="graph-select" aria-label="Graph type"
            value={graph.graphType}
            onChange={(e) => edit((g) => ({ ...g, graphType: e.target.value }), "type")}>
            {siblings.map((g) => (
              <option key={g.id} value={g.id}>{g.optionLabel?.(graph, table, res, opts) ?? g.label}</option>
            ))}
          </select>
        )}
      </div>
      {Plot ? (
        <PaneBoundary resetKey={res}>
          {/* Click an element to format it, double-click a title to edit it (P-106) */}
          <PlotPicker enabled={!graph.frozen && !shared} onOpen={dialogs.openAt}
            textOf={(t) => pickText(t, { format, titles, auto, datasets: datasetNames })}
            labelOf={(t) => pickLabel(t, datasetNames)}
            onCommit={(t, text) => {
              const r = commitPick(t, text, { format, titles, auto, datasets: datasetNames });
              setFormat(r.format, r.titles, "in-place");
            }}
            pointsPicked={pickable && data.table.type === "xy"}>
            <Suspense fallback={<div className="plot-pending" aria-busy="true" />}>
              <Plot graph={graph} table={table} options={opts} result={res}
                titles={resolved} scheme={graph.settings.scheme} format={plotFormat}
                onFormatChange={graph.frozen || shared ? undefined : plotDrag}
                onPointPick={pickable ? setLeaveAt : undefined} also={also} />
            </Suspense>
          </PlotPicker>
        </PaneBoundary>
      ) : <div className="plot empty-hint">No plot available for this graph type.</div>}
      {leaveAt && boundRes && (
        <LeaveOutDialog sheet={boundRes} table={withoutXError(data.table)} initial={leaveAt}
          onClose={() => setLeaveAt(null)} />
      )}
      <ExportPanel filename={fileStem(graph.name, kind?.exportName ?? "graph")} graphId={graph.id}
        scheme={graph.settings.scheme} leading={graph.frozen || shared ? undefined : (
        <GraphSettings
          scheme={graph.settings.scheme}
          onSchemeChange={(id: SchemeId) => edit((g) => ({
            ...g, settings: { ...g.settings, scheme: id },
          }), "scheme")}
          titles={titles}
          onTitlesChange={(t) => edit((g) => ({ ...g, settings: { ...g.settings, titles: t } }),
            "titles")}
          autoX={auto.x} autoY={auto.y} showX={kind?.showXTitle !== false}
          actions={dialogs.actions} formatted={!isDefaultFormat(format)}
          figure={<FigurePanel format={format} scheme={graph.settings.scheme}
            onFormat={(f) => setFormat(f, undefined, "figure")}
            datasets={datasetNames.length} graphName={graph.name}
            onStyle={(all, scheme) => edit((g) => {
              const { format: f, dataSets } = split(all);
              const { format: _old, ...rest } = g.settings;
              void _old;
              return { ...g, ...(dataSets ? { dataSets } : {}),
                settings: { ...rest, scheme, ...(isDefaultFormat(f) ? {} : { format: f }) } };
            }, "style")} />}
          sources={kind?.dataSetSpace ? {
            list: <DataSetsList status={sets.status} />,
            action: { id: "data-sets", label: "Data sets on graph…", onClick: () => setChoosing(true) },
          } : undefined}
          options={Options ? (
            <Suspense fallback={null}>
              <Options graph={graph} table={table} options={opts} result={res} />
            </Suspense>
          ) : undefined} />
      )} />
      <GraphLegend graph={graph} data={data} table={table} result={snap ? snap.result : result}
        options={opts} also={also} />
      {dialogs.element}
      {choosing && kind?.dataSetSpace && !graph.frozen && !shared && (
        <DataSetsDialog graph={graph} data={data} kind={kind}
          own={{ table, options: opts, result: snap ? snap.result : result }} status={sets.status}
          onApply={(dataSets) => edit((g) => withDataSets(g, dataSets), "data-sets")}
          onClose={() => setChoosing(false)} />
      )}
    </div>
  );
}

function projectConstants(p: Project) {
  const out: { sheet: string; name: string; value: string }[] = [];
  for (const s of p.sheets) {
    if (s.kind !== "info") continue;
    for (const c of s.constants) {
      if (c.name.trim() && c.value.trim()) out.push({ sheet: s.name, name: c.name, value: c.value });
    }
  }
  return out;
}

/** "@Name" typed in a number box of the settings: the Info constant's
 *  value, or null when no constant has that name (project/infoRefs.ts). */
function infoRef(raw: string): string | null {
  const v = resolveInfoRefs(raw);
  return v === raw ? null : v;
}

function ConstantsList({ constants }: { constants: { sheet: string; name: string; value: string }[] }) {
  return (
    <details className="advanced constants-list">
      <summary>Info constants ({constants.length})</summary>
      <section>
        <p className="hint-block">
          From the project&apos;s info sheets. Type <code>@Name</code> in any number box of an
          analysis (a hypothetical mean, a constraint, a point to read) to use one; spaces in a
          name become underscores (<code>@Dilution_factor</code>). The analysis follows the
          constant&apos;s value. A user-formula Transform can also use one as a constant.
        </p>
        <table className="results-table">
          <tbody>
            {constants.map((c, i) => (
              <tr key={i}><th>{c.name}</th><td>{c.value}</td></tr>
            ))}
          </tbody>
        </table>
      </section>
    </details>
  );
}
