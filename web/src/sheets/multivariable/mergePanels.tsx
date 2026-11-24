import { useId } from "react";
import { useProject } from "../../app/context";
import { useLinkedTable } from "../../app/linkedTable";
import { Button, Field, Input } from "../../components/ui";
import {
  mergeCandidates, mergeOutcome, withTables, type JoinReport, type MergeOptions,
} from "../../project/joinTables";
import { ruleText } from "../../project/splitTable";
import type { DataTableModel } from "../../project/types";
import type { ControlsProps, ResultsProps } from "../types";
import type { MergeResult } from "./merge";
import { Card, KV, Problem } from "./results";

/**
 * The merge's settings: join on an ID column (which table, which ID
 * column in each, keep every row or only matches) or append rows (which
 * tables, and a column naming each). Used by the results sheet's controls
 * and by the grid's Merge with… dialog.
 */
export function MergeForm({ sourceId, table, options, onChange, readOnly }: {
  sourceId: string; table: DataTableModel; options: MergeOptions;
  onChange: (o: MergeOptions) => void; readOnly?: boolean;
}) {
  const { project } = useProject();
  const uid = useId();
  const tables = mergeCandidates(project, sourceId);
  const set = (p: Partial<MergeOptions>) => onChange({ ...options, ...p });
  const other = options.inputs.find((x) => x.id === options.with[0]);
  const pick = (ids: string[]) => onChange(withTables(project, sourceId, options, ids));
  const thisName = project.sheets.find((s) => s.id === sourceId)?.name ?? "this table";
  return (
    <div className="merge-form">
      <fieldset className="field-radios" disabled={readOnly}>
        <legend>Merge</legend>
        <label><input type="radio" name={`${uid}-mode`} checked={options.mode === "join"}
          onChange={() => onChange(withTables(project, sourceId, { ...options, mode: "join" }, options.with.slice(0, 1)))} />
          {" "}Join on an ID column: add the other table’s columns to each row</label>
        <label><input type="radio" name={`${uid}-mode`} checked={options.mode === "append"}
          onChange={() => onChange(withTables(project, sourceId, { ...options, mode: "append" }, []))} />
          {" "}Append rows of tables with the same columns</label>
      </fieldset>
      {!tables.length && (
        <p className="field-note">No other multiple-variables table in the project to merge with.</p>
      )}
      {options.mode === "join" && tables.length > 0 && (
        <>
          <Field label="Table to merge in" id={`${uid}-with`}>
            <select id={`${uid}-with`} value={options.with[0] ?? ""} disabled={readOnly}
              onChange={(e) => pick(e.target.value ? [e.target.value] : [])}>
              <option value="">Choose a table</option>
              {tables.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </Field>
          <div className="merge-keys">
            <Field label={`ID column of “${thisName}”`} id={`${uid}-key`}>
              <select id={`${uid}-key`} value={options.key} disabled={readOnly}
                onChange={(e) => set({ key: e.target.value })}>
                {table.datasets.map((d, i) => <option key={i} value={d.name}>{d.name}</option>)}
              </select>
            </Field>
            {other && !other.problem && (
              <Field label={`ID column of “${other.name}”`} id={`${uid}-okey`}>
                <select id={`${uid}-okey`} value={options.otherKey} disabled={readOnly}
                  onChange={(e) => set({ otherKey: e.target.value })}>
                  {other.columns.map((c, i) => <option key={i} value={c.name}>{c.name}</option>)}
                </select>
              </Field>
            )}
          </div>
          <fieldset className="field-radios" disabled={readOnly}>
            <legend>Rows</legend>
            <label><input type="radio" name={`${uid}-keep`} checked={options.keep === "all"}
              onChange={() => set({ keep: "all" })} />
              {" "}Every row of “{thisName}” (blank where the ID is not found)</label>
            <label><input type="radio" name={`${uid}-keep`} checked={options.keep === "matches"}
              onChange={() => set({ keep: "matches" })} />
              {" "}Only rows whose ID is in both tables</label>
          </fieldset>
        </>
      )}
      {options.mode === "append" && tables.length > 0 && (
        <>
          <fieldset className="field-radios merge-tables" disabled={readOnly}>
            <legend>Tables whose rows go under those of “{thisName}”, in this order</legend>
            {tables.map((s) => (
              <label key={s.id} className="check-row">
                <input type="checkbox" checked={options.with.includes(s.id)}
                  onChange={() => pick(options.with.includes(s.id)
                    ? options.with.filter((x) => x !== s.id) : [...options.with, s.id])} />
                <span>{s.name}</span>
              </label>
            ))}
          </fieldset>
          <Field label="Column naming each row’s table" description="Leave it empty for none.">
            <Input value={options.sourceColumn} autoComplete="off" spellCheck={false} disabled={readOnly}
              onChange={(e) => set({ sourceColumn: e.target.value })} />
          </Field>
        </>
      )}
    </div>
  );
}

export function MergeControls({ sheet, table, options, onChange, readOnly }: ControlsProps<MergeOptions>) {
  return (
    <div className="controls">
      <MergeForm sourceId={sheet.parentId} table={table} options={options} onChange={onChange} readOnly={readOnly} />
    </div>
  );
}

const idList = (xs: { row: number; id: string }[], max = 30) =>
  `${xs.slice(0, max).map((x) => `${x.id} (row ${x.row + 1})`).join(", ")}${xs.length > max ? `, and ${xs.length - max} more` : ""}`;

/** What a join matched and did not: counts, then the IDs by name. */
export function JoinSummary({ report, first, other, keep }: {
  report: JoinReport; first: string; other: string; keep: MergeOptions["keep"];
}) {
  const missed = report.unmatched.length;
  return (
    <>
      <p className="hint-block merge-headline">
        {report.matched} of {report.rows} rows of “{first}” matched an ID in “{other}”
        {missed ? (keep === "all"
          ? `; ${missed} did not, and ${missed === 1 ? "its" : "their"} columns from “${other}” are blank.`
          : `; the ${missed} that did not ${missed === 1 ? "is" : "are"} left out.`) : "."}
      </p>
      <p className="merge-ids">IDs {ruleText(report.rule)}; a blank ID matches nothing.</p>
      <KV rows={[
        [`Rows of “${first}”`, String(report.rows)],
        [`Matched in “${other}”`, String(report.matched)],
        [`Not found in “${other}”`, String(missed)],
        ...(report.blank.length ? [["Blank ID (matches nothing)", String(report.blank.length)] as [string, string]] : []),
        ["Rows of the merged table", String(report.out)],
      ]} />
      {missed > 0 && (
        <p className="merge-ids"><b>Not found in “{other}”:</b> {idList(report.unmatched)}.</p>
      )}
      {report.blank.length > 0 && (
        <p className="merge-ids"><b>Rows of “{first}” with no ID:</b> {report.blank.map((r) => r + 1).join(", ")}.</p>
      )}
      {report.unused.length > 0 && (
        <p className="merge-ids"><b>In “{other}” but in no row of “{first}”:</b> {idList(report.unused)}.</p>
      )}
      {report.repeated.length > 0 && (
        <p className="merge-ids"><b>On several rows of “{first}”</b> (each gets the same values):{" "}
          {report.repeated.slice(0, 20).map((x) => `${x.id} (rows ${x.rows.map((r) => r + 1).join(", ")})`).join("; ")}.</p>
      )}
      {report.renamed.length > 0 && (
        <p className="merge-ids"><b>Renamed:</b> {report.renamed.map(([a, b]) => `${a} from “${other}” is “${b}”`).join("; ")},
          since “{first}” has a column of that name.</p>
      )}
    </>
  );
}

export function MergeResults({ sheet, table, options, result }: ResultsProps<MergeOptions, MergeResult>) {
  const { project, select } = useProject();
  const linked = useLinkedTable(sheet.id);
  if (!result) return null;
  const first = options.firstName || project.sheets.find((s) => s.id === sheet.parentId)?.name || "this table";
  const names = options.with.map((id) => options.inputs.find((x) => x.id === id)?.name ?? "the table");
  const name = `${first} merged`;
  const make = () => {
    const t = mergeOutcome(table, options).table;
    if (t) linked.create(t, name);
  };
  return (
    <Card title={options.mode === "join" ? `Merge with “${names[0] ?? "another table"}”` : "Append rows"}>
      <Problem result={result} />
      {result.report && (
        <JoinSummary report={result.report} first={first} other={names[0] ?? ""} keep={options.keep} />
      )}
      {result.appended && (
        <>
          <p className="hint-block merge-headline">
            {result.rows} rows: those of {result.appended.map((a) => `“${a.name}”`).join(", ")}, in that order.
          </p>
          <KV rows={result.appended.map((a): [string, string] => [`Rows of “${a.name}”`, String(a.rows)])} />
        </>
      )}
      <div className="mv-actions">
        {linked.outputs.map((d) => (
          <Button key={d.id} onClick={() => select(d.id)}>Open “{d.name}”</Button>
        ))}
        {!result.error && (
          <Button variant={linked.outputs.length ? "secondary" : "primary"} onClick={make}>
            Create the merged table
          </Button>
        )}
      </div>
      <p className="hint-block">
        The merged table is linked: it follows edits to “{first}”, to {names.length === 1
          ? `“${names[0]}”` : "the tables appended"} and to these settings. Unlink it to keep its values as
        ordinary, editable data.
      </p>
    </Card>
  );
}
