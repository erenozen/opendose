// Answers File › Export project report… (projectReportEvents.ts). Mounted
// once in App; the report code loads on first use and stays mounted while
// a report is collected after its dialog closes.
import { lazy, Suspense, useEffect, useState } from "react";
import { onOpenProjectReport } from "./projectReportEvents";

const ProjectReportDialog = lazy(() => import("./ProjectReportDialog"));

export default function ProjectReportHost() {
  const [used, setUsed] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => onOpenProjectReport(() => { setUsed(true); setOpen(true); }), []);
  if (!used) return null;
  return (
    <Suspense fallback={null}>
      <ProjectReportDialog open={open} onClose={() => setOpen(false)} />
    </Suspense>
  );
}
