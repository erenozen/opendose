import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useProject } from "../app/context";
import { addTemplateFamily, builtinTemplates, useSavedTemplates } from "../app/templates";
import Modal from "../components/Modal";
import { Button, Field, notify } from "../components/ui";
import { newId } from "../project/ids";
import { addSheets, makeDataSheet, makeInfoSheet, uniqueName } from "../project/ops";
import {
  ruleText, SPLIT_MAX, SPLIT_WARN, splitPlan,
} from "../project/splitTable";
import type { DataSheet, Project } from "../project/types";
import { numberChoices, summaryTable, type BatchRow, type NumberChoice } from "./batch";
import { settle } from "./replayRun";
import {
  familyTarget, selfTarget, splitIntoFamilies, templateTarget, type SplitTarget,
} from "./splitRun";
import "./replay.css";
import "./share.css";

const SELF = "self";
const TEMPLATE = "tpl:";
const TABLE = "table:";

/** The text column with the fewest values (at least two): the one that
 *  names groups rather than wells or samples. Else the first column. */
function firstGroupColumn(t: DataSheet["table"]): number {
  let best = -1;
  let bestN = Infinity;
  t.datasets.forEach((d, i) => {
    if (d.varType !== "categorical") return;
    const n = splitPlan(t, i).groups.length;
    if (n >= 2 && n < bestN) { best = i; bestN = n; }
  });
  return Math.max(0, best >= 0 ? best : t.datasets.findIndex((d) => d.varType === "categorical"));
}

/**
 * Split a long table into families (P-77): one family per value of a
 * column (compound, plate, donor), with this family's analyses and graphs,
 * or another family's or a template's, filled with that value's rows. The
 * families go into one navigator group; then a summary table of chosen
 * numbers, one row per family (the batch run's, share/batch.ts).
 */
export default function SplitDialog({ sheet, onClose }: { sheet: DataSheet; onClose: () => void }) {
  const api = useProject();
  const uid = useId();
  const saved = useSavedTemplates();
  const t = sheet.table;
  const [column, setColumn] = useState(() => firstGroupColumn(t));
  const [src, setSrc] = useState(SELF);
  const [unpicked, setUnpicked] = useState<Set<number>>(new Set());
  const [stage, setStage] = useState<"setup" | "running" | "done">("setup");
  const [made, setMade] = useState<{ label: string; dataId: string; name: string }[]>([]);
  const [failed, setFailed] = useState<{ label: string; error: string }[]>([]);
  const [results, setResults] = useState<Map<string, unknown>>(new Map());
  const [settled, setSettled] = useState(false);
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const [summaryId, setSummaryId] = useState<string | null>(null);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => { live.current = false; };
  }, []);

  const plan = useMemo(() => splitPlan(t, column), [t, column]);
  const tables = api.project.sheets.filter((s): s is DataSheet => s.kind === "data" && !s.derived && s.id !== sheet.id);
  const templates = useMemo(() => [...builtinTemplates(api.project.prefs), ...saved.saved],
    [api.project.prefs, saved.saved]);

  const target = useMemo((): SplitTarget | null => {
    if (src === SELF) return selfTarget(api.project, sheet);
    if (src.startsWith(TABLE)) return familyTarget(api.project, src.slice(TABLE.length));
    const tpl = templates.find((x) => x.id === src.slice(TEMPLATE.length));
    return tpl ? templateTarget(tpl) : null;
  }, [src, api.project, sheet, templates]);

  const others = t.datasets.map((_, i) => i).filter((i) => i !== column);
  const columns = others.filter((i) => !unpicked.has(i));
  const n = plan.groups.length;
  const perFamily = target ? 1 + target.template.results.length + target.template.graphs.length
    + target.template.info.length : 1;
  const colName = t.datasets[column]?.name || `Column ${column + 1}`;
  const problem = sheet.blinding ? "Unblind this table first: its families would hold the coded names without the key."
    : !n ? `${colName} holds no values to split by.`
      : n > SPLIT_MAX ? `${colName} has ${n} values. Split by a column with at most ${SPLIT_MAX}.`
        : !target ? "Choose the family each subset gets."
          : !target.self && !columns.length ? "Choose at least one column to fill the table with."
            : "";

  const run = async () => {
    if (problem || !target || api.readOnly) return;
    setStage("running");
    let out: ReturnType<typeof splitIntoFamilies> | null = null;
    api.apply((p) => {
      out = splitIntoFamilies(p, sheet, plan, target, columns, newId, addTemplateFamily);
      return out.project;
    });
    const r = out as ReturnType<typeof splitIntoFamilies> | null;
    setMade(r?.made ?? []);
    setFailed(r?.failed ?? []);
    setStage("done");
    if (!r?.made.length) return;
    notify(`Made ${r.made.length} famil${r.made.length === 1 ? "y" : "ies"} from “${sheet.name}”.`, { tone: "success" });
    // the families' analyses, for the summary table
    const res = await settle(() => api.store.project, api.results, 180000, undefined, () => !live.current);
    if (!live.current) return;
    setResults(res);
    setSettled(true);
  };

  const resultsOf = (dataId: string) => api.store.project.sheets
    .filter((s) => s.kind === "results" && s.parentId === dataId).map((s) => results.get(s.id) ?? null);
  const choices: NumberChoice[] = useMemo(() => {
    if (!settled || !made.length || !target) return [];
    return numberChoices(target.template.results.map((r, k) => ({
      name: r.name.split("{table}").join(sheet.name), result: resultsOf(made[0].dataId)[k],
    })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settled, made, target]);
  const chosen = picked ?? new Set(choices.filter((c) => c.key).map((c) => `${c.sheet}|${c.path}`));
  const toggle = (k: string) => {
    const next = new Set(chosen);
    if (next.has(k)) next.delete(k); else next.add(k);
    setPicked(next);
  };
  const choiceRow = (c: NumberChoice) => {
    const k = `${c.sheet}|${c.path}`;
    return (
      <label key={k} className="check-row">
        <input type="checkbox" checked={chosen.has(k)} disabled={!!summaryId} onChange={() => toggle(k)} />
        <span>{c.label}</span>
      </label>
    );
  };

  const makeSummary = () => {
    const list = choices.filter((c) => chosen.has(`${c.sheet}|${c.path}`));
    if (!list.length) return;
    const rows: BatchRow[] = made.map((m) => ({ name: m.label, results: resultsOf(m.dataId) }));
    const { table, notes } = summaryTable(rows, list);
    let id = "";
    api.apply((p: Project) => {
      id = newId();
      const name = uniqueName(p, `Summary of ${sheet.name} by ${colName}`);
      const q = addSheets(p, [makeDataSheet(id, name, table)]);
      const text = [
        `${name}: one row per value of ${colName} in ${sheet.name}, from the family made for it.`,
        ...(notes.length ? ["", "Empty cells:", ...notes.map((x) => `- ${x}`)] : []),
        ...(failed.length ? ["", "Values with no family:", ...failed.map((f) => `- ${f.label}: ${f.error}`)] : []),
      ].join("\n");
      return addSheets(q, [{ ...makeInfoSheet(newId(), uniqueName(q, `About ${name}`), id), notes: text, constants: [] }]);
    });
    if (id) {
      // selected on Done: selecting it now would unmount this table's grid,
      // and the dialog with it
      setSummaryId(id);
      notify(`Made the summary table of ${rows.length} famil${rows.length === 1 ? "y" : "ies"}.`, { tone: "success" });
    }
  };

  if (stage !== "setup") {
    const done = stage === "done";
    return (
      <Modal title={`Split “${sheet.name}” into families`} className="replay-dialog" onClose={onClose}
        onSubmit={() => {
          const to = summaryId ?? made[0]?.dataId;
          onClose();
          if (to) api.select(to);
        }}
        actions={(
          <>
            <Button onClick={makeSummary} disabled={!!summaryId || !settled || !chosen.size}>
              {summaryId ? "Summary table made" : "Make the summary table"}
            </Button>
            <Button type="submit" variant="primary" disabled={!done}>Done</Button>
          </>
        )}>
        <div className="replay-log">
          <p className="replay-plan" role="status">
            {!done ? "Making the families…"
              : `${made.length} famil${made.length === 1 ? "y" : "ies"} made from ${n} value${n === 1 ? "" : "s"} of ${colName}`
                + `${failed.length ? `; ${failed.length} not made` : ""}.`}
          </p>
          <ul aria-label="Families">
            {made.map((m) => <li key={m.dataId}><strong>{m.label}</strong>: family “{m.name}”</li>)}
            {failed.map((f) => (
              <li key={`x${f.label}`} className="batch-failed">
                <strong>{f.label}</strong>: not made. {f.error.replace(/^./, (c) => c.toUpperCase())}.
              </li>
            ))}
          </ul>
          {made.length > 0 && (
            <p className="field-note" role="status">
              {settled ? "" : "Running the families’ analyses for the summary table…"}
            </p>
          )}
          {settled && (choices.length ? (
            <fieldset className="field-radios batch-numbers">
              <legend>Numbers for the summary table (one row per family)</legend>
              {choices.filter((c) => c.key).map(choiceRow)}
              {choices.some((c) => !c.key) && (
                <details className="batch-more">
                  <summary>Other numbers ({choices.filter((c) => !c.key).length})</summary>
                  {choices.filter((c) => !c.key).map(choiceRow)}
                </details>
              )}
            </fieldset>
          ) : made.length > 0 && <p className="field-note">The analyses gave no numbers to summarise.</p>)}
          <p className="field-note">
            Each family is an ordinary family in the group “{sheet.name} by {colName}”: edit one and
            only that family changes. “{sheet.name}” stays as it is. A number the results do not
            report (an IC50 not reached in the range tested, an ambiguous fit) is left empty in the
            summary, with why in the info sheet beside it.
          </p>
        </div>
      </Modal>
    );
  }

  const shown = plan.groups.slice(0, 12);
  return (
    <Modal title={`Split “${sheet.name}” into families`} className="replay-dialog" onClose={onClose}
      onSubmit={() => { void run(); }}
      actions={(
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={!!problem || api.readOnly}>
            {n && n <= SPLIT_MAX ? `Make ${n} famil${n === 1 ? "y" : "ies"}` : "Make the families"}
          </Button>
        </>
      )}>
      <p className="modal-text">
        One family per value of a column: that value’s rows, with the same analyses and graphs.
        This table stays as it is.
      </p>
      <Field label="Split by" id={`${uid}-col`}>
        <select id={`${uid}-col`} value={column}
          onChange={(e) => { setColumn(Number(e.target.value)); setUnpicked(new Set()); }}>
          {t.datasets.map((d, i) => <option key={i} value={i}>{d.name || `Column ${i + 1}`}</option>)}
        </select>
      </Field>
      {n > 0 && (
        <div className="import-preview split-groups" role="region" tabIndex={0}
          aria-label={`Values of ${colName}`}>
          <table>
            <thead><tr><th scope="col">{colName}</th><th scope="col">Rows</th></tr></thead>
            <tbody>
              {shown.map((g) => <tr key={g.label}><th scope="row">{g.label}</th><td>{g.rows.length}</td></tr>)}
              {n > shown.length && <tr><td colSpan={2}>and {n - shown.length} more</td></tr>}
            </tbody>
          </table>
        </div>
      )}
      <p className="field-note" role="status">
        {n ? `${n} value${n === 1 ? "" : "s"}, ${ruleText(plan.rule)}. Families follow the order of the table.` : ""}
        {plan.blankRows.length ? ` ${plan.blankRows.length} row${plan.blankRows.length === 1 ? " has" : "s have"} no ${colName} `
          + `(row${plan.blankRows.length === 1 ? "" : "s"} ${plan.blankRows.slice(0, 8).map((r) => r + 1).join(", ")}`
          + `${plan.blankRows.length > 8 ? " …" : ""}) and go${plan.blankRows.length === 1 ? "es" : ""} in no family.` : ""}
      </p>
      <Field label="Each family is" id={`${uid}-src`}>
        <select id={`${uid}-src`} value={src} onChange={(e) => setSrc(e.target.value)}>
          <option value={SELF}>A copy of this family (its rows of that value)</option>
          {tables.length > 0 && (
            <optgroup label="Another family of this project, filled with the rows">
              {tables.map((s) => <option key={s.id} value={`${TABLE}${s.id}`}>{s.name}</option>)}
            </optgroup>
          )}
          <optgroup label="A template, filled with the rows">
            {templates.map((x) => <option key={x.id} value={`${TEMPLATE}${x.id}`}>{x.name}</option>)}
          </optgroup>
        </select>
      </Field>
      {target && !target.self && (
        <fieldset className="field-radios split-columns">
          <legend>Columns that fill “{target.table.name}”, in this order</legend>
          {others.map((i) => (
            <label key={i} className="check-row">
              <input type="checkbox" checked={!unpicked.has(i)} onChange={() => {
                const next = new Set(unpicked);
                if (next.has(i)) next.delete(i); else next.add(i);
                setUnpicked(next);
              }} />
              <span>{t.datasets[i].name || `Column ${i + 1}`}</span>
            </label>
          ))}
          <p className="field-note">
            They go in the way Apply to new data fills a table from a file with these columns
            (in an XY table the first is X). Excluded values stay excluded.
          </p>
        </fieldset>
      )}
      {n > SPLIT_WARN && n <= SPLIT_MAX && (
        <p className="field-note split-many" role="note">
          This makes {n} families, {n * perFamily} sheets in all. To compare many compounds in one
          place, keep them as data sets of one XY table instead (Reshape… makes it): its curve fit
          lists every data set in one summary table.
        </p>
      )}
      {problem && <p className="field-note replay-err" role="alert">{problem}</p>}
      {api.readOnly && <p className="field-note replay-err" role="alert">
        This shared project is read-only: make a copy first.
      </p>}
    </Modal>
  );
}
