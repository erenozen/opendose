import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useProject } from "../app/context";
import { useUi } from "../app/ui";
import { currentSavedWith } from "../app/reproduceCheck";
import { citation, librariesPhrase, versionLabel } from "../export/cite";
import { saveBlob } from "../export/download";
import { waitForPlot } from "../export/figure";
import { graphPngBlob, graphSvg } from "../export/graph";
import { DEFAULT_EXPORT } from "../export/settings";
import LiveGraph from "../layout/LiveGraph";
import { OffscreenLayout } from "../layout/OffscreenLayout";
import { drawnLayoutLegend } from "../layout/offscreenLegend";
import { exportPage } from "../layout/pageExport";
import { svgPagesToPdf } from "../export/pdf";
import { resolveLayout } from "../project/layout";
import { getRuntimeVersions, runEngine } from "../lib/engine";
import { exportPzfx, pzfxSelection } from "./pzfx";
import { sheetTable } from "../project/leftOut";
import { findSheet } from "../project/ops";
import { serializeProject } from "../project/persist";
import { replayPlanOf } from "../project/replay";
import type { DataSheet, ExportPrefs, GraphSheet } from "../project/types";
import { resultsMatrix } from "../sheets/common/download";
import { analysisDef } from "../sheets/registry";
import { bundleFiles, stem, zipBundle, type BundleFile, type BundleInput } from "./bundle";
import { copyHtml } from "../export/clipboard";
import { ELN_MIME, elnArchive, elnClipboard } from "../export/eln";
import { legendFor } from "../report/legendFor";
import { valuesPhrase } from "../report/valuesAre";
import { familyEquivalence } from "../report/estimation/margins";
import { reportPrefsOf } from "../report/prefs";
import { projectProvenance } from "../report/provenance";
import { provenanceDeps, provenanceEnv } from "../report/provenanceDeps";
import { softwareLabel } from "../report/useReport";
import OffscreenResults from "./OffscreenResults";
import { projectWorkbook, renamedPhrase } from "../export/workbook";
import { sourceDataWorkbook } from "../export/sourceData";
import { readSourceData } from "../layout/sourceData";
import { XLSX_MIME } from "../export/xlsx";
import { projectScriptEntries, projectStatsTable } from "./statsTableExport";

type Step = { kind: "results" | "graph" | "layout"; id: string };

interface Job {
  /** The whole bundle, only the tables and results as a workbook, the
   *  bundle as an .eln file, or one graph's parts on the clipboard. */
  mode: "bundle" | "xlsx" | "eln" | "eln-copy";
  /** "Copy for ELN": the clipboard item, written inside the click with
   *  its contents still to come (as Safari and Chrome require). */
  clip?: ElnClip;
  steps: Step[];
  input: BundleInput;
  settings: ExportPrefs;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const frames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

/** The bundle's progress toast, resolved in place (DECISIONS 6). */
const BUNDLE_TOAST = "bundle-export";
const XLSX_TOAST = "xlsx-export";
const ELN_TOAST = "eln-export";

interface ElnClip {
  fill: (c: { html: string; plain: string } | null) => void;
  /** Settles when the browser has written it: true, or false to fall back. */
  written: Promise<boolean>;
}

/** A clipboard item whose HTML and text arrive later. */
function clipLater(): ElnClip {
  let fill: ElnClip["fill"] = () => {};
  const content = new Promise<{ html: string; plain: string } | null>((r) => { fill = r; });
  const part = (type: "text/html" | "text/plain") => content.then((c) => {
    if (!c) throw new Error("nothing to copy");
    return new Blob([type === "text/html" ? c.html : c.plain], { type });
  });
  const Item = (globalThis as { ClipboardItem?: typeof ClipboardItem }).ClipboardItem;
  const written = Item && navigator.clipboard?.write
    ? navigator.clipboard.write([new Item({ "text/html": part("text/html"), "text/plain": part("text/plain") })])
      .then(() => true, () => false)
    : Promise.resolve(false);
  return { fill, written };
}

/**
 * "Download export bundle": the project file, every data table as CSV
 * (wide and long), every results sheet as CSV, every graph as SVG, PNG
 * and PDF, every page layout as PDF and SVG, methods text, citation and a
 * README, in one zip. Results panels, graphs and layout pages are drawn
 * off screen one at a time (as "Export all graphs" does) and read back
 * exactly as the app shows and exports them.
 *
 * `run("xlsx")` draws only the results sheets and saves every data table
 * and results sheet as one Excel workbook (export/workbook.ts, P-64).
 */

export function useBundleExport() {
  const api = useProject();
  const ui = useUi();
  const [job, setJob] = useState<Job | null>(null);
  const [index, setIndex] = useState(0);
  const hostRef = useRef<HTMLDivElement>(null);

  const run = useCallback(async (mode: Job["mode"] = "bundle", graphId?: string) => {
    if (job) return;
    if (!api.engineReady) {
      ui.notify("The analysis engine is still starting; try again in a moment.", { tone: "info" });
      return;
    }
    const p = api.store.project;
    const graph = mode === "eln-copy" ? findSheet(p, graphId ?? "") : undefined;
    if (mode === "eln-copy" && graph?.kind !== "graph") return;
    const clip = mode === "eln-copy" ? clipLater() : undefined;
    const v = getRuntimeVersions();
    const input: BundleInput = {
      title: p.title,
      projectJson: serializeProject(p, api.results.snapshot(),
        { keys: api.results.fingerprints(), selected: api.selectedId, savedWith: currentSavedWith() }),
      tables: p.sheets.filter((s): s is DataSheet => s.kind === "data")
        .map((s) => ({ name: s.name, table: s.table })),
      results: [], graphs: [], layouts: [], methods: [],
      citation: citation(v),
      app: `OpenDose ${versionLabel()}`,
      libraries: librariesPhrase(v),
      date: new Date().toISOString(),
      skipped: [],
      legends: [],
      provenance: JSON.stringify(projectProvenance(p, provenanceDeps(api.results), provenanceEnv()), null, 2),
      replayPlan: replayPlanOf(p),
    };
    // The tables as .pzfx too, for collaborators who use Prism.
    if (mode === "bundle" || mode === "eln") try {
      const sel = pzfxSelection(p);
      if (sel.tables.length) {
        const px = await runEngine((engine) => exportPzfx(engine, sel), { priority: "user" });
        if ("xml" in px) input.pzfx = px.xml;
      }
    } catch { /* the bundle goes ahead without it */ }
    // Copy for ELN: the graph's analysis (its results sentence and
    // methods), then the graph
    const bound = graph?.kind === "graph" && graph.resultsId ? findSheet(p, graph.resultsId) : undefined;
    const steps: Step[] = graph ? [
      ...(bound?.kind === "results" ? [{ kind: "results" as const, id: bound.id }] : []),
      { kind: "graph" as const, id: graph.id },
    ] : [
      ...p.sheets.filter((s) => s.kind === "results").map((s) => ({ kind: "results" as const, id: s.id })),
      ...(mode === "xlsx" ? [] : [
        ...p.sheets.filter((s) => s.kind === "graph").map((s) => ({ kind: "graph" as const, id: s.id })),
        ...p.sheets.filter((s) => s.kind === "layout").map((s) => ({ kind: "layout" as const, id: s.id })),
      ]),
    ];
    const settings: ExportPrefs = {
      ...DEFAULT_EXPORT, ...(p.prefs.export ?? {}), transparent: false, scaleText: false,
    };
    setIndex(0);
    setJob({ mode, steps, input, settings, clip });
    if (mode === "xlsx") ui.notify("Preparing the Excel workbook…", { tone: "progress", id: XLSX_TOAST });
    else if (mode === "eln") ui.notify("Preparing the .eln file…", { tone: "progress", id: ELN_TOAST });
    else if (mode === "eln-copy") {
      ui.notify(`Preparing “${graph!.name}” for your notebook…`, { tone: "progress", id: ELN_TOAST });
    } else ui.notify("Preparing the export bundle…", { tone: "progress", id: BUNDLE_TOAST });
  }, [job, api, ui]);

  const step = job?.steps[index];
  const sheet = step ? findSheet(api.project, step.id) : undefined;

  useEffect(() => {
    if (!job) return;
    let live = true;
    const finishXlsx = () => {
      const b = job.input;
      const name = `${stem(b.title, "opendose-project")}.xlsx`;
      try {
        const wb = projectWorkbook({ title: b.title, app: b.app, date: b.date, tables: b.tables,
          results: b.results, skipped: b.skipped });
        saveBlob(new Blob([wb.bytes as Uint8Array<ArrayBuffer>], { type: XLSX_MIME }), name);
        const renamed = renamedPhrase(wb.renamed);
        ui.notify(`Saved “${name}”: ${b.tables.length} table${b.tables.length === 1 ? "" : "s"} and `
          + `${b.results.length} results sheet${b.results.length === 1 ? "" : "s"}`
          + (renamed ? `; ${renamed}` : "")
          + (b.skipped.length ? `; not included: ${b.skipped.join(", ")}` : "") + ".",
        { tone: "success", id: XLSX_TOAST });
      } catch (e) {
        const why = String(e instanceof Error ? e.message : e).replace(/\.$/, "");
        ui.notify(`Could not make “${name}”: ${why}. Export that table as CSV instead.`,
          { tone: "error", id: XLSX_TOAST });
      }
      setJob(null);
    };
    const finishCopy = async (clip: ElnClip) => {
      const b = job.input;
      const g = b.graphs[0];
      const graph = findSheet(api.project, job.steps[job.steps.length - 1].id);
      const name = graph?.name ?? "";
      if (!g?.png) {
        clip.fill(null);
        ui.notify(`Could not copy “${name}” for your notebook: the graph could not be drawn. `
          + "Open it, wait for it to appear, and try again.", { tone: "error", id: ELN_TOAST });
        return;
      }
      const c = elnClipboard({
        name, png: g.png, width: job.settings.width, height: job.settings.height,
        legend: b.legends?.find((l) => l.kind === "graph")?.text ?? null,
        sentence: b.legends?.find((l) => l.kind === "results")?.text ?? null,
        methods: b.methods[0]?.text ?? null, app: b.app,
      });
      clip.fill(c);
      if (await clip.written || await copyHtml(c.html, c.plain)) {
        ui.notify(`Copied “${name}” for your notebook: the figure, its legend`
          + `${b.legends?.some((l) => l.kind === "results") ? ", the results" : ""}`
          + `${b.methods.length ? " and the methods" : ""}. Paste it into the entry.`,
        { tone: "success", id: ELN_TOAST });
      } else {
        ui.notify(`Could not copy “${name}” for your notebook: the browser refused the clipboard. `
          + "Download the .eln file instead (File menu).", { tone: "error", id: ELN_TOAST });
      }
    };
    const finishEln = async (files: BundleFile[]) => {
      const st = stem(job.input.title, "opendose-project");
      const name = `${st}.eln`;
      const zip = await elnArchive({ title: job.input.title, stem: st, files, date: job.input.date,
        app: job.input.app });
      saveBlob(new Blob([zip as Uint8Array<ArrayBuffer>], { type: ELN_MIME }), name);
      ui.notify(`Saved “${name}” for your electronic lab notebook: ${files.length} files`
        + (job.input.skipped.length ? `; not included: ${job.input.skipped.join(", ")}` : "") + ".",
      { tone: "success", id: ELN_TOAST });
    };
    const finish = () => {
      if (job.mode === "xlsx") { finishXlsx(); return; }
      if (job.clip) {
        const clip = job.clip;
        void finishCopy(clip).catch(() => clip.fill(null)).finally(() => setJob(null));
        return;
      }
      // every results sheet has its result by now (each step waited for it)
      const files = bundleFiles({ ...job.input, stats: projectStatsTable(api.store.project, api.results).rows,
        scripts: projectScriptEntries(api.store.project, api.results) });
      if (job.mode === "eln") {
        void finishEln(files).catch((e: unknown) => {
          const why = String(e instanceof Error ? e.message : e).replace(/\.$/, "");
          ui.notify(`Could not make the .eln file: ${why}. Try again, or download the export bundle.`,
            { tone: "error", id: ELN_TOAST });
        }).finally(() => setJob(null));
        return;
      }
      const zip = zipBundle(files);
      saveBlob(new Blob([zip as Uint8Array<ArrayBuffer>], { type: "application/zip" }),
        `${stem(job.input.title, "opendose-project")}-bundle.zip`);
      ui.notify(`Export bundle saved: ${files.length} files`
        + (job.input.skipped.length ? `; not included: ${job.input.skipped.join(", ")}` : "") + ".",
      { tone: "success", id: BUNDLE_TOAST });
      setJob(null);
    };
    const go = async () => {
      if (!step) { finish(); return; }
      const host = hostRef.current;
      if (sheet?.kind === "graph" && host) {
        const gd = await waitForPlot(host, 30000);
        if (!live) return;
        if (gd) {
          const svg = await graphSvg(gd, { ...job.settings, format: "svg" }, sheet.settings.scheme);
          const png = await graphPngBlob(gd, { ...job.settings, format: "png" }, sheet.settings.scheme);
          // the graph's own PDF export path: the same SVG, embedded fonts (export/pdf.ts)
          const pdf = await svgPagesToPdf([{ svg, width: job.settings.width, height: job.settings.height }]);
          job.input.graphs.push({ name: sheet.name, svg, png: new Uint8Array(await png.arrayBuffer()),
            pdf: new Uint8Array(await pdf.arrayBuffer()) });
        } else job.input.skipped.push(sheet.name);
        const data = findSheet(api.project, sheet.parentId) as DataSheet | undefined;
        const bound = sheet.resultsId ? findSheet(api.project, sheet.resultsId) : undefined;
        if (data?.kind === "data") {
          const result = bound?.kind === "results"
            ? (bound.frozen ? bound.cached : api.results.get(bound.id)?.result) ?? null : null;
          job.input.legends!.push({ name: sheet.name, kind: "graph", text: legendFor({
            data, table: sheetTable(bound?.kind === "results" ? bound : null, data.table),
            graph: sheet as GraphSheet, result,
            options: bound?.kind === "results" ? bound.options : null,
            prefs: reportPrefsOf(api.project.prefs), software: softwareLabel(),
            valuesAre: valuesPhrase(api.project, data),
            equivalence: familyEquivalence(api.project.sheets, sheet as GraphSheet,
              (s) => api.results.get(s.id)?.result),
          }) });
        }
      } else if (sheet?.kind === "layout" && host) {
        // the page as the layout sheet exports it (layout/pageExport.ts)
        const layout = resolveLayout(sheet);
        const legend = await drawnLayoutLegend(host, layout, () => live);
        if (!legend) return;
        const opts = { dpi: 150, paper: true };
        const svg = await (await exportPage(host, layout, api.project, legend, { ...opts, format: "svg" })).text();
        const pdf = await exportPage(host, layout, api.project, legend, { ...opts, format: "pdf" });
        // what each panel plots, read from the same drawn graphs (P-65)
        const src = await readSourceData(host, layout, api.project, api.results,
          { name: sheet.name, app: job.input.app });
        if (!live) return;
        job.input.layouts!.push({ name: sheet.name, svg, pdf: new Uint8Array(await pdf.arrayBuffer()),
          sourceData: src.panels.length ? sourceDataWorkbook(src).bytes : null });
      } else if (sheet?.kind === "results" && host) {
        // Wait for the result, then for the panel's code and paint.
        const t0 = Date.now();
        while (live && Date.now() - t0 < 30000) {
          const has = sheet.frozen || api.results.get(sheet.id)?.result != null;
          if (has && host.querySelector(".bundle-results")?.childElementCount
            && !host.querySelector("[aria-busy=true]")) break;
          await sleep(100);
        }
        await frames();
        if (!live) return;
        const data = findSheet(api.project, sheet.parentId) as DataSheet | undefined;
        const matrix = resultsMatrix(host.querySelector<HTMLElement>(".bundle-results"));
        if (matrix.length && data) {
          job.input.results.push({
            name: sheet.name,
            analysis: analysisDef(data.table.type, sheet.analysis)?.label ?? sheet.analysis,
            data: data.name, matrix,
          });
        } else job.input.skipped.push(sheet.name);
        const methods = host.querySelector(".bundle-methods .methods-text p")?.textContent?.trim();
        const stats = host.querySelector(".bundle-methods .stats-methods > p")?.textContent?.trim();
        if (methods) job.input.methods.push({ name: sheet.name, text: stats && stats !== methods ? `${methods}\n\n${stats}` : methods });
        const sentence = host.querySelector(".bundle-report .report-sentence p")?.textContent?.trim();
        if (sentence) job.input.legends!.push({ name: sheet.name, kind: "results", text: sentence });
      }
      if (!live) return;
      if (index + 1 < job.steps.length) setIndex(index + 1);
      else finish();
    };
    go().catch((e: unknown) => {
      const why = String(e instanceof Error ? e.message : e).replace(/\.$/, "");
      job.clip?.fill(null);
      if (job.mode === "xlsx") {
        ui.notify(`Could not make the Excel workbook: ${why}. Try again, or export each table as CSV.`,
          { tone: "error", id: XLSX_TOAST });
      } else if (job.mode === "eln" || job.mode === "eln-copy") {
        ui.notify(`Could not make the ${job.mode === "eln" ? ".eln file" : "notebook copy"}: ${why}. `
          + "Try again, or download the export bundle.", { tone: "error", id: ELN_TOAST });
      } else {
        ui.notify(`Could not make the export bundle: ${why}. Try again, or export the parts one by one.`,
          { tone: "error", id: BUNDLE_TOAST });
      }
      setJob(null);
    });
    return () => { live = false; };
    // the step index drives this; sheet identity changes with every edit
  }, [job, index]); // eslint-disable-line react-hooks/exhaustive-deps

  let content: React.ReactNode = null;
  if (job && sheet?.kind === "graph") {
    content = (
      <div ref={hostRef} className="export-host" aria-hidden="true"
        style={{ width: job.settings.width, height: job.settings.height }}>
        <LiveGraph key={sheet.id} graph={sheet as GraphSheet} />
      </div>
    );
  } else if (job && sheet?.kind === "layout") {
    content = <OffscreenLayout key={sheet.id} layout={resolveLayout(sheet)} project={api.project} hostRef={hostRef} />;
  } else if (job && sheet?.kind === "results") {
    content = (
      <div ref={hostRef} className="export-host bundle-host" aria-hidden="true">
        <OffscreenResults key={sheet.id} sheet={sheet} />
      </div>
    );
  }
  return {
    run,
    host: content ? createPortal(content, document.body) : null,
  };
}
