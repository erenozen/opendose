// File › Export project report… (P-134), callable from the command
// registry without loading the report code: a window event that
// <ProjectReportHost> (mounted once in App) answers.
const EVENT = "opendose-project-report";

export type ReportFormat = "html" | "pdf" | "docx";

export function openProjectReport(): void {
  window.dispatchEvent(new Event(EVENT));
}

export function onOpenProjectReport(fn: () => void): () => void {
  window.addEventListener(EVENT, fn);
  return () => window.removeEventListener(EVENT, fn);
}
