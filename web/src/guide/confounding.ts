// A group that coincides with a day, plate or run (P-125): when every KO
// sample ran on day 2 and day 2 held nothing else, the difference between
// the days cannot be told apart from the effect of KO, and no analysis
// can separate them (Leek et al. 2010, Nat Rev Genet 11:733). The remedy
// is in the design: every group in every batch, the batch as a block
// (Festing 2014, ILAR J 55:472).
//
// Where batches are found:
//  - a multiple-variables table: a column headed day, date, plate, batch,
//    run, experiment, session, operator, cage, litter, block or lot; the
//    groups are its other text columns with 2 to 12 levels, each level on
//    two or more rows;
//  - a grouped table whose row titles all name a batch ("Day 1", "Plate 2",
//    "Run 3"); the groups are the data sets.
// A level is confounded when every row it is on lies in batches that hold
// no other level. A level missing from a batch the others ran in is noted
// (separable, but only with the batch in the model).
//
// Pure; unit-tested in __tests__/confounding.test.ts.
import type { DataTableModel } from "../project/types.ts";
import type { Chip } from "./checks.ts";
import { SRC } from "./sources.ts";

const BATCH_HEADER = /^(day|days|date|assay date|run date|plate|plate id|batch|run|experiment|exp|session|operator|cage|litter|block|lot)(\s*(no\.?|number|id|#))?$/i;
const BATCH_TITLE = /^(day|plate|run|batch|experiment|exp|session|block|cage|litter|lot)\b[\s_.:#-]*\S+/i;

export interface Pair { group: string; batch: string }

export interface Confounding {
  /** Levels whose every row is in batches that hold no other level. */
  confounded: { group: string; batches: string[] }[];
  /** Levels absent from a batch that holds other levels. */
  missing: { group: string; batch: string }[];
  groups: number;
  batches: number;
}

/** How the levels of a factor sit in the batches (rows with both set). */
export function confounding(pairs: Pair[]): Confounding {
  const rows = pairs.map((p) => ({ group: p.group.trim(), batch: p.batch.trim() }))
    .filter((p) => p.group && p.batch);
  const inBatch = new Map<string, Set<string>>();
  const ofGroup = new Map<string, Set<string>>();
  for (const { group, batch } of rows) {
    if (!inBatch.has(batch)) inBatch.set(batch, new Set());
    inBatch.get(batch)!.add(group);
    if (!ofGroup.has(group)) ofGroup.set(group, new Set());
    ofGroup.get(group)!.add(batch);
  }
  const confounded: Confounding["confounded"] = [];
  const missing: Confounding["missing"] = [];
  if (ofGroup.size >= 2 && inBatch.size >= 2) {
    for (const [group, batches] of ofGroup) {
      const alone = [...batches].every((b) => inBatch.get(b)!.size === 1);
      if (alone) { confounded.push({ group, batches: [...batches] }); continue; }
      for (const [batch, held] of inBatch) {
        if (!held.has(group)) missing.push({ group, batch });
      }
    }
  }
  return { confounded, missing, groups: ofGroup.size, batches: inBatch.size };
}

export interface ConfoundingFacts extends Confounding {
  /** "Genotype" / "the data sets". */
  factor: string;
  /** "Day" / "rows". */
  batchName: string;
}

const text = (t: DataTableModel, i: number) => t.datasets[i].rows.map((r) => (r[0] ?? "").trim());

/** Text levels (or numbers in a column marked categorical), 2 to 12 of
 *  them, each on two or more rows: not an ID column, not a measurement. */
function isFactor(values: string[], categorical: boolean): boolean {
  const filled = values.filter(Boolean);
  if (!categorical && filled.every((v) => Number.isFinite(Number(v)))) return false;
  const counts = new Map<string, number>();
  for (const v of filled) counts.set(v, (counts.get(v) ?? 0) + 1);
  return counts.size >= 2 && counts.size <= 12 && [...counts.values()].every((n) => n >= 2);
}

/** The first factor confounded with (or unbalanced over) a batch, or
 *  the balanced pair, or null when the table names no batch. */
export function findConfounding(t: DataTableModel): ConfoundingFacts | null {
  if (t.type === "multivariable") {
    const batchCols = t.datasets.map((d, i) => (BATCH_HEADER.test(d.name.trim()) ? i : -1)).filter((i) => i >= 0);
    if (!batchCols.length) return null;
    let best: ConfoundingFacts | null = null;
    for (const b of batchCols) {
      const batch = text(t, b);
      for (let g = 0; g < t.datasets.length; g++) {
        if (g === b || batchCols.includes(g)) continue;
        const group = text(t, g);
        if (!isFactor(group, t.datasets[g].varType === "categorical")) continue;
        const c = confounding(group.map((v, r) => ({ group: v, batch: batch[r] })));
        if (c.groups < 2 || c.batches < 2) continue;
        const facts = { ...c, factor: t.datasets[g].name.trim() || `column ${g + 1}`,
          batchName: t.datasets[b].name.trim() };
        if (c.confounded.length) return facts;
        if (!best || (c.missing.length && !best.missing.length)) best = facts;
      }
    }
    return best;
  }
  if (t.type === "grouped") {
    const titles = t.rowTitles ?? [];
    const used = titles.map((_, r) => t.datasets.some((d) => d.rows[r]?.some((v) => (v ?? "").trim())));
    const named = titles.filter((x, r) => used[r] && x.trim());
    if (named.length < 2 || !named.every((x) => BATCH_TITLE.test(x.trim()))) return null;
    const pairs: Pair[] = [];
    t.datasets.forEach((d) => d.rows.forEach((row, r) => {
      if (used[r] && row.some((v) => (v ?? "").trim())) pairs.push({ group: d.name.trim() || "data set", batch: titles[r] });
    }));
    const c = confounding(pairs);
    if (c.groups < 2 || c.batches < 2) return null;
    return { ...c, factor: "the data sets", batchName: "rows" };
  }
  return null;
}

const listOf = (xs: string[]) => (xs.length <= 2 ? xs.join(" and ")
  : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/** "day 2" for a value "2" of the column Day; the value itself when it
 *  already names the batch ("Day 2") or for row titles. */
function batchLabel(f: ConfoundingFacts, v: string): string {
  if (f.batchName === "rows" || /\D/.test(v) && v.toLowerCase().startsWith(f.batchName.toLowerCase())) return v;
  return /^\d/.test(v) ? `${f.batchName.toLowerCase()} ${v}` : `${f.batchName.toLowerCase()} “${v}”`;
}

const SOURCES = [SRC.leek2010, SRC.festing2014];

/** The Checks row chip, or null when the table names no batch. */
export function confoundingChip(f: ConfoundingFacts | null): Chip | null {
  if (!f) return null;
  const batchWord = f.batchName === "rows" ? "row" : f.batchName.toLowerCase();
  // on a day or a date, in a plate, run or row
  const on = /^(day|days|date|assay date|run date|session)$/.test(batchWord) ? "on" : "in";
  if (f.confounded.length) {
    const c = f.confounded[0];
    const where = listOf(c.batches.map((b) => batchLabel(f, b)));
    const others = f.confounded.length > 1 ? ` So ${f.confounded.length === 2 ? "is" : "are"} ${listOf(f.confounded.slice(1).map((x) => x.group))}.` : "";
    return {
      id: "batch-confounded", state: "warn",
      label: `${c.group} coincides with ${where}`,
      detail: `Every ${c.group} value comes from ${where}, which ${c.batches.length === 1 ? "holds" : "hold"} no other `
        + `level of ${f.factor}. A difference between ${f.batchName === "rows" ? "rows" : `${batchWord}s`} cannot be told apart `
        + `from the effect of ${c.group}, and no analysis can separate them.${others} Run every group ${on} every `
        + `${batchWord}, randomised within it, and analyse ${f.batchName === "rows" ? "the rows" : f.batchName} as a block.`,
      sources: SOURCES,
    };
  }
  if (f.missing.length) {
    const m = f.missing[0];
    return {
      id: "batch-confounded", state: "info",
      label: `${f.factor === "the data sets" ? "The data sets are" : `${f.factor} is`} unbalanced over ${f.batchName === "rows" ? "the rows" : f.batchName}`,
      detail: `${m.group} is missing from ${batchLabel(f, m.batch)}${f.missing.length > 1 ? ` (and ${f.missing.length - 1} more gap${f.missing.length > 2 ? "s" : ""})` : ""}. `
        + `The groups can still be compared within the ${batchWord}s they share, but only with `
        + `${f.batchName === "rows" ? "the rows" : f.batchName} in the model as a block factor.`,
      sources: SOURCES,
    };
  }
  return {
    id: "batch-confounded", state: "ok",
    label: `Every level of ${f.factor} ran ${on} every ${batchWord}`,
    detail: `${f.batchName === "rows" ? "Each row" : `Each ${batchWord}`} holds every group, so a difference between `
      + `${f.batchName === "rows" ? "rows" : `${batchWord}s`} is not confounded with the groups. Analyse `
      + `${f.batchName === "rows" ? "the rows" : f.batchName} as a block to take that difference out of the error.`,
    sources: SOURCES,
  };
}
