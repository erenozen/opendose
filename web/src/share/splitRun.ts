// Split a long table into families (P-77): one family per value of a
// column, each with the analyses and graphs of a family. The family is
// this table's own (its rows of that value, every column, the same
// analyses and graphs: the copy Duplicate family makes), or another
// family or a template filled with those rows the way Apply to new data
// fills a table. The families go into one navigator group.
// Pure: the dialog (SplitDialog.tsx) applies the result.
import { addGroup } from "../project/groups.ts";
import type { IdFactory } from "../project/ids.ts";
import { updateSheet } from "../project/ops.ts";
import { fitPlanned, type PlanTable } from "../project/replay.ts";
import { familyName, subsetGrid, subsetTable, type SplitPlan } from "../project/splitTable.ts";
import { templateFromFamily, type SheetTemplate } from "../project/templates.ts";
import type { DataSheet, Project } from "../project/types.ts";

/** Adds a template's family (app/templates.ts addTemplateFamily, which
 *  also makes the outputs of chain analyses). */
export type AddFamily = (p: Project, t: SheetTemplate, name: string, ids: IdFactory,
  withData: boolean) => { project: Project; dataId: string };

export interface SplitTarget {
  template: SheetTemplate;
  /** The table the rows go into (its layout and recorded import). */
  table: PlanTable;
  /** The source family itself: the rows go in as they are. */
  self: boolean;
}

/** The source family as the target of its own split. */
export function selfTarget(p: Project, source: DataSheet): SplitTarget | null {
  const template = templateFromFamily(p, source.id, { id: "split", name: source.name, withData: false });
  return template ? { template, self: true, table: { id: source.id, name: source.name, table: template.table } } : null;
}

/** Another family of the project (or a template) as the target. */
export function familyTarget(p: Project, dataId: string): SplitTarget | null {
  const s = p.sheets.find((x) => x.id === dataId);
  if (!s || s.kind !== "data") return null;
  const template = templateFromFamily(p, s.id, { id: "split", name: s.name, withData: false });
  return template ? { template, self: false, table: { id: s.id, name: s.name, table: template.table,
    ...(s.imported ? { imported: s.imported } : {}) } } : null;
}

export function templateTarget(t: SheetTemplate): SplitTarget {
  return { template: t, self: false, table: { id: "template", name: t.tableName || t.name, table: t.table } };
}

export interface SplitOutcome {
  project: Project;
  /** One per family made, in the order of the groups. */
  made: { label: string; dataId: string; name: string }[];
  /** Groups whose rows could not go into the target's table. */
  failed: { label: string; error: string }[];
  groupId: string | null;
}

/** Make the families. `columns` (another family or a template): the
 *  source columns that fill its table, in order. */
export function splitIntoFamilies(p: Project, source: DataSheet, plan: SplitPlan, target: SplitTarget,
  columns: number[], ids: IdFactory, addFamily: AddFamily): SplitOutcome {
  let next = p;
  const made: SplitOutcome["made"] = [];
  const failed: SplitOutcome["failed"] = [];
  for (const g of plan.groups) {
    let table = subsetTable(source.table, g.rows);
    if (!target.self) {
      const src = { name: g.label, origin: `${source.name}, ${g.label}`,
        source: subsetGrid(source.table, g.rows, columns) };
      const r = fitPlanned(target.table, src);
      if (!r.fit) {
        failed.push({ label: g.label, error: r.error ?? "its rows do not fit the table" });
        continue;
      }
      table = r.fit.table;
    }
    const r = addFamily(next, target.template, familyName(source.name, g.label), ids, false);
    next = updateSheet<DataSheet>(r.project, r.dataId, (s) => ({
      ...s, table, ...(target.self && source.report ? { report: JSON.parse(JSON.stringify(source.report)) } : {}),
    }));
    const name = next.sheets.find((s) => s.id === r.dataId)?.name ?? familyName(source.name, g.label);
    made.push({ label: g.label, dataId: r.dataId, name });
  }
  let groupId: string | null = null;
  if (made.length) {
    const column = source.table.datasets[plan.column]?.name ?? "";
    const g = addGroup(next, "data", `${source.name} by ${column}`, ids, made.map((m) => m.dataId));
    next = g.project;
    groupId = g.groupId;
  }
  return { project: next, made, failed, groupId };
}
