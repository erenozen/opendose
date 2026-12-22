import { useId } from "react";
import {
  ASSAY_GROUPS, rememberStart, shownExample, startAssay, type AssayStart,
} from "../app/assayStarts";
import { useProject } from "../app/context";
import { isExampleProject } from "../guide/firstRun";
import { newId } from "../project/ids";
import { Button } from "./ui";
import Modal from "./Modal";
import "./assayStarts.css";

/** Opens an assay with example numbers or empty. The app's example, or an
 *  assay example nobody has edited, gives way to it; a project with the
 *  user's own data gets it as another table. */
function useStartAssay() {
  const { apply, select } = useProject();
  return (s: AssayStart, sample: boolean) => {
    let dataId = "";
    const made = apply((p) => {
      const r = startAssay(p, s, sample, isExampleProject(p) || !!shownExample(p), newId);
      dataId = r.dataId;
      return r.project;
    });
    rememberStart(made, dataId, s, sample);
    select(dataId);
  };
}

/** The assays by group, one button each. */
function AssayList({ current, onPick }: { current: string | null; onPick: (s: AssayStart) => void }) {
  const id = useId();
  return (
    <div className="assay-groups">
      {ASSAY_GROUPS.map((g, i) => (
        <div key={g.label} className="assay-group" role="group" aria-labelledby={`${id}-${i}`}>
          <h3 id={`${id}-${i}`}>{g.label}</h3>
          <div className="assay-buttons">
            {g.starts.map((s) => (
              <Button key={s.id} size="sm" title={s.does} aria-pressed={current === s.id}
                onClick={() => onPick(s)}>{s.name}</Button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/** Top of the workbench on a first visit: "What did you run?". It leaves
 *  once the project holds the user's own numbers (File, Start an assay…
 *  has the same list). */
export default function AssayStarts() {
  const { project, readOnly } = useProject();
  const start = useStartAssay();
  const titleId = useId();
  const shown = shownExample(project);
  if (readOnly || (!shown && !isExampleProject(project))) return null;
  return (
    <section className="assay-starts" aria-labelledby={titleId}>
      <div className="assay-starts-head">
        <h2 id={titleId}>What did you run?</h2>
        {shown ? (
          <p role="status">
            <strong>{shown.name}</strong>, with example numbers. {shown.does}{" "}
            <Button size="sm" variant="primary" onClick={() => start(shown, false)}>Enter my own data</Button>
          </p>
        ) : <p role="status">Pick your assay to see it set up with example numbers, or paste a block
          from Excel anywhere on this page.</p>}
      </div>
      <AssayList current={shown?.id ?? null} onPick={(s) => start(s, true)} />
    </section>
  );
}

/** File, Start an assay…: the same list for a project under way. */
export function AssayStartDialog({ onClose }: { onClose: () => void }) {
  const start = useStartAssay();
  return (
    <Modal title="Start an assay" className="modal-wide" onClose={onClose}
      actions={<Button onClick={onClose}>Cancel</Button>}>
      <p className="hint-block">Opens a new empty table with its analysis and graph set up. Your other tables stay.</p>
      <AssayList current={null} onPick={(s) => { onClose(); start(s, false); }} />
    </Modal>
  );
}
