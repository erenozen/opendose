import { useState } from "react";
import { useProject } from "../app/context";
// factory -> registry -> sheets -> this dialog is a module cycle; the
// factory is only called from an event handler, never while modules evaluate.
import { addLinkedTable, analysisSheets } from "../app/factory";
import Modal from "../components/Modal";
import { Button, Field, Input, notify } from "../components/ui";
import { newId } from "../project/ids";
import {
  ANALYSIS_MV_MERGE, defaultMergeOptions, mergeCandidates, mergeOutcome, withTables, type MergeOptions,
} from "../project/joinTables";
import { addSheets, familyChildren } from "../project/ops";
import type { DataSheet } from "../project/types";
import { JoinSummary, MergeForm } from "../sheets/multivariable/mergePanels";
import "./replay.css";

/**
 * Merge with… (P-79), from the grid's More menu of a multiple-variables
 * table: join another table on an ID column, or append the rows of tables
 * with the same columns. Shows what matched before anything is made; then
 * adds the merge as a results sheet of this table (its report: matched,
 * IDs not found, settings) and its output as a linked table that follows
 * both tables.
 */
export default function MergeDialog({ sheet, onClose }: { sheet: DataSheet; onClose: () => void }) {
  const api = useProject();
  const [options, setOptions] = useState<MergeOptions>(() => {
    const first = mergeCandidates(api.project, sheet.id)[0];
    return withTables(api.project, sheet.id, { ...defaultMergeOptions(sheet.table), firstName: sheet.name },
      first ? [first.id] : []);
  });
  const [name, setName] = useState(`${sheet.name} merged`);
  const out = mergeOutcome(sheet.table, options);
  const other = options.inputs.find((x) => x.id === options.with[0])?.name ?? "";

  const create = () => {
    if (!out.table || api.readOnly) return;
    const table = out.table;
    let dataId = "";
    api.apply((p) => {
      const sheets = analysisSheets(p, sheet.id, ANALYSIS_MV_MERGE, newId, { options: { ...options } });
      if (!sheets.length) return p;
      const kids = familyChildren(p, sheet.id);
      const q = addSheets(p, sheets, kids.length ? kids[kids.length - 1].id : sheet.id);
      const r = addLinkedTable(q, sheets[0].id, table, name.trim() || `${sheet.name} merged`, newId);
      if (!r) return q;
      dataId = r.dataId;
      return r.project;
    });
    if (!dataId) return;
    api.select(dataId);
    const missed = out.report?.unmatched.length ?? 0;
    notify(options.mode === "join"
      ? `Merged “${other}” into “${sheet.name}”: ${out.report?.matched ?? 0} of ${out.report?.rows ?? 0} rows matched`
        + `${missed ? `, ${missed} ID${missed === 1 ? "" : "s"} not found` : ""}.`
      : `Appended ${options.with.length} table${options.with.length === 1 ? "" : "s"} to “${sheet.name}”: ${table.x.length} rows.`,
    { tone: "success" });
    onClose();
  };

  return (
    <Modal title={`Merge “${sheet.name}” with another table`} className="replay-dialog" onClose={onClose}
      onSubmit={create}
      actions={(
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={!out.table || api.readOnly}>Create merged table</Button>
        </>
      )}>
      <p className="modal-text">
        A new linked table: it follows edits to both tables. “{sheet.name}” stays as it is.
      </p>
      <MergeForm sourceId={sheet.id} table={sheet.table} options={options} onChange={setOptions} />
      <div className="merge-preview" role="region" aria-label="What the merge makes">
        {out.report && <JoinSummary report={out.report} first={sheet.name} other={other} keep={options.keep} />}
        {out.appended && (
          <p className="hint-block merge-headline">
            {out.table?.x.length} rows: those of {out.appended.map((a) => `“${a.name}”`).join(", ")}, in that order.
          </p>
        )}
        {out.error && <p className="field-note replay-err">{out.error}</p>}
      </div>
      <Field label="Name of the merged table">
        <Input value={name} autoComplete="off" onChange={(e) => setName(e.target.value)} />
      </Field>
      {api.readOnly && <p className="field-note replay-err" role="alert">
        This shared project is read-only: make a copy first.
      </p>}
    </Modal>
  );
}
