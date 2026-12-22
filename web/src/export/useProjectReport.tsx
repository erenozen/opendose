// Collects the project report (projectReport.ts) from the app's own
// outputs, one sheet at a time, off screen, the way the export bundle
// does: each results sheet's panel, methods and report cards are drawn
// and read back (the tables as Copy for Word reads them, the sentence and
// methods as shown), its Checks row is taken from the same hook the pane
// uses, and each graph is drawn and exported as its PNG with the legend
// its graph sheet shows. Nothing here computes a statistic.
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useProject } from "../app/context";
import LiveGraph from "../layout/LiveGraph";
import { getRuntimeVersions } from "../lib/engine";
import { getNumberStyle, isDefaultStyle, localizeText } from "../lib/numberStyle";
import { findSheet } from "../project/ops";
import type { DataSheet, ExportPrefs, Project } from "../project/types";
import OffscreenResults from "../share/OffscreenResults";
import { analysisDef, tableDef } from "../sheets/registry";
import { citation, softwareSentence, versionLabel } from "./cite";
import { readSections } from "./clipboard";
import { waitForPlot } from "./figure";
import { graphPngBlob } from "./graph";
import {
  exclusionsOf, familyPlans, infoOf, mapText, probed, projectInfoSheets, type Probe, type ReportAnalysis, type ReportCheck,
  type ReportDoc, type ReportGraph,
} from "./projectReport";
import { ChecksProbe, LegendProbe, type LegendFacts } from "./ReportProbes";
import { DEFAULT_EXPORT } from "./settings";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const frames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
/** How long one sheet may take to compute and draw. */
const SHEET_TIMEOUT = 30000;
/** The Checks row settles when it has not changed for this long (its
 *  small-n and normality notes arrive from the engine after the result). */
const CHECKS_QUIET = 800;

interface Job {
  steps: string[];
  parts: Map<string, ReportAnalysis | ReportGraph>;
  settings: ExportPrefs;
  resolve: (doc: ReportDoc) => void;
  reject: (e: unknown) => void;
}

/** The finished document: the parts in navigator order, with the info
 *  sheets, citation and software, numbers in the project's decimal mark. */
function assemble(p: Project, parts: Map<string, ReportAnalysis | ReportGraph>): ReportDoc {
  const v = getRuntimeVersions();
  const doc: ReportDoc = {
    title: p.title,
    date: new Date().toISOString(),
    app: `OpenDose ${versionLabel()}`,
    software: softwareSentence(v),
    info: projectInfoSheets(p).map(infoOf),
    families: familyPlans(p).map((f) => ({
      id: f.data.id, name: f.data.name, kind: `${tableDef(f.data.table.type).label} table`,
      info: f.info.map(infoOf),
      items: f.children.map((c) => parts.get(c.id)).filter((x) => x !== undefined),
    })),
    citation: citation(v),
  };
  const style = getNumberStyle();
  return isDefaultStyle(style) ? doc : mapText(doc, (s) => localizeText(s, style));
}

export function useProjectReport() {
  const api = useProject();
  const [job, setJob] = useState<Job | null>(null);
  const [index, setIndex] = useState(0);
  const hostRef = useRef<HTMLDivElement>(null);
  const checks = useRef<Probe<ReportCheck[]>>({ value: null, changed: 0 });
  const legend = useRef<Probe<LegendFacts>>({ value: null, changed: 0 });

  const run = useCallback(() => new Promise<ReportDoc>((resolve, reject) => {
    if (job) { reject(new Error("a report is already being made")); return; }
    const p = api.store.project;
    const steps = familyPlans(p).flatMap((f) => f.children.map((c) => c.id));
    // Nothing is drawn yet: forget what an earlier report left.
    checks.current = { value: null, changed: 0 };
    legend.current = { value: null, changed: 0 };
    setIndex(0);
    setJob({ steps, parts: new Map(), resolve, reject,
      settings: { ...DEFAULT_EXPORT, ...(p.prefs.export ?? {}), transparent: false, scaleText: false } });
  }), [job, api]);

  const sheet = job ? findSheet(api.project, job.steps[index]) : undefined;

  useEffect(() => {
    if (!job) return;
    let live = true;
    const until = async (ok: () => boolean) => {
      const t0 = Date.now();
      while (live && !ok() && Date.now() - t0 < SHEET_TIMEOUT) await sleep(100);
      return ok();
    };
    const step = async () => {
      const host = hostRef.current;
      const p = api.project;
      if (sheet?.kind === "results" && host) {
        const data = findSheet(p, sheet.parentId) as DataSheet;
        const label = analysisDef(data.table.type, sheet.analysis)?.label ?? sheet.analysis;
        const resultOf = () => (sheet.frozen ? sheet.cached : api.results.get(sheet.id)?.result) ?? null;
        // the result, then the panel's code and paint, then a quiet Checks row
        const drawn = await until(() => resultOf() != null
          && !!host.querySelector(".bundle-results")?.childElementCount && !host.querySelector("[aria-busy=true]"));
        if (drawn) await until(() => probed(checks.current, sheet.id) !== null
          && Date.now() - checks.current.changed > CHECKS_QUIET);
        await frames();
        if (!live) return;
        const result = resultOf() as { error?: unknown } | null;
        const text = (sel: string) => host.querySelector(sel)?.textContent?.trim() ?? "";
        job.parts.set(sheet.id, {
          kind: "analysis", id: sheet.id, name: sheet.name, analysis: label, frozen: !!sheet.frozen,
          error: !drawn || !result ? "it was not computed in time; open the sheet, then export the report again"
            : result.error ? String(result.error) : null,
          sentence: text(".bundle-report .report-sentence p"),
          sections: readSections(host.querySelector<HTMLElement>(".bundle-results")),
          checks: probed(checks.current, sheet.id) ?? [],
          exclusions: exclusionsOf(sheet, data.table, data.name),
          methods: text(".bundle-methods .methods-text:not(.stats-methods) p"),
          statistics: text(".bundle-methods .stats-methods > p"),
        });
      } else if (sheet?.kind === "graph" && host) {
        const gd = await waitForPlot(host, SHEET_TIMEOUT);
        await until(() => !!probed(legend.current, sheet.id)?.ready);
        if (!live) return;
        const s = job.settings;
        const png = gd ? new Uint8Array(await (await graphPngBlob(gd, { ...s, format: "png" },
          sheet.settings.scheme)).arrayBuffer()) : null;
        if (!live) return;
        const facts = probed(legend.current, sheet.id);
        job.parts.set(sheet.id, {
          kind: "graph", id: sheet.id, name: sheet.name, frozen: !!sheet.frozen, png,
          width: s.width, height: s.height, legend: facts?.legend ?? "", others: facts?.others ?? [],
        });
      }
      if (!live) return;
      if (index + 1 < job.steps.length) setIndex(index + 1);
      else {
        job.resolve(assemble(api.store.project, job.parts));
        setJob(null);
      }
    };
    if (!job.steps.length) {
      job.resolve(assemble(api.store.project, job.parts));
      setJob(null);
      return;
    }
    step().catch((e: unknown) => { job.reject(e); setJob(null); });
    return () => { live = false; };
    // the step index drives this; sheet identity changes with every edit
  }, [job, index]); // eslint-disable-line react-hooks/exhaustive-deps

  let content: ReactNode = null;
  if (job && sheet?.kind === "results") {
    content = (
      <div ref={hostRef} className="export-host bundle-host" aria-hidden="true">
        <OffscreenResults key={sheet.id} sheet={sheet} />
        <ChecksProbe key={`c-${sheet.id}`} sheet={sheet} probe={checks} />
      </div>
    );
  } else if (job && sheet?.kind === "graph") {
    content = (
      <div ref={hostRef} className="export-host" aria-hidden="true"
        style={{ width: job.settings.width, height: job.settings.height }}>
        <LiveGraph key={sheet.id} graph={sheet} />
        <LegendProbe key={`l-${sheet.id}`} graph={sheet} probe={legend} />
      </div>
    );
  }
  return { run, busy: !!job, host: content ? createPortal(content, document.body) : null };
}
