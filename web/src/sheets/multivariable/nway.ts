// Factorial ANOVA with two to six factors from a long multiple-variables
// table (P-130): an outcome column and factor columns, the full factorial
// model with Type III sums of squares (sum-to-zero coding), comparisons of
// each factor's marginal means and contrasts over the cell means chosen by
// ticking two sets of cells (engine handler nway_anova,
// engine/opendose/nway.py). Pure (no React, no engine import): unit-tested
// in __tests__/nway.test.ts.
import { parseCell, withExclusionsBlanked } from "../../project/table.ts";
import type { DataTableModel } from "../../project/types.ts";
import { contrastsOption, normalizeContrasts, type CustomContrast } from "../common/customContrasts.ts";
import { duplicateNames, variableName } from "./model.ts";

// Ids are stored in project files: never rename them.
export const ANALYSIS_MV_NWAY = "mv_nway_anova";
export const MAX_NWAY_FACTORS = 6;

export type NwayComparisons = "none" | "tukey" | "dunnett" | "bonferroni" | "sidak" | "holm_sidak" | "fisher";

export const NWAY_COMPARISON_LABELS: Record<NwayComparisons, string> = {
  none: "No multiple comparisons",
  tukey: "Tukey (every pair)",
  dunnett: "Dunnett (each level vs. the first)",
  sidak: "Šídák",
  holm_sidak: "Holm-Šídák",
  bonferroni: "Bonferroni",
  fisher: "Fisher's LSD (no correction)",
};

export interface NwayOptions {
  outcome: string;
  /** In model order: the first varies slowest in the cell list. */
  factors: string[];
  comparisons: NwayComparisons;
  /** Factors whose marginal means are compared; absent = every factor. */
  compareFactors?: string[];
  customContrasts?: CustomContrast[];
  ciLevel: number;
}

const OUTCOME_RE = /value|response|weight|volume|level|signal|intensity|measure|outcome|area|count|y$/i;

/** A column holding text (categorical, or any value that is no number). */
function isText(t: DataTableModel, i: number): boolean {
  const d = t.datasets[i];
  return d.varType === "categorical"
    || d.rows.some((r) => (r[0] ?? "").trim() !== "" && parseCell(r[0] ?? "") === null);
}

/** First guess: a numeric outcome (by name), the text columns as factors. */
export function defaultNway(table: DataTableModel): NwayOptions {
  const names = table.datasets.map((_, i) => variableName(table, i));
  const cont = names.filter((_, i) => !isText(table, i));
  const cat = names.filter((_, i) => isText(table, i));
  return {
    outcome: cont.find((n) => OUTCOME_RE.test(n)) ?? cont[0] ?? "",
    factors: cat.slice(0, MAX_NWAY_FACTORS),
    comparisons: "tukey",
    ciLevel: 0.95,
  };
}

export function normalizeNway(raw: unknown, table: DataTableModel): NwayOptions {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const d = defaultNway(table);
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x !== "") : null);
  const comparisons = typeof o.comparisons === "string" && o.comparisons in NWAY_COMPARISON_LABELS
    ? o.comparisons as NwayComparisons : d.comparisons;
  const compare = list(o.compareFactors);
  const contrasts = normalizeContrasts(o.customContrasts);
  return {
    outcome: typeof o.outcome === "string" ? o.outcome : d.outcome,
    factors: (list(o.factors) ?? d.factors).filter((f, i, a) => a.indexOf(f) === i).slice(0, MAX_NWAY_FACTORS),
    comparisons,
    ...(compare ? { compareFactors: compare } : {}),
    ...(contrasts.length ? { customContrasts: contrasts } : {}),
    ciLevel: typeof o.ciLevel === "number" && o.ciLevel > 0 && o.ciLevel < 1 ? o.ciLevel : d.ciLevel,
  };
}

/** Rows the engine keeps (a number in the outcome, every factor filled),
 *  each as its factor labels: the same rule as nway.nway_long. */
function completeRows(table: DataTableModel, o: NwayOptions): string[][] {
  const t = withExclusionsBlanked(table);
  const names = t.datasets.map((_, i) => variableName(t, i));
  const col = (n: string) => t.datasets[names.indexOf(n)]?.rows.map((r) => (r[0] ?? "").trim()) ?? [];
  const y = col(o.outcome);
  const fs = o.factors.map(col);
  const out: string[][] = [];
  y.forEach((v, r) => {
    if (!v || parseCell(v) === null) return;
    const labs = fs.map((c) => c[r] ?? "");
    if (labs.some((x) => !x)) return;
    out.push(labs);
  });
  return out;
}

/** Each factor's levels in order of first appearance among the rows the
 *  engine keeps. */
export function nwayLevels(table: DataTableModel, o: NwayOptions): string[][] {
  const rows = completeRows(table, o);
  return o.factors.map((_, f) => {
    const seen: string[] = [];
    for (const r of rows) if (!seen.includes(r[f])) seen.push(r[f]);
    return seen;
  });
}

/** The cell names in the engine's order (the first factor slowest), as the
 *  custom contrasts' coefficients are listed. */
export function cellNames(levels: string[][]): string[] {
  return levels.reduce<string[]>((acc, lv) => (acc.length ? acc.flatMap((a) => lv.map((l) => `${a} / ${l}`)) : [...lv]), []);
}

/** Each cell as {factor: level}, in the engine's order: what a custom
 *  contrast stores next to its coefficients. */
export function cellLabels(factors: string[], levels: string[][]): Record<string, string>[] {
  return levels.reduce<Record<string, string>[]>((acc, lv, f) => (f === 0
    ? lv.map((l) => ({ [factors[0]]: l }))
    : acc.flatMap((a) => lv.map((l) => ({ ...a, [factors[f]]: l })))), []);
}

const cellText = (c: Record<string, string>, factors: string[]) => factors.map((f) => `${f} ${c[f]}`).join(" / ");
const listed = (xs: string[]) => `${xs.slice(0, 4).join("; ")}${xs.length > 4 ? ` and ${xs.length - 4} more` : ""}`;

export interface RefusedContrast { name: string; reason: string }

/** A stored contrast's coefficients over the current cells, matched by the
 *  cell labels it was built on (so reordered levels or factors still hit
 *  the same cells), or why it cannot be tested: a cell it names that the
 *  table no longer has, or a cell the table now has that it does not name.
 *  Never matched by place. */
export function mapContrast(c: CustomContrast, factors: string[], levels: string[][]):
  { coefficients: number[]; reason?: undefined } | { coefficients?: undefined; reason: string } {
  if (!c.cells || c.cells.length !== c.coefficients.length) {
    return { reason: "it was saved without the cells it compares; add it again" };
  }
  const now = cellLabels(factors, levels);
  const key = (x: Record<string, string>) => factors.map((f) => x[f] ?? "\u0000").join("\u0001");
  const fits = (x: Record<string, string>) => Object.keys(x).length === factors.length && factors.every((f) => f in x);
  const at = new Map(now.map((x, i) => [key(x), i]));
  const saved = new Set(c.cells.filter(fits).map(key));
  const gone = c.cells.filter((x) => !fits(x) || !at.has(key(x)));
  if (gone.length) {
    const names = gone.map((x) => Object.entries(x).map(([f, l]) => `${f} ${l}`).join(" / "));
    return { reason: `the table no longer has ${gone.length === 1 ? "the cell" : `${gone.length} of the cells`} it `
      + `compares: ${listed(names)}; add it again over the current cells` };
  }
  const added = now.filter((x) => !saved.has(key(x)));
  if (added.length) {
    return { reason: `the table now has ${added.length === 1 ? "a cell" : `${added.length} cells`} it does not `
      + `cover: ${listed(added.map((x) => cellText(x, factors)))}; add it again over the current cells` };
  }
  const coefficients = now.map(() => 0);
  c.cells.forEach((x, i) => { coefficients[at.get(key(x))!] = c.coefficients[i]; });
  return { coefficients };
}

type Built = { payload: Record<string, unknown>; refused: RefusedContrast[]; error?: undefined }
  | { payload?: undefined; refused?: undefined; error: string };

export function nwayPayload(table: DataTableModel, o: NwayOptions): Built {
  const names = table.datasets.map((_, i) => variableName(table, i));
  const dup = duplicateNames(table);
  if (dup.length) return { error: `Two or more variables are called “${dup[0]}”; give each variable a unique name` };
  if (!o.outcome || !names.includes(o.outcome)) return { error: "Choose the outcome (the measured value)" };
  const factors = o.factors.filter((f) => names.includes(f));
  if (factors.length < 2) return { error: "Tick two or more factors (the conditions each value was measured under)" };
  if (factors.length > MAX_NWAY_FACTORS) return { error: `Tick at most ${MAX_NWAY_FACTORS} factors` };
  if (factors.includes(o.outcome)) return { error: "The outcome cannot also be a factor" };
  const t = withExclusionsBlanked(table);
  const column = (n: string, numeric: boolean) => t.datasets[names.indexOf(n)].rows.map((row) => {
    const v = (row[0] ?? "").trim();
    if (!v) return null;
    return numeric ? parseCell(v) : v;
  });
  const compare = (o.compareFactors ?? factors).filter((f) => factors.includes(f));
  const levels = nwayLevels(table, { ...o, factors });
  const refused: RefusedContrast[] = [];
  const contrasts = (o.customContrasts ?? []).flatMap((c): CustomContrast[] => {
    const m = mapContrast(c, factors, levels);
    if (m.reason !== undefined) {
      refused.push({ name: c.name, reason: m.reason });
      return [];
    }
    return [{ name: c.name, planned: c.planned, coefficients: m.coefficients }];
  });
  return {
    refused,
    payload: {
      analysis: "nway_anova",
      data: { variables: [{ name: o.outcome, values: column(o.outcome, true) },
        ...factors.map((n) => ({ name: n, values: column(n, false) }))] },
      options: {
        outcome: o.outcome, factors, ci_level: o.ciLevel,
        ...(o.comparisons !== "none" && compare.length
          ? { comparisons: o.comparisons === "fisher" ? "none" : o.comparisons, comparison_factors: compare } : {}),
        ...contrastsOption(contrasts),
      },
    },
  };
}

export interface Engine { analyze: (payload: unknown) => unknown }

/** The engine's result, or { error }; a contrast whose cells the table no
 *  longer matches is listed with the reason (refused_contrasts), never
 *  tested on other cells and never silently dropped. */
export function runNway(engine: Engine, table: DataTableModel, o: NwayOptions): Record<string, unknown> {
  const b = nwayPayload(table, o);
  if (b.error !== undefined) return { error: b.error };
  const r = engine.analyze(b.payload) as Record<string, unknown>;
  if (!r || r.error) return r;
  return b.refused.length ? { ...r, refused_contrasts: b.refused } : r;
}
