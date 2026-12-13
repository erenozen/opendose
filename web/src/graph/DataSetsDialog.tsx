// "Data sets on graph…" (P-133): which other tables' results a graph draws
// beside its own, and in the graph's Settings the list of those it draws
// now, with the reason for any it cannot.
import { useId, useMemo, useState } from "react";
import { useProject } from "../app/context";
import { resolveOptions } from "../app/analysis";
import Modal from "../components/Modal";
import { Button } from "../components/ui";
import { analysisTable } from "../project/leftOut";
import type { DataSheet, DataTableModel, GraphDataSet, GraphSheet } from "../project/types";
import { analysisDef, tableDef } from "../sheets/registry";
import type { GraphKindDef } from "../sheets/types";
import { dataSetCandidates, withArticle, type DataSetCandidate } from "./dataSets";
import { analysisNoun, type DataSetStatus } from "./useGraphDataSets";
import "./dataSets.css";

/** The Settings panel's list: each other table drawn, or why it is not. */
export function DataSetsList({ status }: { status: DataSetStatus[] }) {
  if (!status.length) return <p className="graph-sources-none">Only this graph&apos;s own table.</p>;
  return (
    <ul className="graph-sources-list">
      {status.map((d) => (
        <li key={d.entry.resultsId}>
          <span>“{d.tableName}”, from “{d.resultsName}”</span>
          {d.reason !== null && (
            <span className="field-note">
              {d.reason === "" ? "Waiting for its results…" : `Not drawn: ${d.reason}`}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

interface Row extends DataSetCandidate { resultsId: string }

export function DataSetsDialog({ graph, data, kind, own, status, onApply, onClose }: {
  graph: GraphSheet;
  data: DataSheet;
  kind: GraphKindDef;
  own: { table: DataTableModel; options: unknown; result: unknown };
  status: DataSetStatus[];
  onApply: (sets: GraphDataSet[]) => void;
  onClose: () => void;
}) {
  const { project, results } = useProject();
  const ids = useId();
  const type = data.table.type;
  const label = tableDef(type).label;
  const noun = analysisNoun(type, kind.analysis);
  const space = kind.dataSetSpace!;
  const mine = useMemo(() => space(own.table, own.options, own.result),
    [space, own.table, own.options, own.result]);
  const current = useMemo(() => graph.dataSets ?? [], [graph.dataSets]);
  const [chosen, setChosen] = useState(() => new Set(current.map((d) => d.resultsId)));

  const rows = useMemo(() => {
    if ("refused" in mine || !kind.analysis) return [];
    const found = dataSetCandidates(project, graph, {
      tableType: type, tableLabel: label, analysis: kind.analysis, analysisNoun: noun, space: mine,
      typeLabel: (t) => tableDef(t as DataTableModel["type"]).label,
      spaceOf: (d, res) => {
        const table = analysisTable(d.table, res.leftOut);
        const options = resolveOptions(analysisDef(table.type, res.analysis), res.options, table,
          project.prefs);
        return space(table, options, res.frozen ? res.cached ?? null : results.get(res.id)?.result ?? null);
      },
    });
    // a data set drawn now whose table no longer qualifies stays listed,
    // with its reason, so it can be taken off
    const listed = new Set(found.map((c) => c.resultsId));
    const stale = current.filter((d) => !listed.has(d.resultsId)).map((d): DataSetCandidate => {
      const st = status.find((x) => x.entry.resultsId === d.resultsId);
      return { tableId: d.tableId, tableName: st?.tableName ?? "", resultsId: d.resultsId,
        resultsName: st?.resultsName ?? "", reason: st?.reason || "It can no longer be drawn here." };
    });
    const staleTables = new Set(stale.map((d) => d.tableId));
    return [...found.filter((c) => !(c.resultsId === null && staleTables.has(c.tableId))), ...stale];
  }, [mine, kind.analysis, project, graph, type, label, noun, space, results, current, status]);

  const fitsOf = (tableId: string) => rows.filter((r) => r.tableId === tableId && r.resultsId).length;
  const toggle = (id: string, on: boolean) => setChosen((prev) => {
    const next = new Set(prev);
    if (on) next.add(id); else next.delete(id);
    return next;
  });
  const apply = () => {
    const kept = current.filter((d) => chosen.has(d.resultsId));
    const added = rows.filter((r): r is Row => !!r.resultsId && chosen.has(r.resultsId)
      && !current.some((d) => d.resultsId === r.resultsId))
      .map((r) => ({ tableId: r.tableId, resultsId: r.resultsId }));
    onApply([...kept, ...added]);
    onClose();
  };

  return (
    <Modal title="Data sets on graph" className="data-sets-dialog" onClose={onClose} onSubmit={apply}
      actions={(
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary">Update graph</Button>
        </>
      )}>
      <p className="modal-text">
        “{graph.name}” draws “{data.name}”. Add the data sets of other {label} tables
        with a {noun}: each is drawn at its own X values, with the points and curve of
        its own analysis.
      </p>
      {"refused" in mine ? (
        <p className="modal-text">
          Nothing else can be drawn here: {mine.refused.charAt(0).toLowerCase()}{mine.refused.slice(1)}
        </p>
      ) : !rows.length ? (
        <p className="modal-text">
          This project has no other data tables. Add {withArticle(label)} table with a {noun} and
          it can be drawn here.
        </p>
      ) : (
        <fieldset className="data-sets-list">
          <legend className="sr-only">Other tables</legend>
          {rows.map((r, i) => {
            const id = r.resultsId;
            const on = !!id && chosen.has(id);
            const note = `${ids}-${i}`;
            return (
              <label key={id ?? r.tableId} className="check-row">
                <input type="checkbox" checked={on} disabled={!id || (!!r.reason && !on)}
                  aria-describedby={note} onChange={(e) => id && toggle(id, e.target.checked)} />
                <span>
                  “{r.tableName}”{id && fitsOf(r.tableId) > 1 ? `, from “${r.resultsName}”` : ""}
                  {/* read as the box's description, not as part of its name */}
                  <span className="field-note" id={note} aria-hidden="true">
                    {r.reason ?? `Its points and ${noun}, “${r.resultsName}”.`}
                  </span>
                </span>
              </label>
            );
          })}
        </fieldset>
      )}
    </Modal>
  );
}
