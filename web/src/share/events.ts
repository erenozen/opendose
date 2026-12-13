// Commands of the sharing package, callable from anywhere (header, sheet
// menus, info popover) without threading props: each dispatches a window
// event that <ShareHost> (mounted once in App) answers.
import type { PptxScope } from "../export/pptx.ts";

export const SHARE_EVENT = "opendose-share";

export type ShareRequest =
  | { kind: "link"; dataId?: string }      // share the project, or one family
  | { kind: "bundle" }                     // download the export bundle
  | { kind: "eln" }                        // the bundle as an .eln file (P-128)
  | { kind: "eln-copy"; graphId: string }  // one graph's figure, legend, results, methods (P-128)
  | { kind: "xlsx" }                       // tables and results as one Excel workbook
  | { kind: "stats"; format: StatsFormat }  // one statistics table of every analysis (P-66)
  | { kind: "pzfx"; dataId?: string }      // data tables as a .pzfx file (all, or one)
  | { kind: "validation"; scope?: ValidationFor }  // open the validation page
  | { kind: "privacy" }                    // open "Your data and privacy"
  | { kind: "pptx"; from?: string | null; scope?: PptxScope }  // graphs to PowerPoint
  | { kind: "replay"; dataId?: string }    // apply the project to new data
  | { kind: "batch"; dataId?: string }     // one family per file (P-78)
  | RecipeImportRequest;                    // import files with a recipe

/** "How this is validated" on a results sheet: the page opens filtered to
 *  the checks of this analysis (share/validationIndex.ts). */
export interface ValidationFor { analysisId: string; options?: unknown }

export function requestShare(req: ShareRequest): void {
  window.dispatchEvent(new CustomEvent<ShareRequest>(SHARE_EVENT, { detail: req }));
}

/** Files dropped (several CSVs, a zip) to import with a recipe; `fresh`
 *  starts a new project with the table (several files dropped on the page). */
export interface RecipeImportRequest { kind: "recipe"; files: File[]; fresh?: boolean }

export const openRecipeImport = (files: File[], opts: { fresh?: boolean } = {}) =>
  requestShare({ kind: "recipe", files, ...opts });
export const openShareLink = (dataId?: string) => requestShare({ kind: "link", dataId });
export const exportBundle = () => requestShare({ kind: "bundle" });
/** The export bundle as an .eln file (RO-Crate) for an electronic lab
 *  notebook to import (export/eln.ts, P-128). */
export const exportEln = () => requestShare({ kind: "eln" });
/** "Copy for ELN": the graph's figure, legend, results sentence and
 *  methods as one rich-text clipboard item (P-128). */
export const copyForEln = (graphId: string) => requestShare({ kind: "eln-copy", graphId });
/** Every data table and results sheet as one .xlsx workbook (P-64). */
export const exportWorkbook = () => requestShare({ kind: "xlsx" });
/** The statistics table of every analysis as CSV, Excel or a Word table
 *  on the clipboard (report/statsTable.ts, P-66). */
export type StatsFormat = "csv" | "xlsx" | "word";
export const exportStatsTable = (format: StatsFormat) => requestShare({ kind: "stats", format });
export const exportPzfxFile = (dataId?: string) => requestShare({ kind: "pzfx", dataId });
export const openValidation = (scope?: ValidationFor) =>
  requestShare(scope ? { kind: "validation", scope } : { kind: "validation" });
export const openPrivacy = () => requestShare({ kind: "privacy" });
/** "Export graphs to PowerPoint (.pptx)…" (export/PptxDialog). */
export const openPptxExport = (from?: string | null, scope?: PptxScope) =>
  requestShare({ kind: "pptx", from, scope });
/** "Apply to new data…" (share/ReplayDialog), optionally for one table. */
export const openReplay = (dataId?: string) => requestShare({ kind: "replay", dataId });
/** "Run on many files…" (share/BatchDialog): a family or a template, one
 *  family per file, and a summary table (P-78). */
export const openBatch = (dataId?: string) => requestShare({ kind: "batch", dataId });
