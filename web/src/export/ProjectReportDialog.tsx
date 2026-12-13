// File › Export project report… (P-134): pick a format, then the report
// is collected off screen (useProjectReport.tsx) while a progress toast
// says so, and saved as .html or .docx, or opened in the print dialog for
// a PDF.
import { useMemo, useState } from "react";
import { useProject } from "../app/context";
import Modal from "../components/Modal";
import { Button, notify } from "../components/ui";
import { exerciseWithheld } from "../share/exerciseStore";
import { stem } from "../share/bundle";
import { saveBlob } from "./download";
import { printReport } from "./printReport";
import { countsPhrase, familyPlans, reportCounts, type ReportDoc } from "./projectReport";
import { DOCX_MIME, reportDocx } from "./projectReportDocx";
import type { ReportFormat } from "./projectReportEvents";
import { reportHtml } from "./projectReportHtml";
import { useProjectReport } from "./useProjectReport";
import "./projectReport.css";

const TOAST = "project-report";

const FORMATS: { id: ReportFormat; label: string; hint: string }[] = [
  { id: "html", label: "Web page (.html)", hint: "One file with the figures inside: opens in any browser, offline." },
  { id: "pdf", label: "PDF, through the print dialog",
    hint: "Opens your browser's print dialog: choose Save as PDF as the destination." },
  { id: "docx", label: "Word document (.docx)", hint: "Opens in Word, LibreOffice and Google Docs." },
];

/** What a finished report holds, for the toast. */
function contents(doc: ReportDoc): string {
  const c = reportCounts(doc);
  return countsPhrase(c) + (c.undrawn.length
    ? `; not drawn in time: ${c.undrawn.map((n) => `“${n}”`).join(", ")}` : "");
}

export default function ProjectReportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { project, engineReady } = useProject();
  const report = useProjectReport();
  const [format, setFormat] = useState<ReportFormat>("html");
  const summary = useMemo(() => {
    const plans = familyPlans(project);
    const kids = plans.flatMap((f) => f.children);
    return countsPhrase({ families: plans.length, analyses: kids.filter((c) => c.kind === "results").length,
      graphs: kids.filter((c) => c.kind === "graph").length, undrawn: [] });
  }, [project]);

  const start = async () => {
    onClose();
    if (exerciseWithheld()) {
      notify("This exercise withholds its results until you commit answers in Help me choose, so there is "
        + "no report to export yet.", { tone: "info" });
      return;
    }
    if (!engineReady) {
      notify("The analysis engine is still starting; try again in a moment.", { tone: "info" });
      return;
    }
    if (report.busy) {
      notify("A project report is already being prepared: it is saved when it is ready.", { tone: "info" });
      return;
    }
    notify("Preparing the project report…", { tone: "progress", id: TOAST });
    const base = `${stem(project.title, "opendose-project")}-report`;
    try {
      const doc = await report.run();
      if (format === "docx") {
        const name = `${base}.docx`;
        saveBlob(new Blob([reportDocx(doc) as Uint8Array<ArrayBuffer>], { type: DOCX_MIME }), name);
        notify(`Saved “${name}”: ${contents(doc)}.`, { tone: "success", id: TOAST });
      } else if (format === "html") {
        const name = `${base}.html`;
        saveBlob(new Blob([reportHtml(doc)], { type: "text/html;charset=utf-8" }), name);
        notify(`Saved “${name}”: ${contents(doc)}.`, { tone: "success", id: TOAST });
      } else {
        await printReport(reportHtml(doc), `${project.title || "OpenDose project"}: project report`);
        notify(`Opened the project report in the print dialog: ${contents(doc)}. Choose Save as PDF to keep it.`,
          { tone: "success", id: TOAST });
      }
    } catch (e) {
      const why = String(e instanceof Error ? e.message : e).replace(/\.$/, "");
      notify(`Could not make the project report: ${why}. Try again, or export the parts from File › Share and export.`,
        { tone: "error", id: TOAST });
    }
  };

  return (
    <>
      {open && (
        <Modal title="Export project report" className="report-dialog" onClose={onClose}
          onSubmit={() => { void start(); }}
          actions={(
            <>
              <Button onClick={onClose}>Cancel</Button>
              <Button type="submit" variant="primary">{format === "pdf" ? "Print report" : "Save report"}</Button>
            </>
          )}>
          <p className="modal-text">
            One document with every data table in the navigator&apos;s order: graphs with their legends,
            results sentences and tables, checks, exclusions and methods, then how to cite OpenDose. Each
            part is as its sheet shows it now ({summary}).
          </p>
          <fieldset className="field-radios">
            <legend>Format</legend>
            {FORMATS.map((f) => (
              // the hint is the radio's description, not part of its name
              <label key={f.id}>
                <input type="radio" name="report-format" checked={format === f.id}
                  aria-describedby={`report-format-${f.id}`} onChange={() => setFormat(f.id)} />
                <span>{f.label}<span id={`report-format-${f.id}`} className="field-note report-format-hint"
                  aria-hidden="true">{f.hint}</span></span>
              </label>
            ))}
          </fieldset>
        </Modal>
      )}
      {report.host}
    </>
  );
}
