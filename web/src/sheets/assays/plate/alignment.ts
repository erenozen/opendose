// Wells of one kind lined up with the plate (P-125): every vehicle well
// in one column, a compound's wells all in one row, the controls all on
// the outer edge. A row, column or edge effect (evaporation, temperature,
// reader drift) is then read as the effect of that kind of well: the two
// are confounded. The rule matches the engine's restricted randomisation
// (engine/opendose/plate_layout.py aligned): two or more wells all in one
// row, all in one column, or all on the edge. Sources: Malo et al. 2006,
// Nat Biotechnol 24:167 (positional effects); Lundholt et al. 2003,
// J Biomol Screen 8:566 (edge effects). Pure, unit-tested.
import { dims, parseWell, ROW_LETTERS, type PlateFormat, type PlateMap, type WellInfo } from "./model.ts";

export type Alignment = "row" | "column" | "edge";

export interface AlignedKind {
  /** "Vehicle", "Drug A", "Blank" … */
  label: string;
  wells: number;
  where: Alignment;
  /** "row B", "column 1", "the outer edge". */
  place: string;
}

const KIND: Record<WellInfo["role"], string> = {
  blank: "Blank", negative: "Vehicle", positive: "Positive control", sample: "", empty: "",
};

/** The kind a well counts as: its control role, or its compound (every
 *  concentration of a compound together). */
export function wellKind(w: WellInfo): string {
  if (w.role === "sample") return w.compound ?? "Sample";
  return KIND[w.role];
}

/** How positions line up with a plate of nr x nc, or null. */
export function alignment(positions: [number, number][], nr: number, nc: number): Alignment | null {
  if (positions.length < 2) return null;
  if (new Set(positions.map((p) => p[0])).size === 1) return "row";
  if (new Set(positions.map((p) => p[1])).size === 1) return "column";
  if (positions.every(([r, c]) => r === 0 || c === 0 || r === nr - 1 || c === nc - 1)) return "edge";
  return null;
}

/** The kinds of well in a map that line up with a row, a column or the edge. */
export function alignedKinds(map: PlateMap, format: PlateFormat): AlignedKind[] {
  const [nr, nc] = dims(format);
  const byKind = new Map<string, [number, number][]>();
  for (const [name, w] of Object.entries(map)) {
    const kind = wellKind(w);
    const at = parseWell(name);
    if (!kind || !at) continue;
    byKind.set(kind, [...(byKind.get(kind) ?? []), at]);
  }
  const out: AlignedKind[] = [];
  for (const [label, at] of byKind) {
    const where = alignment(at, nr, nc);
    if (!where) continue;
    const place = where === "row" ? `row ${ROW_LETTERS[at[0][0]]}`
      : where === "column" ? `column ${at[0][1] + 1}` : "the outer edge";
    out.push({ label, wells: at.length, where, place });
  }
  return out;
}

/** One sentence on the aligned kinds, or null when none line up. */
export function alignmentNote(kinds: AlignedKind[]): string | null {
  if (!kinds.length) return null;
  const parts = kinds.map((k) => `${k.label} (${k.wells} wells, ${k.place})`);
  const list = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
  return `${list} ${kinds.length === 1 ? "lines" : "line"} up with the plate: a row, column or edge effect `
    + `would be read as ${kinds.length === 1 ? "its" : "their"} effect. Spread the wells over the plate, or make a `
    + "randomised layout in Plan an experiment.";
}
