// Radioligand binding assay on an XY table. Saturation: X = radioligand
// concentration, data sets Total and Nonspecific (replicates side by
// side) -> specific binding, Kd and Bmax. Competition: X = log[competitor]
// (M), one data set per competitor -> Ki (Cheng-Prusoff) with the
// radioligand concentration and Kd given. Engine: assay_binding. Pure.
import { numericData } from "../../../project/table.ts";
import type { DataTableModel } from "../../../project/types.ts";

export const ANALYSIS_BINDING = "assay_radioligand_binding";
export const GRAPH_BINDING = "assay_radioligand_binding_curve";

export interface BindingOptions {
  kind: "saturation" | "competition";
  /** Saturation: data sets holding total and nonspecific binding. */
  total: number;
  nonspecific: number;
  /** Competition: radioligand concentration and its Kd (same unit). */
  hotConc: string;
  hotKd: string;
}

export const DEFAULT_BINDING: BindingOptions = { kind: "saturation", total: 0, nonspecific: 1, hotConc: "", hotKd: "" };

export function normalizeBinding(raw: unknown): BindingOptions {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const int = (v: unknown, d: number) => (typeof v === "number" && v >= 0 ? Math.floor(v) : d);
  return {
    kind: o.kind === "competition" ? "competition" : "saturation",
    total: int(o.total, 0), nonspecific: int(o.nonspecific, 1),
    hotConc: typeof o.hotConc === "string" ? o.hotConc : "", hotKd: typeof o.hotKd === "string" ? o.hotKd : "",
  };
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export type BindingResult = Record<string, any> & { error?: string };

export function bindingPayload(t: DataTableModel, o: BindingOptions) {
  const num = (s: string) => (s.trim() === "" ? null : Number(s));
  return {
    analysis: "radioligand_binding", data: numericData(t),
    options: o.kind === "competition"
      ? { kind: "competition", hot_nm: num(o.hotConc), hot_kd_nm: num(o.hotKd) }
      : { kind: "saturation", total: o.total, nonspecific: o.nonspecific },
  };
}
