// Clonogenic (colony formation) survival assay (assay module). Input: a
// multiple-variables table, one row per flask (condition, dose, cells
// seeded, colonies); analysis: engine assay_clonogenic (plating
// efficiency, surviving fractions, linear-quadratic fit, SF2, α/β, dose
// enhancement ratio); graph: the survival curves on a log axis.
import { lazyPart } from "../../lazy";
import { defineAnalysis, defineGraph } from "../../types";
import type { AssayModule } from "../index";
import { emptyLayout } from "../kit/columns";
import {
  ANALYSIS_CLONOGENIC, DEFAULT_CLONO, GRAPH_CLONOGENIC, normalizeClono, runClono,
  type ClonoOptions, type ClonoResult,
} from "./model";
import { clonoSample } from "./sample";

const panels = () => import("./panels");

export const clonoAnalysis = defineAnalysis<ClonoOptions, ClonoResult>({
  id: ANALYSIS_CLONOGENIC,
  label: "Clonogenic survival: plating efficiency, SF, linear-quadratic fit",
  short: "Clonogenic survival",
  description: "Plating efficiency, surviving fraction per dose, the linear-quadratic fit (α, β, "
    + "α/β, SF2) and the dose enhancement ratio of each condition against the control.",
  sheetName: (t) => `Clonogenic survival of ${t}`,
  defaultOptions: () => ({ ...DEFAULT_CLONO }),
  normalizeOptions: (raw) => normalizeClono(raw),
  run: (engine, table, options) => runClono((p) => engine.analyze(p), table, options),
  defaultGraph: GRAPH_CLONOGENIC,
  ControlsPanel: lazyPart(panels, "ClonoControls"),
  ResultsPanel: lazyPart(panels, "ClonoResults"),
  MethodsPanel: lazyPart(panels, "ClonoMethods"),
});

export const clonoGraph = defineGraph<ClonoOptions, ClonoResult>({
  id: GRAPH_CLONOGENIC,
  label: "Survival curves (surviving fraction, log axis)",
  group: "assay_clonogenic",
  analysis: ANALYSIS_CLONOGENIC,
  autoTitles: () => ({ x: "Dose (Gy)", y: "Surviving fraction" }),
  exportName: "clonogenic-survival",
  PlotPanel: lazyPart(panels, "ClonoPlot"),
});

export const clonogenicAssay: AssayModule = {
  id: "clonogenic",
  label: "Clonogenic survival (colony formation)",
  description: "One row per flask: condition, dose, cells seeded and colonies. Plating efficiency, "
    + "surviving fractions, the linear-quadratic fit (α, β, α/β, SF2) and the dose enhancement ratio.",
  tableType: "multivariable",
  tableName: "Colony counts",
  emptyTable: () => emptyLayout(clonoSample()),
  sampleTable: clonoSample,
  mainAnalysis: ANALYSIS_CLONOGENIC,
  analyses: [{ def: clonoAnalysis, types: ["multivariable"] }],
  graphs: [{ def: clonoGraph, types: ["multivariable"] }],
};
