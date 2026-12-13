// A randomised plate layout for a planned experiment (P-125): the form
// in Plan an experiment, the engine's randomisation list with the
// "plate" method (engine/opendose/plate_layout.py), and what is made from
// its result: one plate map per plate (groups as compounds, the controls
// as vehicle wells) that the plate map editor opens as a layout file,
// the balance in a sentence, and the method and seed for the study
// design record (P-61, project/studyDesign.ts). Pure, unit-tested.
import { layoutCsv } from "../sheets/assays/plate/layoutText.ts";
import type { PlateFormat, PlateMap } from "../sheets/assays/plate/model.ts";
import type { StudyDesign } from "../project/studyDesign.ts";

export interface PlateForm {
  plates: string;
  format: PlateFormat;
  /** Vehicle wells on each plate. */
  controls: string;
  avoidEdges: boolean;
  /** Blank: the engine draws one and reports it. */
  seed: string;
}

export const DEFAULT_PLATE_FORM: PlateForm = { plates: "2", format: 96, controls: "4", avoidEdges: false, seed: "" };

export interface PlateLayoutResult {
  error?: string;
  method: "plate";
  seed: number;
  groups: string[];
  replicates: number[];
  plates: number;
  format: PlateFormat;
  controls: number;
  control_name: string;
  avoid_edges: boolean;
  counts: Record<string, number[]>;
  layout: { plate: number; wells: { well: string; group: string; role: "sample" | "control" }[] }[];
  draws: number[];
  restricted: boolean;
}

const whole = (s: string) => (/^\s*\d+\s*$/.test(s) ? Number(s) : null);

/** The groups a planned experiment lays out: the groups typed, or every
 *  treatment × group cell of a two-factor plan ("Vehicle WT"). */
export function plannedGroups(groupText: string, rowText: string | null): string[] {
  const split = (s: string) => s.split(/[,;\n]+/).map((x) => x.trim()).filter(Boolean);
  const groups = split(groupText);
  if (rowText === null) return groups;
  const rows = split(rowText);
  return rows.flatMap((r) => groups.map((g) => `${r} ${g}`));
}

/** The engine options, or what to fix. */
export function plateOptions(f: PlateForm, groups: string[], perGroup: number | null):
  { error: string } | { options: Record<string, unknown> } {
  if (groups.length < 2) return { error: "Name at least two groups above." };
  if (new Set(groups).size !== groups.length) return { error: "Group names must differ." };
  if (perGroup === null || perGroup < 1) return { error: "Enter the independent units per group above." };
  const plates = whole(f.plates);
  if (plates === null || plates < 1) return { error: "Enter the number of plates (1 or more)." };
  const controls = whole(f.controls);
  if (controls === null) return { error: "Enter the vehicle wells per plate (0 or more)." };
  if (groups.includes("Vehicle") && controls > 0) {
    return { error: "A group is called Vehicle: set the vehicle wells per plate to 0, or rename the group." };
  }
  const o: Record<string, unknown> = {
    method: "plate", groups, replicates: perGroup, plates, format: f.format, controls,
    control_name: "Vehicle", avoid_edges: f.avoidEdges,
  };
  if (f.seed.trim()) {
    const seed = whole(f.seed);
    if (seed === null) return { error: "The seed must be a whole number (or blank for a new one)." };
    o.seed = seed;
  }
  return { options: o };
}

/** One plate map per plate: groups as compounds, controls as vehicle. */
export function layoutMaps(r: PlateLayoutResult): PlateMap[] {
  return r.layout.map((p) => Object.fromEntries(p.wells.map((w) => [w.well,
    w.role === "control" ? { role: "negative" as const } : { role: "sample" as const, compound: w.group }])));
}

/** Plate k's layout file (the CSV the plate map editor opens). */
export function plateCsv(r: PlateLayoutResult, k: number): string {
  return layoutCsv(layoutMaps(r)[k], r.format, "");
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "Each plate holds 3 wells of each group and 4 vehicle wells." */
export function balanceLine(r: PlateLayoutResult): string {
  const per = r.groups.map((g) => r.counts[g]);
  const same = per.every((c) => c.every((v) => v === per[0][0]));
  const ctrl = r.controls ? ` and ${plural(r.controls, "vehicle well")}` : "";
  const where = r.plates === 1 ? "The plate holds" : "Each plate holds";
  if (same) return `${where} ${plural(per[0][0], "well")} of each group${ctrl}.`;
  return `Wells per plate: ${r.groups.map((g) => `${g} ${r.counts[g].join(" + ")}`).join("; ")}`
    + `${r.controls ? `; vehicle ${r.controls} on each plate` : ""}. No group differs by more than one well between plates.`;
}

/** The method, as the study design record states it (ARRIVE item 4). */
export function designMethod(r: PlateLayoutResult): string {
  const plates = `${plural(r.plates, "plate")} of ${r.format} wells`;
  return `randomised plate layout (OpenDose): randomised complete blocks, one block per plate (${plates}`
    + `${r.avoid_edges ? ", outer wells left empty" : ""}), wells randomised within each plate and redrawn when a group `
    + "lay in one row, column or the edge (restricted randomisation)"
    + `${r.controls ? `, ${plural(r.controls, "vehicle well")} per plate in stratified positions` : ""}`;
}

/** The design record with this layout's randomisation filled in. */
export function withLayout(d: StudyDesign, r: PlateLayoutResult): StudyDesign {
  return { ...d, randomised: "yes", randomisationMethod: designMethod(r), seed: String(r.seed) };
}

/** Short codes for the grid: 1, 2 … per group, V for the vehicle. */
export function codes(r: PlateLayoutResult): Map<string, string> {
  return new Map([...r.groups.map((g, i): [string, string] => [g, String(i + 1)]), [r.control_name, "V"]]);
}
