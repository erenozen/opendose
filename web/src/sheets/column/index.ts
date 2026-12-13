import { ANALYSIS_COLUMN, GRAPH_FREQUENCY, GRAPH_RESIDUAL_QQ } from "../../project/builtin";
import { emptyTable, normalizeTable } from "../../project/table";
import type { ColumnGraphType, ColumnOptionsState } from "../../types";
import { COLUMN_GRAPH_LABELS, DEFAULT_COLUMN_OPTIONS } from "../../types";
import DataGrid from "../common/DataGrid";
import { lazyPart } from "../lazy";
import { defineAnalysis, defineGraph, type TableTypeDef } from "../types";
import { DDF_NEW_SHEET } from "../common/ddf";
import {
  ANALYSIS_BLAND_ALTMAN, defaultBaOptions, normalizeBaOptions, runBa, type BaOptions,
  type BaResult,
} from "./blandAltman";
import {
  ANALYSIS_ROC, defaultRocOptions, normalizeRocOptions, rocCurveNames, runRoc, type RocOptions,
  type RocResult,
} from "./roc";
import {
  ANALYSIS_METHOD_REGRESSION, defaultMethodRegOptions, GRAPH_METHOD_REGRESSION,
  normalizeMethodRegOptions, runMethodReg, type MethodRegOptions, type MethodRegResult,
} from "./methodRegression";
import {
  ANALYSIS_ICC, defaultIccOptions, normalizeIccOptions, runIcc, type IccOptions, type IccResult,
} from "./icc";
import { ColumnMethods } from "./methods";
import { rowMeansAnalysis } from "../grouped";
import { ColumnAnalysisControls, ColumnAnalysisResults, ColumnGraph } from "./panels";
import { runColumn } from "./run";
import { ColumnGraphOptions } from "./graphOptions";
import { columnKindLabel } from "./kindLabel";
import {
  ReplicateMeansControls, ReplicateMeansMethods, ReplicateMeansResults,
} from "./superplotPanels";
import {
  ANALYSIS_REPLICATE_MEANS, defaultRepMeans, normalizeRepMeans, runReplicateMeans,
  type RepMeansOptions,
} from "./superplotStats";
import { estimationAnalysis, estimationGraph } from "../../report/estimation";
import { frequencyTitles, residualGroupNames } from "./residualGraphs";

/** Short name of the test a column-analysis results sheet shows: its tab
 *  label and the stem of its automatic sheet name. */
export function columnTestLabel(raw: unknown): string {
  const o = { ...DEFAULT_COLUMN_OPTIONS, ...(raw && typeof raw === "object" ? raw : {}) } as
    ColumnOptionsState;
  switch (o.analysis) {
    case "ttest":
      return ({ mann_whitney: "Mann-Whitney", wilcoxon: "Wilcoxon",
        kolmogorov_smirnov: "K-S test" } as Record<string, string>)[o.ttestKind] ?? "t test";
    case "anova":
      return o.anovaKind === "nonparametric" ? "Kruskal-Wallis"
        : o.anovaSd === "unequal" ? "Welch ANOVA" : "One-way ANOVA";
    case "median_test": return "Median test";
    case "rm_anova": return o.rmKind === "nonparametric" ? "Friedman" : "RM ANOVA";
    case "two_way_anova": return "Two-way ANOVA";
    case "rm_two_way": return "RM two-way ANOVA";
    case "correlation": return "Correlation";
    case "roc": return "ROC";
    case "bland_altman": return "Bland-Altman";
    case "outliers": return "Outliers";
    case "p_stack": return "P value stack";
    case "frequency": return "Frequency distribution";
    case "cochran_q": return "Cochran's Q";
    default: return "Column stats";
  }
}

export const columnAnalysis = defineAnalysis<ColumnOptionsState, Record<string, unknown>>({
  id: ANALYSIS_COLUMN,
  label: "Column analyses (t tests, ANOVA, nonparametric, …)",
  short: "Column stats",
  description: "Descriptive statistics and normality, t tests, one- and two-way "
    + "ANOVA (Welch and Brown-Forsythe too), nonparametric tests, median test, "
    + "correlation, ROC, Bland-Altman, outliers.",
  sheetName: (t) => `Column stats of ${t}`,
  sheetNameFor: (t, o) => `${columnTestLabel(o)} of ${t}`,
  tabLabel: (o) => columnTestLabel(o),
  // new sheets: Kenward-Roger df for the mixed model (sheets/common/ddf.ts);
  // saved sheets without the setting keep containment
  defaultOptions: () => ({ ...DEFAULT_COLUMN_OPTIONS, mixedDdf: DDF_NEW_SHEET }),
  normalizeOptions: (raw) => ({
    ...DEFAULT_COLUMN_OPTIONS,
    ...(raw && typeof raw === "object" ? raw as Partial<ColumnOptionsState> : {}),
  }),
  run: runColumn,
  defaultGraph: "scatter",
  ControlsPanel: ColumnAnalysisControls,
  ResultsPanel: ColumnAnalysisResults,
  MethodsPanel: ColumnMethods,
});

export const replicateMeansAnalysis = defineAnalysis<RepMeansOptions, Record<string, unknown>>({
  id: ANALYSIS_REPLICATE_MEANS,
  label: "Statistics on replicate means (SuperPlot)",
  short: "Replicate means",
  description: "Average each experiment's values first, then compare groups with a "
    + "t test, Wilcoxon, one-way or repeated-measures ANOVA on the experiment means "
    + "(n = number of experiments).",
  sheetName: (t) => `Stats on replicate means of ${t}`,
  defaultOptions: ({ table }) => defaultRepMeans(table),
  normalizeOptions: (raw, { table }) => normalizeRepMeans(raw, table),
  run: runReplicateMeans,
  defaultGraph: "scatter",
  ControlsPanel: ReplicateMeansControls,
  ResultsPanel: ReplicateMeansResults,
  MethodsPanel: ReplicateMeansMethods,
});

export const columnGraphs = (Object.keys(COLUMN_GRAPH_LABELS) as ColumnGraphType[])
  .map((id) => defineGraph({
    id,
    label: COLUMN_GRAPH_LABELS[id],
    // what the centre is with this graph's settings and test (kindLabel.ts)
    optionLabel: (graph, table, result, options) => columnKindLabel(id, graph, table, result, options),
    group: "column",
    analysis: null,
    autoTitles: (table) => ({ x: "", y: table.yTitle || "Value" }),
    showXTitle: false,
    exportName: "column-graph",
    PlotPanel: ColumnGraph,
    OptionsPanel: ColumnGraphOptions,
    formatFeatures: {
      categorical: true, points: true,
      errorBars: id === "scatter" || id === "bar",
      bars: id === "bar", boxes: id === "box" || id === "violin",
    },
  }));

// The residual QQ plot and the frequency histogram of a column analysis
// as graph sheets (P-70): made from the results ("Make graph"), drawn from
// the same result, so they format, export and go into layouts.
const residualGraphModule = () => import("./residualGraphPanels");

export const residualQQGraph = defineGraph({
  id: GRAPH_RESIDUAL_QQ,
  label: "Residual QQ plot",
  group: "residual_qq",
  analysis: ANALYSIS_COLUMN,
  autoTitles: () => ({ x: "Theoretical normal quantile", y: "Standardized residual" }),
  exportName: "residual-qq-plot",
  PlotPanel: lazyPart(residualGraphModule, "ResidualQQPlot"),
  formatDatasets: (table, _g, options) => residualGroupNames(table, options),
  formatFeatures: { points: true },
  sheetName: (t) => `Residual QQ plot of ${t}`,
});

export const frequencyGraph = defineGraph({
  id: GRAPH_FREQUENCY,
  label: "Frequency histogram",
  group: "frequency",
  analysis: ANALYSIS_COLUMN,
  autoTitles: (_table, options) => frequencyTitles(options),
  exportName: "frequency-histogram",
  PlotPanel: lazyPart(residualGraphModule, "FrequencyPlot"),
  formatFeatures: { bars: true, lines: true },
  sheetName: (t) => `Frequency histogram of ${t}`,
});

// ROC and Bland-Altman panels load on first use (sheets/lazy.ts).
const rocModule = () => import("./rocPanels");
const baModule = () => import("./baPanels");

export const rocAnalysis = defineAnalysis<RocOptions, RocResult>({
  id: ANALYSIS_ROC,
  label: "ROC curve (AUC, cut-offs, compare two markers)",
  short: "ROC",
  description: "Area under the ROC curve with its CI, the optimal cut-off with sensitivity, "
    + "specificity, likelihood ratios and predictive values, partial AUC, and DeLong's "
    + "comparison of two curves.",
  sheetName: (t) => `ROC of ${t}`,
  defaultOptions: ({ table }) => defaultRocOptions(table),
  normalizeOptions: (raw, { table }) => normalizeRocOptions(raw, table),
  run: runRoc,
  defaultGraph: "roc_curve",
  ControlsPanel: lazyPart(rocModule, "RocControls"),
  ResultsPanel: lazyPart(rocModule, "RocResults"),
  MethodsPanel: lazyPart(rocModule, "RocMethods"),
});

export const rocGraph = defineGraph<RocOptions, RocResult>({
  id: "roc_curve",
  label: "ROC curves with the optimal cut-off",
  group: "roc",
  analysis: ANALYSIS_ROC,
  autoTitles: () => ({ x: "", y: "" }),
  exportName: "roc-curve",
  PlotPanel: lazyPart(rocModule, "RocPlot"),
  formatDatasets: (table, _g, options) => rocCurveNames(table, options),
  formatFeatures: { lines: true, color: true },
});

export const blandAltmanAnalysis = defineAnalysis<BaOptions, BaResult>({
  id: ANALYSIS_BLAND_ALTMAN,
  label: "Bland-Altman method comparison (limits with CIs)",
  short: "Bland-Altman",
  description: "Bias and limits of agreement with confidence intervals, proportional bias, "
    + "ratio and percent differences, and repeated measurements per subject.",
  sheetName: (t) => `Bland-Altman of ${t}`,
  defaultOptions: () => defaultBaOptions(),
  normalizeOptions: (raw) => normalizeBaOptions(raw),
  run: runBa,
  defaultGraph: "bland_altman_plot",
  ControlsPanel: lazyPart(baModule, "BaControls"),
  ResultsPanel: lazyPart(baModule, "BaResults"),
  MethodsPanel: lazyPart(baModule, "BaMethods"),
});

export const blandAltmanGraph = defineGraph<BaOptions, BaResult>({
  id: "bland_altman_plot",
  label: "Bland-Altman plot",
  group: "bland_altman",
  analysis: ANALYSIS_BLAND_ALTMAN,
  autoTitles: () => ({ x: "", y: "" }),
  exportName: "bland-altman",
  PlotPanel: lazyPart(baModule, "BaPlot"),
  formatDatasets: () => ["Differences"],
  formatFeatures: { points: true, lines: true },
});

// Passing-Bablok / Theil-Sen method comparison (P-42): XY tables (method 1
// in X) and column tables (two columns paired by row).
const methodRegModule = () => import("./methodRegressionPanels");

export const methodRegressionAnalysis = defineAnalysis<MethodRegOptions, MethodRegResult>({
  id: ANALYSIS_METHOD_REGRESSION,
  label: "Passing-Bablok regression (method comparison)",
  short: "Passing-Bablok",
  description: "Nonparametric line of one method on another with CIs of the slope and "
    + "intercept and the CUSUM test of linearity; Theil-Sen and Deming beside it.",
  sheetName: (t) => `Passing-Bablok of ${t}`,
  defaultOptions: () => defaultMethodRegOptions(),
  normalizeOptions: (raw) => normalizeMethodRegOptions(raw),
  run: runMethodReg,
  defaultGraph: GRAPH_METHOD_REGRESSION,
  ControlsPanel: lazyPart(methodRegModule, "MethodRegControls"),
  ResultsPanel: lazyPart(methodRegModule, "MethodRegResults"),
  MethodsPanel: lazyPart(methodRegModule, "MethodRegMethods"),
});

export const methodRegressionGraph = defineGraph<MethodRegOptions, MethodRegResult>({
  id: GRAPH_METHOD_REGRESSION,
  label: "Method comparison: Passing-Bablok line and the line of identity",
  group: "method_regression",
  analysis: ANALYSIS_METHOD_REGRESSION,
  autoTitles: () => ({ x: "", y: "" }),
  exportName: "passing-bablok",
  PlotPanel: lazyPart(methodRegModule, "MethodRegPlot"),
  formatFeatures: { points: true, lines: true },
});

// Reliability ICC (P-44): one column per rater, one row per target.
const iccModule = () => import("./iccPanels");

export const iccAnalysis = defineAnalysis<IccOptions, IccResult>({
  id: ANALYSIS_ICC,
  label: "Agreement (ICC): intraclass correlation between raters",
  short: "ICC",
  description: "Reliability of raters or instruments: the six Shrout-Fleiss intraclass "
    + "correlations with F-based confidence intervals (columns = raters, rows = targets).",
  sheetName: (t) => `ICC of ${t}`,
  defaultOptions: () => defaultIccOptions(),
  normalizeOptions: (raw) => normalizeIccOptions(raw),
  run: runIcc,
  defaultGraph: null,
  ControlsPanel: lazyPart(iccModule, "IccControls"),
  ResultsPanel: lazyPart(iccModule, "IccResults"),
  MethodsPanel: lazyPart(iccModule, "IccMethods"),
});

function columnSample() {
  return normalizeTable({
    type: "column",
    datasets: [
      { name: "Control", rows: [["23.1"], ["25.4"], ["21.8"], ["24.9"], ["22.6"], ["26.0"]] },
      { name: "Treated A", rows: [["28.4"], ["30.2"], ["27.1"], ["31.5"], ["29.0"], ["28.8"]] },
      { name: "Treated B", rows: [["35.2"], ["33.9"], ["37.4"], ["34.1"], ["36.6"], ["35.8"]] },
    ],
  });
}

export const columnTable: TableTypeDef = {
  type: "column",
  label: "Column",
  short: "Col",
  description: "Each column is one group; values for that group run down the "
    + "rows. For comparing groups: t tests, one-way ANOVA, descriptive stats.",
  status: "ready",
  defaultTable: (init) => emptyTable("column", init),
  sampleTable: columnSample,
  sampleName: "Group comparison",
  Editor: DataGrid,
  analyses: [columnAnalysis, replicateMeansAnalysis, estimationAnalysis, rowMeansAnalysis, rocAnalysis,
    blandAltmanAnalysis, methodRegressionAnalysis, iccAnalysis],
  graphs: [...columnGraphs, estimationGraph, rocGraph, blandAltmanGraph, methodRegressionGraph,
    residualQQGraph, frequencyGraph],
};
