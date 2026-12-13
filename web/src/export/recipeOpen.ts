// Reopening a graph from an exported file that carries its recipe
// (P-112). A page drop of one SVG, PNG or PDF calls openRecipeFile; the
// host (RecipeOpenHost.tsx) reads it here and adds the graph's sheets to
// the open project as "Add from project…" does.
import { projectFromJson } from "../project/persist.ts";
import type { IdFactory } from "../project/ids.ts";
import type { ExportPrefs, Project, ProjectPrefs } from "../project/types.ts";
import { fileRecipe, parseRecipe, type JournalPick, type RecipeTheme } from "./recipe.ts";
import { sanitizeExport } from "./settings.ts";

const EVENT = "opendose-open-recipe";

export function openRecipeFile(file: File): void {
  window.dispatchEvent(new CustomEvent<File>(EVENT, { detail: file }));
}

export function onOpenRecipeFile(fn: (file: File) => void): () => void {
  const h = (e: Event) => fn((e as CustomEvent<File>).detail);
  window.addEventListener(EVENT, h);
  return () => window.removeEventListener(EVENT, h);
}

export interface OpenedRecipe {
  project: Project;
  /** The graph's id in `project`. */
  graphId: string;
  export: ExportPrefs | null;
  journal: JournalPick | null;
  /** The theme the file was exported in (null in older recipes). */
  theme: RecipeTheme | null;
}

/** The recipe of an exported file, checked against the published project
 *  schema and read like a project file; null when the file has none.
 *  Throws a sentence the user can read when the recipe is damaged. */
export async function readRecipeFile(name: string, bytes: Uint8Array,
  ctx: { prefs: ProjectPrefs; ids: IdFactory }): Promise<OpenedRecipe | null> {
  const inflate = /^%PDF-/.test(new TextDecoder().decode(bytes.subarray(0, 5)))
    ? (await import("fflate")).unzlibSync : undefined;
  const text = fileRecipe(name, bytes, inflate);
  if (text === null) return null;
  const payload = parseRecipe(text);
  const { validate } = await import("../project/projectSchemaValidate.js");
  if (!validate(payload.project)) {
    const at = validate.errors?.[0];
    throw new Error(`its recipe does not match the OpenDose project format (${at?.instancePath || "/"} ${at?.message ?? ""})`.replace(/ \)$/, ")"));
  }
  const raw = payload.project as { selected?: unknown; prefs?: { export?: unknown } };
  const project = projectFromJson(raw, ctx);
  const graph = project.sheets.find((s) => s.id === raw.selected && s.kind === "graph");
  if (!graph) throw new Error("its recipe holds no graph");
  return {
    project, graphId: graph.id, journal: payload.journal, theme: payload.theme,
    export: raw.prefs?.export ? sanitizeExport(raw.prefs.export) : null,
  };
}
