import { ANALYSIS_NONLIN, GRAPH_FIT_REGION, GRAPH_SCHILD, GRAPH_XY } from "../../project/builtin";
import { emptyTable } from "../../project/table";
import type { AnalysisResult, OptionsState } from "../../types";
import { DEFAULT_XY_OPTIONS } from "../../types";
import {
  blandAltmanAnalysis, blandAltmanGraph, columnAnalysis, columnGraphs, methodRegressionAnalysis,
  methodRegressionGraph, rocAnalysis, rocGraph,
} from "../column";
import { lazyPart } from "../lazy";
import {
  ANALYSIS_QUANTAL, defaultQuantalOptions, normalizeQuantalOptions, runQuantal,
  type QuantalOptions, type QuantalResult,
} from "./quantal";
import { rowMeansAnalysis, xyGroupedGraphs } from "../grouped";
import DataGrid from "../common/DataGrid";
import { defineAnalysis, defineGraph, type TableTypeDef } from "../types";
import {
  NonlinControls, NonlinMethods, NonlinResults, PlateAside, XYPlot,
} from "./panels";
import { runNonlinGated, xyAutoTitles } from "./run";
import { POTENCY_OUTPUT, potencyTable } from "./experiments";
import { PARAMETERS_OUTPUT, parametersTable } from "./fitSummary";
import { SCHILD_OUTPUT, schildTable } from "./schild";
import { SchildPlot } from "./SchildPlot";
import { FitRegionPlot } from "./FitRegionPlot";
import { concentrationUnit } from "./rangeReport";
import { fitSpace, linregSpace } from "./dataSetSpace";
import {
  ANALYSIS_LINREG, DEFAULT_LINREG, GRAPH_LINREG, normalizeLinreg, runLinreg, type LinregOptions,
} from "./linreg";
import { LinregControls, LinregMethods, LinregResults } from "./linregPanels";
import {
  ANALYSIS_COMPARE, DEFAULT_COMPARE, GRAPH_COMPARE, normalizeCompare, runCompare,
  type CompareOptions,
} from "./compareFits";
import { CompareControls, CompareMethods, CompareResults } from "./compareFitsPanels";
import { modelMeta } from "../../lib/modelLibrary";
import {
  ANALYSIS_DEMING, DEFAULT_DEMING, demingPayload, demingResult, GRAPH_DEMING,
  normalizeDeming, type DemingOptions,
} from "./deming";
import { DemingControls, DemingMethods, DemingResults } from "./demingPanels";
import { xySample } from "./sample";
import {
  ANALYSIS_SMOOTH, DEFAULT_SMOOTH, GRAPH_SMOOTH, normalizeSmooth, smoothPayload, smoothResult,
  type SmoothOptions,
} from "./smooth";
import { XYGraphOptions } from "./fitGraphOptions";

export const nonlinAnalysis = defineAnalysis<OptionsState, AnalysisResult>({
  id: ANALYSIS_NONLIN,
  label: "Nonlinear regression (curve fit)",
  short: "Curve fit",
  description: "Dose-response, kinetics, binding, exponential and polynomial models.",
  sheetName: (t) => `Nonlin fit of ${t}`,
  // A new results sheet fits by itself only when the data look like a
  // dose-response (sheets/xy/autofit.ts); options saved without the field
  // (older projects, templates) fit as they always did.
  defaultOptions: ({ prefs }) => ({
    ...DEFAULT_XY_OPTIONS,
    errorBars: prefs.errorBars,
    ciMethod: prefs.ciMethod,
    autoFit: "auto",
  }),
  normalizeOptions: (raw, { prefs }) => {
    const r = raw && typeof raw === "object" ? raw as Partial<OptionsState> : {};
    return {
      ...DEFAULT_XY_OPTIONS,
      errorBars: prefs.errorBars,
      ciMethod: prefs.ciMethod,
      ...r,
      autoFit: r.autoFit === "auto" ? "auto" : "requested",
    };
  },
  run: runNonlinGated,
  defaultGraph: GRAPH_XY,
  ControlsPanel: NonlinControls,
  ResultsPanel: NonlinResults,
  MethodsPanel: NonlinMethods,
  // "Make a linked table of logIC50 values" in the results (replicate map:
  // one fit per experiment, sheets/xy/experiments.ts) and "Make a table of
  // parameters" under the fit summary (sheets/xy/fitSummary.ts)
  derivedOnDemand: true,
  derivedTable: (result, source, _options, output) =>
    (output === POTENCY_OUTPUT ? potencyTable(result)
      : output === SCHILD_OUTPUT ? schildTable(result)
        : output === PARAMETERS_OUTPUT ? parametersTable(result, concentrationUnit(source) || "M")
          : null),
});

// The Schild plot of an EC50-shift fit (P-49): a display beside the
// global Gaddum/Schild fit, which stays the estimator of pA2 and KB.
export const schildGraph = defineGraph<OptionsState, AnalysisResult>({
  id: GRAPH_SCHILD,
  label: "Schild plot: log(DR − 1) against log[antagonist]",
  group: "xy",
  analysis: ANALYSIS_NONLIN,
  autoTitles: () => ({ x: "log[Antagonist]", y: "log(DR − 1)" }),
  exportName: "schild-plot",
  PlotPanel: SchildPlot,
  formatDatasets: () => ["log(DR − 1)"],
  formatFeatures: { points: true, lines: true },
});

// The joint confidence region of two fitted parameters (P-102): the pair
// is the fit's own option (jointRegion), chosen on its results.
export const fitRegionGraph = defineGraph<OptionsState, AnalysisResult>({
  id: GRAPH_FIT_REGION,
  label: "Joint confidence region of two fitted parameters",
  group: "xy",
  analysis: ANALYSIS_NONLIN,
  autoTitles: (_table, options) => {
    const pair = (options as OptionsState | null | undefined)?.jointRegion;
    return { x: pair?.[0] ?? "Parameter", y: pair?.[1] ?? "Parameter" };
  },
  exportName: "joint-region",
  PlotPanel: FitRegionPlot,
  formatFeatures: { points: true, lines: true },
});

export const xyGraph = defineGraph<OptionsState, AnalysisResult>({
  id: GRAPH_XY,
  label: "XY: points, error bars and fitted curve",
  group: "xy",
  analysis: ANALYSIS_NONLIN,
  autoTitles: xyAutoTitles,
  exportName: "dose-response",
  PlotPanel: XYPlot,
  OptionsPanel: XYGraphOptions,
  formatFeatures: { points: true, lines: true, connect: true, errorBars: true, xError: true,
    zeroBreak: true },
  dataSetSpace: fitSpace,
});

export const demingAnalysis = defineAnalysis<DemingOptions, Record<string, unknown>>({
  id: ANALYSIS_DEMING,
  label: "Deming regression (errors in X and Y)",
  short: "Deming",
  description: "Model II straight line when X and Y are both measured with error "
    + "(method comparison).",
  sheetName: (t) => `Deming fit of ${t}`,
  defaultOptions: () => ({ ...DEFAULT_DEMING }),
  normalizeOptions: (raw) => normalizeDeming(raw),
  run: (engine, table, options) => {
    const p = demingPayload(table, options);
    if ("error" in p) return p;
    return demingResult(engine.analyze(p), table);
  },
  defaultGraph: GRAPH_DEMING,
  ControlsPanel: DemingControls,
  ResultsPanel: DemingResults,
  MethodsPanel: DemingMethods,
});

// The XY graph draws the Deming line exactly as it draws a fitted curve.
export const demingGraph = defineGraph<DemingOptions, AnalysisResult>({
  id: GRAPH_DEMING,
  label: "XY: points and Deming regression line",
  group: "deming",
  analysis: ANALYSIS_DEMING,
  autoTitles: (table) => ({
    x: table.xTitle && table.xTitle !== "X" ? table.xTitle : "X",
    y: table.yTitle || "Y",
  }),
  exportName: "deming",
  PlotPanel: XYPlot as never,
});

export const linregAnalysis = defineAnalysis<LinregOptions, Record<string, unknown>>({
  id: ANALYSIS_LINREG,
  label: "Linear regression",
  short: "Linear regression",
  description: "Straight line by least squares: slope and intercept with CIs, R², the "
    + "regression ANOVA, runs test; optionally through the origin.",
  sheetName: (t) => `Linear regression of ${t}`,
  defaultOptions: () => ({ ...DEFAULT_LINREG }),
  normalizeOptions: (raw) => normalizeLinreg(raw),
  run: runLinreg,
  defaultGraph: GRAPH_LINREG,
  ControlsPanel: LinregControls,
  ResultsPanel: LinregResults,
  MethodsPanel: LinregMethods,
});

const tableTitles = (table: { xTitle: string; yTitle: string }) => ({
  x: table.xTitle && table.xTitle !== "X" ? table.xTitle : "X",
  y: table.yTitle || "Y",
});

export const linregGraph = defineGraph<LinregOptions, AnalysisResult>({
  id: GRAPH_LINREG,
  label: "XY: points and regression line",
  group: "linreg",
  analysis: ANALYSIS_LINREG,
  autoTitles: (table) => tableTitles(table),
  exportName: "linear-regression",
  PlotPanel: XYPlot as never,
  formatFeatures: { points: true, lines: true, connect: true, errorBars: true, xError: true },
  dataSetSpace: linregSpace,
});

export const compareAnalysis = defineAnalysis<CompareOptions, Record<string, unknown>>({
  id: ANALYSIS_COMPARE,
  label: "Compare fits (F test, AICc)",
  short: "Compare fits",
  description: "Two models on each data set, or one curve for all data sets against a "
    + "separate curve for each: extra-sum-of-squares F test and AICc. Also the relative potency "
    + "of a test sample from parallel curves.",
  sheetName: (t) => `Comparison of fits of ${t}`,
  defaultOptions: () => ({ ...DEFAULT_COMPARE }),
  normalizeOptions: (raw) => normalizeCompare(raw),
  run: runCompare,
  defaultGraph: GRAPH_COMPARE,
  ControlsPanel: CompareControls,
  ResultsPanel: CompareResults,
  MethodsPanel: CompareMethods,
});

export const compareGraph = defineGraph<CompareOptions, AnalysisResult>({
  id: GRAPH_COMPARE,
  label: "XY: points and the compared fits",
  group: "compare_fits",
  analysis: ANALYSIS_COMPARE,
  autoTitles: (table, options) => {
    const o = options ? normalizeCompare(options) : DEFAULT_COMPARE;
    const meta = modelMeta(o.model1);
    if (table.xFormat !== "numbers" || !meta.needsLogX) return tableTitles(table);
    return { x: `${meta.xLabel}, ${concentrationUnit(table) || "M"}`, y: table.yTitle || "Response" };
  },
  exportName: "compare-fits",
  PlotPanel: XYPlot as never,
  formatFeatures: { points: true, lines: true, connect: true, errorBars: true, xError: true },
});

// Smooth / spline panels load on first use (sheets/lazy.ts).
const smoothModule = () => import("./smoothPanels");

export const smoothAnalysis = defineAnalysis<SmoothOptions, Record<string, unknown>>({
  id: ANALYSIS_SMOOTH,
  label: "Smooth / spline (LOWESS, smoothing spline, curve through the points)",
  short: "Smooth / spline",
  description: "A curve through each data set without a model: LOWESS, a smoothing spline, or a "
    + "cubic, monotone or point-to-point curve through the points. No confidence interval.",
  sheetName: (t) => `Smooth of ${t}`,
  defaultOptions: () => ({ ...DEFAULT_SMOOTH }),
  normalizeOptions: (raw) => normalizeSmooth(raw),
  run: (engine, table, options) => {
    const p = smoothPayload(table, options);
    if ("error" in p) return p;
    return smoothResult(engine.analyze(p), table);
  },
  defaultGraph: GRAPH_SMOOTH,
  ControlsPanel: lazyPart(smoothModule, "SmoothControls"),
  ResultsPanel: lazyPart(smoothModule, "SmoothResults"),
  MethodsPanel: lazyPart(smoothModule, "SmoothMethods"),
});

// The XY graph draws the smooth curve exactly as it draws a fitted one.
export const smoothGraph = defineGraph<SmoothOptions, AnalysisResult>({
  id: GRAPH_SMOOTH,
  label: "XY: points and the smooth curve",
  group: "smooth",
  analysis: ANALYSIS_SMOOTH,
  autoTitles: (table) => tableTitles(table),
  exportName: "smooth-curve",
  PlotPanel: XYPlot as never,
  formatFeatures: { points: true, lines: true, connect: true, errorBars: true, xError: true },
});

// Quantal dose-response panels load on first use (sheets/lazy.ts).
const quantalModule = () => import("./quantalPanels");

export const quantalAnalysis = defineAnalysis<QuantalOptions, QuantalResult>({
  id: ANALYSIS_QUANTAL,
  label: "Quantal dose-response (probit / logit, LD50)",
  short: "Quantal",
  description: "Responders out of N at each dose: probit, logit or cloglog fit, LD50 and "
    + "other effective doses with Fieller CIs, heterogeneity, parallel lines and relative potency.",
  sheetName: (t) => `Quantal fit of ${t}`,
  defaultOptions: () => defaultQuantalOptions(),
  normalizeOptions: (raw) => normalizeQuantalOptions(raw),
  run: runQuantal,
  defaultGraph: "quantal",
  ControlsPanel: lazyPart(quantalModule, "QuantalControls"),
  ResultsPanel: lazyPart(quantalModule, "QuantalResults"),
  MethodsPanel: lazyPart(quantalModule, "QuantalMethods"),
});

export const quantalGraph = defineGraph<QuantalOptions, QuantalResult>({
  id: "quantal",
  label: "Percent responding with the fitted curve",
  group: "quantal",
  analysis: ANALYSIS_QUANTAL,
  autoTitles: (table) => ({ x: table.xTitle && table.xTitle !== "X" ? table.xTitle : "Dose", y: "Percent responding" }),
  exportName: "quantal-dose-response",
  PlotPanel: lazyPart(quantalModule, "QuantalPlot"),
  formatDatasets: (table, _g, options) => {
    const o = normalizeQuantalOptions(options);
    if (o.layout === "pairs") {
      return table.datasets.filter((_, i) => i % 2 === 0 && i + 1 < table.datasets.length).map((d) => d.name);
    }
    return table.datasets.map((d) => d.name);
  },
  formatFeatures: { points: true, lines: true, errorBars: true },
});

export const xyTable: TableTypeDef = {
  type: "xy",
  label: "XY",
  short: "XY",
  description: "Every row has an X value (dose, concentration, time) and one or "
    + "more Y values, optionally with replicates side by side. For curve fitting "
    + "and regression.",
  status: "ready",
  defaultTable: (init) => emptyTable("xy", init),
  sampleTable: xySample,
  sampleName: "Dose response",
  Editor: DataGrid,
  EditorAside: PlateAside,
  analyses: [nonlinAnalysis, linregAnalysis, compareAnalysis, demingAnalysis, methodRegressionAnalysis,
    quantalAnalysis, smoothAnalysis, columnAnalysis, rowMeansAnalysis, rocAnalysis, blandAltmanAnalysis],
  graphs: [xyGraph, schildGraph, fitRegionGraph, linregGraph, compareGraph, demingGraph, methodRegressionGraph, quantalGraph,
    smoothGraph,
    ...xyGroupedGraphs, ...columnGraphs, rocGraph, blandAltmanGraph],
};
