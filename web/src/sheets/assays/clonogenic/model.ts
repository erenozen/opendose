// Clonogenic (colony formation) survival assay on a multiple-variables
// table: one row per flask / well with its condition, dose, cells seeded
// and colonies counted. Options, columns and the engine payload
// (assay_clonogenic.clonogenic). Pure, unit-tested.
import type { DataTableModel } from "../../../project/types.ts";
import {
  filledRows, numberColumn, resolveColumns, textColumn, type ColumnChoice, type RoleSpec,
} from "../kit/columns.ts";

export const ANALYSIS_CLONOGENIC = "assay_clonogenic";
export const GRAPH_CLONOGENIC = "assay_clonogenic_curve";

type Role = "condition" | "dose" | "seeded" | "colonies";
export const CLONO_ROLES: RoleSpec<Role>[] = [
  { key: "condition", label: "Condition", required: false, patterns: [/^(condition|group|treatment|cell line)/i] },
  { key: "dose", label: "Dose", required: true, patterns: [/dose|gy\b|radiation/i] },
  { key: "seeded", label: "Cells seeded", required: true, patterns: [/seed|plated|cells/i] },
  { key: "colonies", label: "Colonies", required: true, patterns: [/colon|count/i] },
];

export interface ClonoOptions {
  columns: ColumnChoice<Role>;
  /** Condition the dose enhancement ratio is computed against. */
  control: string;
  /** Surviving fraction at which doses are compared (DER). */
  level: number;
}

export const DEFAULT_CLONO: ClonoOptions = { columns: {}, control: "", level: 0.1 };

export function normalizeClono(raw: unknown): ClonoOptions {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const lv = typeof o.level === "number" && o.level > 0 && o.level < 1 ? o.level : 0.1;
  return {
    columns: o.columns && typeof o.columns === "object" ? o.columns as ColumnChoice<Role> : {},
    control: typeof o.control === "string" ? o.control : "",
    level: lv,
  };
}

/** Conditions (in table order) with their rows. */
export function clonoConditions(t: DataTableModel, o: ClonoOptions) {
  const idx = resolveColumns(t, CLONO_ROLES, o.columns);
  const cond = idx.condition >= 0 ? textColumn(t, idx.condition) : t.x.map(() => "All");
  const dose = numberColumn(t, idx.dose), seeded = numberColumn(t, idx.seeded),
    col = numberColumn(t, idx.colonies);
  const names: string[] = [];
  const by = new Map<string, { dose: number; seeded: number; colonies: number }[]>();
  for (const r of filledRows(t, [idx.dose, idx.seeded, idx.colonies])) {
    if (dose[r] === null || seeded[r] === null || col[r] === null) continue;
    const name = cond[r] || "All";
    if (!by.has(name)) { by.set(name, []); names.push(name); }
    by.get(name)!.push({ dose: dose[r]!, seeded: seeded[r]!, colonies: col[r]! });
  }
  return { idx, conditions: names.map((name) => ({ name, rows: by.get(name)! })) };
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export type ClonoResult = Record<string, any> & { error?: string };

export function clonoPayload(t: DataTableModel, o: ClonoOptions) {
  const { conditions } = clonoConditions(t, o);
  const ci = Math.max(0, conditions.findIndex((c) => c.name === o.control));
  return { analysis: "clonogenic", data: { conditions }, options: { control_index: ci, level: o.level } };
}

export function runClono(analyze: (p: object) => unknown, t: DataTableModel, o: ClonoOptions): ClonoResult {
  const { idx, conditions } = clonoConditions(t, o);
  const missing = CLONO_ROLES.filter((s) => s.required && idx[s.key] < 0).map((s) => s.label);
  if (missing.length) return { error: `Choose the column for: ${missing.join(", ")}` };
  if (!conditions.length) return { error: "Enter dose, cells seeded and colonies on each row" };
  return analyze(clonoPayload(t, o)) as ClonoResult;
}
