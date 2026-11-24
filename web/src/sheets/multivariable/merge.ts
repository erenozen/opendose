// Merge with another table (P-79): join on an ID column, or append rows.
// A table-producing analysis: its results sheet reports what matched and
// what did not, and "Create the merged table" makes a linked table that
// follows both tables (the shell keeps a copy of the tables merged in, in
// the options: project/joinTables.ts syncMergeInputs). No engine call: a
// merge copies values, it computes none.
import {
  ANALYSIS_MV_MERGE, defaultMergeOptions, mergeOutcome, normalizeMergeOptions,
  type JoinReport, type MergeOptions,
} from "../../project/joinTables";
import { lazyPart } from "../lazy";
import { defineAnalysis } from "../types";

export interface MergeResult {
  error?: string;
  mode: MergeOptions["mode"];
  report?: JoinReport;
  appended?: { name: string; rows: number }[];
  /** Rows and columns of the merged table. */
  rows: number;
  columns: number;
}

const panels = () => import("./mergePanels");

export const mvMerge = defineAnalysis<MergeOptions, MergeResult>({
  id: ANALYSIS_MV_MERGE,
  label: "Merge with another table (join on an ID, or append rows)",
  short: "Merge",
  description: "Add the columns of another table by matching IDs, listing the IDs that "
    + "did not match, or append the rows of tables with the same columns.",
  sheetName: (t) => `Merge of ${t}`,
  defaultOptions: ({ table }) => defaultMergeOptions(table),
  normalizeOptions: (raw, { table }) => normalizeMergeOptions(raw, table),
  run: (_engine, table, options) => {
    const out = mergeOutcome(table, options);
    return {
      mode: options.mode,
      ...(out.error ? { error: out.error } : {}),
      ...(out.report ? { report: out.report } : {}),
      ...(out.appended ? { appended: out.appended } : {}),
      rows: out.table?.x.length ?? 0,
      columns: out.table?.datasets.length ?? 0,
    };
  },
  defaultGraph: null,
  ControlsPanel: lazyPart(panels, "MergeControls"),
  ResultsPanel: lazyPart(panels, "MergeResults"),
  derivedOnDemand: true,
  derivedTable: (_result, source, options) => mergeOutcome(source, options).table ?? null,
  derivedName: (t) => `${t} merged`,
});
