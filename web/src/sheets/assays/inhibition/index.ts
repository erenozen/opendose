// Enzyme inhibition assay (assay module). Input: an XY table, X the
// substrate concentration, one data set per inhibitor concentration;
// analysis: engine enzyme_inhibition (competitive, noncompetitive,
// uncompetitive and mixed models fitted globally and compared by AICc);
// graphs: rate curves of the preferred model and a Lineweaver-Burk plot
// (display only; the fit uses the untransformed rates).
import { lazyPart } from "../../lazy";
import { defineAnalysis, defineGraph } from "../../types";
import type { AssayModule } from "../index";
import { emptyLayout } from "../kit/columns";
import {
  ANALYSIS_INHIBITION, GRAPH_INHIBITION, GRAPH_LB, runInhibition,
  type InhibitionOptions, type InhibitionResult,
} from "./model";
import { inhibitionSample } from "./sample";

const panels = () => import("./panels");

export const inhibitionAnalysis = defineAnalysis<InhibitionOptions, InhibitionResult>({
  id: ANALYSIS_INHIBITION,
  label: "Enzyme inhibition: mechanism by AICc, Ki with CI",
  short: "Enzyme inhibition",
  description: "Rates at several substrate × inhibitor concentrations fitted globally to the "
    + "competitive, noncompetitive, uncompetitive and mixed models, compared by AICc; Ki with its CI.",
  sheetName: (t) => `Enzyme inhibition of ${t}`,
  defaultOptions: () => ({}),
  run: (engine, table) => runInhibition((p) => engine.analyze(p), table),
  defaultGraph: GRAPH_INHIBITION,
  ResultsPanel: lazyPart(panels, "InhibitionResults"),
  MethodsPanel: lazyPart(panels, "InhibitionMethods"),
});

export const inhibitionGraph = defineGraph<InhibitionOptions, InhibitionResult>({
  id: GRAPH_INHIBITION, label: "Rates and the preferred model", group: "assay_inhibition",
  analysis: ANALYSIS_INHIBITION,
  autoTitles: (t) => ({ x: t.xTitle && t.xTitle !== "X" ? t.xTitle : "[Substrate]", y: t.yTitle || "Rate" }),
  exportName: "enzyme-inhibition", PlotPanel: lazyPart(panels, "InhibitionPlot"),
});

export const lineweaverGraph = defineGraph<InhibitionOptions, InhibitionResult>({
  id: GRAPH_LB, label: "Lineweaver-Burk (1/rate against 1/[S], display only)", group: "assay_inhibition",
  analysis: ANALYSIS_INHIBITION,
  autoTitles: () => ({ x: "1/[Substrate]", y: "1/Rate" }),
  exportName: "lineweaver-burk", PlotPanel: lazyPart(panels, "LineweaverBurkPlot"),
});

export const inhibitionAssay: AssayModule = {
  id: "enzyme_inhibition",
  label: "Enzyme inhibition (mechanism and Ki)",
  description: "Rates against substrate at several inhibitor concentrations (one data set each, titled "
    + "with its concentration): the inhibition mechanism by AICc, Ki with its CI, Lineweaver-Burk for display.",
  tableType: "xy",
  tableName: "Inhibition kinetics",
  emptyTable: () => emptyLayout(inhibitionSample()),
  sampleTable: inhibitionSample,
  mainAnalysis: ANALYSIS_INHIBITION,
  analyses: [{ def: inhibitionAnalysis, types: ["xy"] }],
  graphs: [{ def: inhibitionGraph, types: ["xy"] }, { def: lineweaverGraph, types: ["xy"] }],
};
