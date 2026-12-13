// A dropped SVG, PNG or PDF that carries a figure recipe (P-112) opens as
// a new graph, with its tables, in the open project: the sheets are added
// as "Add from project…" adds them (project/merge.ts, the same dialog when
// a setting differs), the graph is selected, and the export settings and
// journal preset it was exported with are restored, so Download writes the
// same file again; so is the theme, when the file's colours came from it
// (recipe.ts themeToRestore). An image without a recipe gets a plain
// message.
import { useEffect, useRef, useState } from "react";
import { useProject } from "../app/context";
import { ConflictsDialog } from "../components/AddFromProject";
import { notify } from "../components/ui";
import { isExampleProject, markExample } from "../guide/firstRun";
import { newId } from "../project/ids";
import { mergeProjects, type MergeResult } from "../project/merge";
import { makeProject } from "../project/ops";
import type { Project, ResultsSheet } from "../project/types";
import { isDarkMode } from "../lib/palette";
import { findJournal, writeJournalChoice } from "./journals";
import { themeToRestore } from "./recipe";
import { onOpenRecipeFile, readRecipeFile } from "./recipeOpen";
import { useExportSettings } from "./useExportSettings";

const reason = (e: unknown) => String(e instanceof Error ? e.message : e).replace(/\.$/, "");
/** The first-run example gives way, as it does to an added project. */
const into = (p: Project) => (isExampleProject(p) ? makeProject(p.prefs, [], p.title) : p);

interface Ask { file: string; plan: MergeResult; answer: (add: boolean) => void }

export default function RecipeOpenHost() {
  const { store, apply, select, results, undo, prefs, setPrefs } = useProject();
  const [, setExport] = useExportSettings();
  const [ask, setAsk] = useState<Ask | null>(null);
  const busy = useRef(Promise.resolve());

  const openOne = async (file: File) => {
    const opened = await readRecipeFile(file.name, new Uint8Array(await file.arrayBuffer()),
      { prefs: store.project.prefs, ids: newId });
    if (!opened) {
      notify(`“${file.name}” holds no OpenDose figure recipe, so there is no graph to reopen. `
        + "Export the graph with “Embed the figure recipe” ticked (Export, Options), then drop that file.",
      { tone: "info" });
      return;
    }
    const plan = mergeProjects(into(store.project), opened.project, newId);
    if (plan.conflicts.length) {
      const add = await new Promise<boolean>((answer) => setAsk({ file: file.name, plan, answer }));
      setAsk(null);
      if (!add) return;
    }
    let done: MergeResult | null = null;
    let gaveWay = false;
    apply((p) => {
      const base = into(p);
      gaveWay = base !== p;
      done = mergeProjects(base, opened.project, newId);
      return done.project;
    });
    const r = done as MergeResult | null;
    if (!r) return; // a read-only shared project refused it (apply said so)
    // The reopened tables may keep the example's ids: they are the user's
    // now, so the next drop adds to them instead of replacing them.
    if (gaveWay) markExample(makeProject(r.project.prefs));
    const added = new Set(r.idMap.values());
    results.prime(r.project.sheets.filter((s): s is ResultsSheet => s.kind === "results" && added.has(s.id)));
    if (opened.export) setExport(opened.export);
    writeJournalChoice(findJournal(opened.journal) ? opened.journal : null);
    const theme = themeToRestore(opened.theme, isDarkMode() ? "dark" : "light",
      (opened.export ?? store.project.prefs.export)?.paper !== false);
    if (theme) setPrefs({ ...prefs, theme });
    // Undo takes the graph out and, if it came with one, the theme back
    const undoAll = () => { undo(); if (theme) setPrefs(prefs); };
    const graphId = r.idMap.get(opened.graphId)!;
    select(graphId);
    const name = r.project.sheets.find((s) => s.id === graphId)?.name ?? "";
    const also = theme ? ` and the ${theme} theme it was exported in` : "";
    notify(`Opened the graph “${name}” from “${file.name}”, with its export settings${also}.`, {
      tone: "success", action: { label: "Undo", onAction: undoAll },
    });
  };
  const openRef = useRef(openOne);
  openRef.current = openOne;

  useEffect(() => onOpenRecipeFile((file) => {
    busy.current = busy.current.then(() => openRef.current(file)).catch((e: unknown) => {
      notify(`Could not reopen a graph from “${file.name}”: ${reason(e)}.`, { tone: "error" });
    });
  }), []);

  if (!ask) return null;
  return <ConflictsDialog file={ask.file} plan={ask.plan} onAnswer={ask.answer} />;
}
