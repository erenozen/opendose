// The whole-project report (P-134): one document with every data table's
// figures and legends, results sentences, results tables, checks,
// exclusions and methods, the project's info sheets first and the
// citation, version and date last. Pure. Every part is read from the
// output the app already makes for that sheet (useProjectReport.tsx
// collects them; nothing here computes a statistic), and the writers in
// projectReportHtml.ts and projectReportDocx.ts lay the same parts out.
import { excludedValues, exclusionGroups, exclusionSentence, reasonsText } from "../project/exclusions.ts";
import { groupsOf } from "../project/groups.ts";
import { analysisTable, leaveOutApplies, leftOutClause, leftOutRows } from "../project/leftOut.ts";
import { familyChildren } from "../project/ops.ts";
import { planSheetFor, resultsOf, sheetDeviations } from "../project/plan.ts";
import {
  BLINDING_STAGES, SEX_WORDS, designMethodsSentence, type StudyDesign,
} from "../project/studyDesign.ts";
import type {
  DataSheet, DataTableModel, GraphSheet, InfoSheet, Project, ResultsSheet,
} from "../project/types.ts";
import type { WordSection } from "./wordTable.ts";

export interface ReportField { label: string; value: string }

/** An info sheet: its notes, constants and study design record (P-61). */
export interface ReportInfo {
  name: string;
  notes: string;
  constants: ReportField[];
  design: ReportField[];
  /** The design as the methods text words it, or null. */
  designSentence: string | null;
}

/** One line of the Checks row of a results sheet. */
export interface ReportCheck {
  tone: "ok" | "warn" | "info";
  title: string;
  detail: string;
}

/** The Exclusions block of a results sheet (report/ExclusionsCard.tsx). */
export interface ReportExclusions {
  lead: string[];
  /** Entered, excluded and analysed per group, when n can be counted. */
  groups: string[][] | null;
  values: { where: string; value: string; reason: string }[];
  leftOut: { where: string; value: string; reason: string; note: string }[];
  /** "In the methods and the legend", with its full stop. */
  sentence: string | null;
}

export interface ReportAnalysis {
  kind: "analysis";
  id: string;
  name: string;
  /** "Nonlinear regression (curve fit)" */
  analysis: string;
  frozen: boolean;
  /** Why there are no results (an engine error, a missing table). */
  error: string | null;
  sentence: string;
  /** The results tables, as Copy for Word reads them off the sheet. */
  sections: WordSection[];
  checks: ReportCheck[];
  exclusions: ReportExclusions | null;
  methods: string;
  statistics: string;
}

/** A data set of another table drawn on the graph (P-133). */
export interface ReportOtherSet { table: string; results: string; reason: string | null }

export interface ReportGraph {
  kind: "graph";
  id: string;
  name: string;
  frozen: boolean;
  /** The graph's PNG export, or null when it could not be drawn. */
  png: Uint8Array | null;
  /** CSS px at the export size. */
  width: number;
  height: number;
  legend: string;
  others: ReportOtherSet[];
}

export type ReportItem = ReportAnalysis | ReportGraph;

export interface ReportFamily {
  id: string;
  name: string;
  /** "XY table" */
  kind: string;
  info: ReportInfo[];
  items: ReportItem[];
}

export interface ReportDoc {
  title: string;
  /** ISO date-time the report was made. */
  date: string;
  /** "OpenDose 0.9.0 (build abc123, 2026-12-01)" */
  app: string;
  /** "Analyses were performed in OpenDose version …" */
  software: string;
  info: ReportInfo[];
  families: ReportFamily[];
  citation: { plain: string; bibtex: string };
}

// ------------------------------------------------------------ order

export interface FamilyPlan {
  data: DataSheet;
  info: InfoSheet[];
  children: (ResultsSheet | GraphSheet)[];
}

/** The data tables in the navigator's order (its groups first, each in
 *  project order, then the tables in no group), each with its linked
 *  info sheets, results and graphs in project order. */
export function familyPlans(p: Project): FamilyPlan[] {
  const data = p.sheets.filter((s): s is DataSheet => s.kind === "data");
  const groups = groupsOf(p, "data");
  const known = new Set(groups.map((g) => g.id));
  const ordered = [
    ...groups.flatMap((g) => data.filter((d) => d.groupId === g.id)),
    ...data.filter((d) => !d.groupId || !known.has(d.groupId)),
  ];
  return ordered.map((d) => ({
    data: d,
    info: p.sheets.filter((s): s is InfoSheet => s.kind === "info" && s.parentId === d.id),
    children: familyChildren(p, d.id),
  }));
}

/** Info sheets that belong to no table, in project order. */
export function projectInfoSheets(p: Project): InfoSheet[] {
  const ids = new Set(p.sheets.filter((s) => s.kind === "data").map((s) => s.id));
  return p.sheets.filter((s): s is InfoSheet => s.kind === "info" && (!s.parentId || !ids.has(s.parentId)));
}

// ------------------------------------------------------------ info sheets

const filled = (s: string | undefined) => (s ?? "").trim();

/** The study design record as labelled fields, in the order and words of
 *  the Info sheet's form; only what was recorded. */
export function designFields(d: StudyDesign | undefined): ReportField[] {
  if (!d) return [];
  const out: ReportField[] = [];
  if (d.randomised) {
    out.push({ label: "How units were allocated to groups",
      value: d.randomised === "yes" ? "Randomised" : "Not randomised" });
  }
  if (filled(d.randomisationMethod)) {
    out.push({ label: d.randomised === "no" ? "How units were allocated instead" : "Randomisation method",
      value: filled(d.randomisationMethod) });
  }
  if (filled(d.seed)) out.push({ label: "Seed", value: filled(d.seed) });
  for (const s of BLINDING_STAGES) {
    const b = d.blinding[s.id];
    if (b) out.push({ label: `Blinding: ${s.label.charAt(0).toLowerCase()}${s.label.slice(1)}`,
      value: b === "blinded" ? "Blinded" : "Aware of the allocation" });
  }
  if (filled(d.exclusionCriteria)) {
    out.push({ label: "Inclusion and exclusion criteria", value: filled(d.exclusionCriteria) });
  }
  if (d.sex) out.push({ label: "Sex", value: SEX_WORDS[d.sex].charAt(0).toUpperCase() + SEX_WORDS[d.sex].slice(1) });
  if (filled(d.strain)) out.push({ label: "Species and strain", value: filled(d.strain) });
  if (filled(d.age)) out.push({ label: "Age", value: filled(d.age) });
  return out;
}

export function infoOf(s: InfoSheet): ReportInfo {
  return {
    name: s.name,
    notes: s.notes.trim(),
    constants: s.constants.filter((c) => c.name.trim() && c.value.trim())
      .map((c) => ({ label: c.name.trim(), value: c.value.trim() })),
    design: designFields(s.design),
    designSentence: s.design ? designMethodsSentence(s.design) : null,
  };
}

/** An info sheet with nothing written in it is left out. */
export const hasInfo = (i: ReportInfo) =>
  !!(i.notes || i.constants.length || i.design.length);

// ------------------------------------------------------------ exclusions

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/** What the Exclusions block under a results sheet says, from the same
 *  functions (project/exclusions.ts, project/leftOut.ts), or null when
 *  every value is analysed or the sheet has no such block (a merge).
 *  `table` is the data table as entered. */
export function exclusionsOf(sheet: ResultsSheet, table: DataTableModel, tableName: string):
  ReportExclusions | null {
  if (!leaveOutApplies(sheet.analysis)) return null;
  const values = excludedValues(table);
  const left = leftOutRows(table, sheet.leftOut);
  if (!values.length && !left.length) return null;
  const analysed = analysisTable(table, sheet.leftOut);
  const lead: string[] = [];
  if (values.length) {
    lead.push(`${values.length === 1 ? "1 value is" : `${values.length} values are`} excluded in “${tableName}”: `
      + "kept in the table (struck through) and left out of these results and the graphs.");
  }
  if (left.length) {
    lead.push(`${left.length === 1 ? "1 value is" : `${left.length} values are`} left out of these results only, `
      + `as a sensitivity analysis: ${plural(left.length, "it stays", "they stay")} in “${tableName}” and in every `
      + "other analysis of it.");
  }
  const groups = exclusionGroups(analysed);
  const methods = [exclusionSentence(analysed), leftOutClause(table, sheet.leftOut)].filter(Boolean).join("; ");
  return {
    lead,
    groups: groups ? [["Group", "Entered", "Excluded", "Analysed", "Reasons"],
      ...groups.map((g) => [g.name, String(g.entered), String(g.excluded), String(g.analysed),
        g.excluded ? reasonsText(g.reasons) : ""])] : null,
    values: values.map((v) => ({ where: `${v.group}, ${v.where}`, value: v.value,
      reason: v.reason || "no reason recorded" })),
    leftOut: left.map((r) => ({ where: `${r.group}, ${r.where}`, value: r.value, reason: r.reason,
      note: r.state === "applies" ? ""
        : r.state === "in-table" ? "Now excluded in the table itself, so every analysis leaves it out."
          : "Not left out: this cell no longer holds the value (rows moved or the value changed)." })),
    sentence: methods ? `${methods}.` : null,
  };
}

// ------------------------------------------------------------ probes

/** What a probe (ReportProbes.tsx) left for the report. */
export interface Probe<T> { value: T | null; changed: number; sheetId?: string }

/** What the probe left for this sheet; null until it has run. A probe's
 *  effect runs before the effect of the component that mounts it, so the
 *  reader tells sheets apart by id and never clears the ref on a step. */
export function probed<T>(p: Probe<T>, sheetId: string): T | null {
  return p.sheetId === sheetId ? p.value : null;
}

// ------------------------------------------------------------ checks

interface GuidanceLike {
  banners: { tone: "warn" | "info"; title: string; body: string; fixes: string[] }[];
  chips: { state: "ok" | "warn" | "bad" | "info"; label: string; detail: string }[];
  question: boolean;
}

/** How a check's tone is written before its title. */
export const TONE_WORD = { warn: "To check", info: "Note", ok: "Passed" } as const;

/** A title or clause as a sentence: its own . ? or ! kept, else a full stop added. */
export const stop = (s: string) => (/[.?!]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`);

/** The Checks row of a results sheet as lines: its notes (the callout
 *  first, as the pane shows it), the open question, the assumption chips
 *  and the analysis plan's deviations. Warnings come before notes and
 *  passed checks, so a reader meets them first. */
export function checksOf(g: GuidanceLike, deviations: { text: string; reason?: string }[] = []): ReportCheck[] {
  const out: ReportCheck[] = [];
  for (const b of g.banners) {
    const fixes = b.fixes.length ? ` What to try: ${b.fixes.map(stop).join(" ")}` : "";
    out.push({ tone: b.tone, title: b.title, detail: `${b.body.trim()}${fixes}` });
  }
  if (g.question) {
    out.push({ tone: "info", title: "Open question: what does each value represent?",
      detail: "Not answered yet: say on the results sheet whether the values are technical replicates, "
        + "biological replicates or independent experiments, so n counts the right thing." });
  }
  for (const d of deviations) {
    out.push({ tone: d.reason ? "info" : "warn", title: "Departs from the analysis plan",
      detail: stop(d.text.charAt(0).toUpperCase() + d.text.slice(1))
        + (d.reason ? ` Reason recorded: ${stop(d.reason)}` : " No reason recorded.") });
  }
  for (const c of g.chips) {
    out.push({ tone: c.state === "ok" ? "ok" : c.state === "info" ? "info" : "warn", title: c.label,
      detail: c.detail.trim() });
  }
  const rank = { warn: 0, info: 1, ok: 2 } as const;
  return out.map((c, i) => ({ c, i })).sort((a, b) => rank[a.c.tone] - rank[b.c.tone] || a.i - b.i)
    .map((x) => x.c);
}

/** The analysis plan's deviations for a results sheet, as its Checks row
 *  and methods text count them (project/plan.ts). */
export function planDeviations(p: Project, sheet: ResultsSheet, data: DataSheet, label?: string):
  { text: string; reason?: string }[] {
  const ps = planSheetFor(p, data.id);
  if (!ps) return [];
  return sheetDeviations(ps.plan, { id: sheet.id, name: sheet.name, analysisId: sheet.analysis,
    options: sheet.options }, data.table, resultsOf(p, data.id), label);
}

// ------------------------------------------------------------ the document

/** Every string of the report through `f` (the project's decimal mark,
 *  lib/numberStyle.ts localizeText, as the sheets show it on screen). */
export function mapText(doc: ReportDoc, f: (s: string) => string): ReportDoc {
  const sec = (s: WordSection): WordSection => ({ ...s, heading: s.heading === undefined ? undefined : f(s.heading),
    rows: s.rows.map((r) => r.map((c) => ({ ...c, text: f(c.text) }))) });
  const exc = (e: ReportExclusions | null): ReportExclusions | null => e && {
    lead: e.lead.map(f), groups: e.groups?.map((r) => r.map(f)) ?? null,
    values: e.values.map((v) => ({ where: f(v.where), value: f(v.value), reason: f(v.reason) })),
    leftOut: e.leftOut.map((v) => ({ where: f(v.where), value: f(v.value), reason: f(v.reason), note: v.note })),
    sentence: e.sentence === null ? null : f(e.sentence),
  };
  return {
    ...doc,
    families: doc.families.map((fam) => ({
      ...fam,
      items: fam.items.map((it): ReportItem => (it.kind === "graph"
        ? { ...it, legend: f(it.legend) }
        : { ...it, sentence: f(it.sentence), sections: it.sections.map(sec),
          checks: it.checks.map((c) => ({ ...c, title: f(c.title), detail: f(c.detail) })),
          exclusions: exc(it.exclusions), methods: f(it.methods), statistics: f(it.statistics) })),
    })),
  };
}

export interface ReportCounts { families: number; analyses: number; graphs: number; undrawn: string[] }

export function reportCounts(doc: ReportDoc): ReportCounts {
  const items = doc.families.flatMap((f) => f.items);
  return {
    families: doc.families.length,
    analyses: items.filter((i) => i.kind === "analysis").length,
    graphs: items.filter((i) => i.kind === "graph").length,
    undrawn: items.filter((i): i is ReportGraph => i.kind === "graph" && !i.png).map((g) => g.name),
  };
}

/** "3 data tables, 2 analyses and 2 graphs" */
export function countsPhrase(c: ReportCounts): string {
  const n = (k: number, one: string, many: string) => `${k} ${plural(k, one, many)}`;
  return `${n(c.families, "data table", "data tables")}, ${n(c.analyses, "analysis", "analyses")} and `
    + `${n(c.graphs, "graph", "graphs")}`;
}

/** "Made 2026-12-13 14:05 UTC" from the report's ISO date. */
export function madeAt(iso: string): string {
  return `${iso.slice(0, 16).replace("T", " ")} UTC`;
}

