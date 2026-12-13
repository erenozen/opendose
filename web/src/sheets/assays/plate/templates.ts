// Plate layouts the user saved as templates: kept in this browser
// (localStorage), next to the built-in ones. Storage can be missing or
// refuse (private windows); every access is guarded.
import type { Project } from "../../../project/types.ts";
import {
  BUILTIN_TEMPLATES, normalizePlateOptions, parseWell, type PlateFormat, type PlateMap, type PlateTemplate,
} from "./model.ts";

const KEY = "opendose-plate-layouts";

export function savedTemplates(): PlateTemplate[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "[]") as unknown;
    if (!Array.isArray(raw)) return [];
    return raw.flatMap((t: unknown) => {
      const o = (t && typeof t === "object" ? t : {}) as Record<string, unknown>;
      if (typeof o.name !== "string" || !o.name.trim()) return [];
      const opts = normalizePlateOptions({ wells: o.wells, format: o.format });
      return [{
        id: `saved:${o.name}`, name: o.name, saved: true,
        description: typeof o.description === "string" ? o.description : "Saved layout",
        format: opts.format, wells: opts.wells,
      }];
    });
  } catch {
    return [];
  }
}

/** Save (or replace) a layout under a name; false when the browser
 *  would not store it. */
export function saveTemplate(name: string, format: PlateFormat, wells: PlateMap): boolean {
  try {
    const list = savedTemplates().filter((t) => t.name !== name)
      .map((t) => ({ name: t.name, format: t.format, wells: t.wells, description: t.description }));
    list.push({ name, format, wells, description: `Saved layout (${format} wells)` });
    localStorage.setItem(KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

export function deleteTemplate(name: string): void {
  try {
    const list = savedTemplates().filter((t) => t.name !== name)
      .map((t) => ({ name: t.name, format: t.format, wells: t.wells, description: t.description }));
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch { /* storage unavailable */ }
}

export function allTemplates(): PlateTemplate[] {
  return [...BUILTIN_TEMPLATES, ...savedTemplates()];
}

/** Layouts the open project already carries (P-115): the plate map of
 *  each plate QC sheet (and of each of its plates, when they differ) and
 *  the plate map saved with an import recipe. They travel with the
 *  project file and its share links. A map already listed (the same wells
 *  on another sheet, plate or recipe) is listed once. */
export function projectTemplates(p: Pick<Project, "sheets" | "recipes">): PlateTemplate[] {
  const out: PlateTemplate[] = [];
  const seen = new Set<string>();
  const fresh = (format: PlateFormat, wells: PlateMap) => {
    const key = JSON.stringify([format, Object.keys(wells).sort().map((w) => [w, wells[w]])]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  };
  for (const s of p.sheets) {
    if (s.kind !== "results" || s.analysis !== "assay_plate") continue;
    const o = normalizePlateOptions(s.options);
    const own = Object.keys(o.plateMaps ?? {}).sort((a, b) => Number(a) - Number(b));
    const maps: [string, string, PlateMap][] = [
      ["", "", o.wells], ...own.map((k): [string, string, PlateMap] => [`:${k}`, `, plate ${k}`, o.plateMaps![k]])];
    for (const [key, which, wells] of maps) {
      if (!Object.keys(wells).length || !fresh(o.format, wells)) continue;
      const label = own.length && !key ? ", plate 1" : which;
      out.push({ id: `project:${s.id}${key}`, name: `${s.name}${label} (in this project)`, project: true,
        description: `The plate map of “${s.name}”${label} in this project.`, format: o.format, wells });
    }
  }
  for (const r of p.recipes ?? []) {
    const raw = (r.spec as { plateMap?: unknown }).plateMap;
    if (!raw) continue;
    const o = normalizePlateOptions({ wells: raw, format: 384 });
    if (!Object.keys(o.wells).length) continue;
    const format: PlateFormat = Object.keys(o.wells).some((w) => {
      const x = parseWell(w);
      return !!x && (x[0] > 7 || x[1] > 11);
    }) ? 384 : 96;
    if (!fresh(format, o.wells)) continue;
    out.push({ id: `recipe:${r.id}`, name: `${r.name} (recipe in this project)`, project: true,
      description: `The plate map saved with the import recipe “${r.name}” in this project.`, format, wells: o.wells });
  }
  return out;
}
