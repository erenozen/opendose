// Radioligand binding assay (assay module). Input: an XY table; saturation
// (total and nonspecific binding against radioligand concentration ->
// specific binding, Kd, Bmax) or competition (binding against
// log[competitor] -> Ki by Cheng-Prusoff, IC50). Engine assay_binding.
import { lazyPart } from "../../lazy";
import { defineAnalysis, defineGraph } from "../../types";
import type { AssayModule } from "../index";
import { emptyLayout } from "../kit/columns";
import {
  ANALYSIS_BINDING, bindingPayload, DEFAULT_BINDING, GRAPH_BINDING, normalizeBinding,
  type BindingOptions, type BindingResult,
} from "./model";
import { bindingSample } from "./sample";

const panels = () => import("./panels");

export const bindingAnalysis = defineAnalysis<BindingOptions, BindingResult>({
  id: ANALYSIS_BINDING,
  label: "Radioligand binding: Kd and Bmax, or Ki (Cheng-Prusoff)",
  short: "Radioligand binding",
  description: "Saturation: specific = total − nonspecific binding, Kd and Bmax. Competition: Ki from the "
    + "one-site model with the radioligand's concentration and Kd, and IC50.",
  sheetName: (t) => `Binding of ${t}`,
  defaultOptions: () => ({ ...DEFAULT_BINDING }),
  normalizeOptions: (raw) => normalizeBinding(raw),
  run: (engine, table, options) => engine.analyze(bindingPayload(table, options)) as BindingResult,
  defaultGraph: GRAPH_BINDING,
  ControlsPanel: lazyPart(panels, "BindingControls"),
  ResultsPanel: lazyPart(panels, "BindingResults"),
  MethodsPanel: lazyPart(panels, "BindingMethods"),
});

export const bindingGraph = defineGraph<BindingOptions, BindingResult>({
  id: GRAPH_BINDING, label: "Binding curves", group: "assay_binding", analysis: ANALYSIS_BINDING,
  autoTitles: (t) => ({ x: t.xTitle && t.xTitle !== "X" ? t.xTitle : "[Radioligand]", y: t.yTitle || "Binding" }),
  exportName: "radioligand-binding", PlotPanel: lazyPart(panels, "BindingPlot"),
});

export const bindingAssay: AssayModule = {
  id: "radioligand_binding",
  label: "Radioligand binding (saturation, competition)",
  description: "Saturation: total and nonspecific binding against radioligand concentration → specific "
    + "binding, Kd and Bmax. Competition: binding against log[competitor] → Ki (Cheng-Prusoff).",
  tableType: "xy",
  tableName: "Binding",
  emptyTable: () => emptyLayout(bindingSample()),
  sampleTable: bindingSample,
  mainAnalysis: ANALYSIS_BINDING,
  analyses: [{ def: bindingAnalysis, types: ["xy"] }],
  graphs: [{ def: bindingGraph, types: ["xy"] }],
};
