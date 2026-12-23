// Enzyme inhibition assay on an XY table: X = substrate concentration,
// one data set per inhibitor concentration (its title the
// concentration), replicate rates side by side. Engine:
// assay_inhibition.compare_inhibition (four models fitted globally,
// compared by AICc). Pure.
import { numericData } from "../../../project/table.ts";
import type { DataTableModel } from "../../../project/types.ts";

export const ANALYSIS_INHIBITION = "assay_enzyme_inhibition";
export const GRAPH_INHIBITION = "assay_enzyme_inhibition_curves";
export const GRAPH_LB = "assay_enzyme_inhibition_lb";

export type InhibitionOptions = Record<string, never>;
/* eslint-disable @typescript-eslint/no-explicit-any */
export type InhibitionResult = Record<string, any> & { error?: string };

/** The inhibitor concentration a data-set title states ("5 µM" -> 5). */
export function concentrationOf(name: string): number | null {
  const m = /[-+]?\d*\.?\d+(?:[eE][-+]?\d+)?/.exec(name);
  return m ? Number(m[0]) : null;
}

export function inhibitionPayload(t: DataTableModel) {
  return { analysis: "enzyme_inhibition", data: numericData(t), options: {} };
}

export function runInhibition(analyze: (p: object) => unknown, t: DataTableModel): InhibitionResult {
  const bad = t.datasets.filter((d) => !d.xError && concentrationOf(d.name) === null).map((d) => d.name || "(untitled)");
  if (bad.length) return { error: `Title each data set with its inhibitor concentration (e.g. 0, 5, 10); not a number: ${bad.join(", ")}` };
  return analyze(inhibitionPayload(t)) as InhibitionResult;
}

/** The rate of the preferred model at substrate S and inhibitor I. */
export function modelRate(model: string, p: Record<string, number>, S: number, I: number): number {
  switch (model) {
    case "competitive_inhibition": return p.Vmax * S / (p.Km * (1 + I / p.Ki) + S);
    case "noncompetitive_inhibition": return (p.Vmax / (1 + I / p.Ki)) * S / (p.Km + S);
    case "uncompetitive_inhibition": {
      const f = 1 + I / p.AlphaKi;
      return (p.Vmax / f) * S / (p.Km / f + S);
    }
    default: {
      const a = 1 + I / (p.Alpha * p.Ki);
      return (p.Vmax / a) * S / (p.Km * (1 + I / p.Ki) / a + S);
    }
  }
}
