// "Make graph" beside a figure of the results (P-70): a graph sheet of
// that kind bound to this results sheet, placed after it and opened; once
// one exists the button opens it instead (as the Schild plot does).
import { useProject } from "../../app/context";
import { Button } from "../../components/ui";
import { newId } from "../../project/ids";
import { addSheets, findSheet, makeGraphSheet, uniqueName } from "../../project/ops";
import type { ResultsSheet } from "../../project/types";
import { graphDef } from "../registry";

export default function MakeGraphButton({ sheet, kind }: { sheet: ResultsSheet; kind: string }) {
  const { project, apply, select } = useProject();
  const data = findSheet(project, sheet.parentId);
  const def = data?.kind === "data" ? graphDef(data.table.type, kind) : undefined;
  if (!data || !def || sheet.frozen) return null;
  const existing = project.sheets.find((s) => s.kind === "graph" && s.resultsId === sheet.id
    && s.graphType === kind);
  if (existing) {
    return <Button size="sm" onClick={() => select(existing.id)}>Open “{existing.name}”</Button>;
  }
  const make = () => {
    const id = newId();
    apply((p) => addSheets(p, [makeGraphSheet(id, sheet.parentId, sheet.id, kind,
      { titles: { x: "", y: "" }, scheme: p.prefs.scheme },
      uniqueName(p, def.sheetName?.(data.name) ?? `${def.label} of ${data.name}`))], sheet.id));
    select(id);
  };
  return <Button size="sm" onClick={make}>Make graph</Button>;
}
