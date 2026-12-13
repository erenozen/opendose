import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { runEngine } from "../lib/engine";
import { exportPzfx, pzfxFileName, pzfxSelection } from "./pzfx";
import { resolveOptions } from "../app/analysis";
import { currentSavedWith } from "../app/reproduceCheck";
import { useProject } from "../app/context";
import { useUi } from "../app/ui";
import Modal from "../components/Modal";
import {
  Banner, Button, Field, Input, notify, SwapLabel, Textarea, useLabelSwap,
} from "../components/ui";
import { copyText, saveBlob } from "../export/download";
import { findSheet } from "../project/ops";
import { serializeProject } from "../project/persist";
import { sheetTable } from "../project/leftOut";
import type { DataSheet, Project } from "../project/types";
import { analysisDef } from "../sheets/registry";
import { hasShareLink, locationHash } from "./boot";
import { useBundleExport } from "./useBundleExport";
import { exportStatsTable } from "./statsTableExport";
import { usePptxExport } from "../export/usePptxExport";
import type { PptxScope } from "../export/pptx";
import { SHARE_EVENT, type RecipeImportRequest, type ShareRequest, type ValidationFor } from "./events";
import { familyProject, kb, makeFragment, SHARE_LIMIT } from "./link";
import { cleanTask, MAX_TASK_LENGTH, unmaskProject, type Exercise } from "./exercise";
import { exerciseState, exerciseWithheld, useExercise } from "./exerciseStore";
import {
  makeProtectedFragment, MIN_PASSWORD, suggestPassword, type ProtectedOutcome,
} from "./protect";
import "./share.css";

const ValidationPage = lazy(() => import("./ValidationPage"));
const PrivacyPage = lazy(() => import("./PrivacyPage"));
const ReplayDialog = lazy(() => import("./ReplayDialog"));
const BatchDialog = lazy(() => import("./BatchDialog"));
const PptxDialog = lazy(() => import("../export/PptxDialog"));
/** The PowerPoint export's progress toast, resolved in place. */
const PPTX_TOAST = "pptx-export";
const RecipeDialog = lazy(() => import("./RecipeDialog"));

/** Results-sheet options written out in full, with the sender's
 *  preferences applied, so a link computes the same numbers in a browser
 *  with other preferences (the link itself carries no preferences). */
function withResolvedOptions(p: Project): Project {
  return {
    ...p,
    sheets: p.sheets.map((s) => {
      if (s.kind !== "results") return s;
      const data = findSheet(p, s.parentId) as DataSheet | undefined;
      if (!data || data.kind !== "data") return s;
      const def = analysisDef(data.table.type, s.analysis);
      return { ...s, options: resolveOptions(def, s.options, sheetTable(s, data.table), p.prefs) };
    }),
  };
}

type Dialog =
  | { kind: "link"; dataId?: string }
  | { kind: "validation"; scope?: ValidationFor }
  | { kind: "privacy" }
  | { kind: "pptx"; from?: string | null; scope?: PptxScope }
  | { kind: "replay"; dataId?: string }
  | { kind: "batch"; dataId?: string }
  | RecipeImportRequest;

/**
 * Sharing, interoperability and trust: answers the commands in
 * ./events (share link, export bundle, validation page), shows the
 * read-only banner of a project opened from a link, and reacts to a
 * share link pasted into the address bar of an open tab.
 */
export default function ShareHost() {
  const api = useProject();
  const ui = useUi();
  // "#validation" and "#privacy" open those pages directly (linkable).
  const [dialog, setDialog] = useState<Dialog | null>(() =>
    (locationHash() === "#validation" ? { kind: "validation" }
      : locationHash() === "#privacy" ? { kind: "privacy" } : null));
  const bundle = useBundleExport();
  const runBundle = bundle.run;
  // the statistics table reads the project and results at the moment it is asked for
  const live = useRef({ api, ui });
  useEffect(() => { live.current = { api, ui }; });
  const pptx = usePptxExport();
  const exWithheld = exerciseWithheld(useExercise());

  // Data tables as a .pzfx file (all of them, or one table's).
  const savePzfx = useCallback(async (dataId?: string) => {
    if (!api.engineReady) {
      ui.notify("The analysis engine is still starting; try again in a moment.", { tone: "info" });
      return;
    }
    const p = api.store.project;
    const sel = pzfxSelection(p, dataId);
    const r = await runEngine((engine) => exportPzfx(engine, sel), { priority: "user" });
    if ("error" in r) { ui.notify(r.error, { tone: "error" }); return; }
    const one = dataId ? findSheet(p, dataId)?.name : undefined;
    saveBlob(new Blob([r.xml], { type: "application/xml" }), pzfxFileName(one ?? p.title));
    ui.notify(`Saved ${sel.tables.length} table${sel.tables.length === 1 ? "" : "s"} as .pzfx`
      + (r.messages.length ? `. ${r.messages.join(". ")}.` : "."), { tone: "success" });
  }, [api, ui]);

  useEffect(() => {
    const onReq = (e: Event) => {
      const req = (e as CustomEvent<ShareRequest>).detail;
      if (req.kind === "bundle") void runBundle();
      else if (req.kind === "xlsx") void runBundle("xlsx");
      else if (req.kind === "eln") void runBundle("eln");
      else if (req.kind === "eln-copy") void runBundle("eln-copy", req.graphId);
      else if (req.kind === "pzfx") void savePzfx(req.dataId);
      else if (req.kind === "stats") {
        const { api: a, ui: u } = live.current;
        void exportStatsTable(req.format, a.store.project, a.results, (text, o) => u.notify(text, o));
      }
      else setDialog(req);
    };
    // A share link pasted into an open tab only changes the hash: reload
    // so it opens the way a fresh visit does.
    const onHash = () => {
      if (hasShareLink()) window.location.reload();
      else if (locationHash() === "#validation") setDialog({ kind: "validation" });
      else if (locationHash() === "#privacy") setDialog({ kind: "privacy" });
    };
    window.addEventListener(SHARE_EVENT, onReq);
    window.addEventListener("hashchange", onHash);
    return () => {
      window.removeEventListener(SHARE_EVENT, onReq);
      window.removeEventListener("hashchange", onHash);
    };
  }, [runBundle, savePzfx]);

  const closeValidation = () => {
    setDialog(null);
    if (locationHash() === "#validation" || locationHash() === "#privacy") {
      try {
        history.replaceState(history.state, "", `${location.pathname}${location.search}`);
      } catch { /* ignore */ }
    }
  };

  const makeCopy = () => {
    // A new object, so the copy counts as a change and autosaves at once.
    // An exercise's analyses get their names back: the copy is the
    // instructor's project, results shown (P-126).
    const p = { ...unmaskProject(api.store.project, exerciseState().names) };
    api.replace(p, api.selectedId);
    ui.notify("Copied into this browser: edits now autosave here. The link stays as it was.",
      { tone: "success" });
  };

  return (
    <>
      <Banner tone="info" className="share-banner" open={api.readOnly}
        icon={(
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor"
            strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M6.5 9.5a3 3 0 0 0 4.24 0l2.12-2.12a3 3 0 0 0-4.24-4.24l-.7.7" />
            <path d="M9.5 6.5a3 3 0 0 0-4.24 0L3.14 8.62a3 3 0 0 0 4.24 4.24l.7-.7" />
          </svg>
        )}>
        <Banner.Title>Shared project. Make a copy to edit.</Banner.Title>
        <Banner.Detail>
          “{api.project.title}” opened from a link and is read-only; nothing
          from it is stored in this browser until you copy it.
          {exWithheld && " A copy shows the results this exercise withholds."}
        </Banner.Detail>
        <Banner.Actions>
          <Button variant="primary" onClick={makeCopy}>Make a copy</Button>
          <Button title="Leave the shared project and return to your own work"
            onClick={() => window.location.assign(`${location.pathname}${location.search}`)}>
            Close
          </Button>
        </Banner.Actions>
      </Banner>
      {dialog?.kind === "link" && (
        <ShareDialog dataId={dialog.dataId} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === "validation" && (
        <Suspense fallback={null}>
          <ValidationPage onClose={closeValidation} scope={dialog.scope} />
        </Suspense>
      )}
      {dialog?.kind === "privacy" && (
        <Suspense fallback={null}>
          <PrivacyPage onClose={closeValidation} />
        </Suspense>
      )}
      {dialog?.kind === "pptx" && (
        <Suspense fallback={null}>
          <PptxDialog from={dialog.from} initial={dialog.scope} onClose={() => setDialog(null)}
            onExport={(scope, o) => {
              setDialog(null);
              // A progress toast that resolves in place (DECISIONS 6). An
              // export already running answers "" and keeps its own toast.
              if (!pptx.busy) {
                ui.notify("Preparing the PowerPoint file…", { tone: "progress", id: PPTX_TOAST });
              }
              void pptx.run(scope, o).then((msg) => {
                if (msg) {
                  ui.notify(msg, { tone: msg.startsWith("Saved") ? "success" : "error", id: PPTX_TOAST });
                }
              });
            }} />
        </Suspense>
      )}
      {dialog?.kind === "replay" && (
        <Suspense fallback={null}>
          <ReplayDialog dataId={dialog.dataId} onClose={() => setDialog(null)} />
        </Suspense>
      )}
      {dialog?.kind === "batch" && (
        <Suspense fallback={null}>
          <BatchDialog dataId={dialog.dataId} onClose={() => setDialog(null)} />
        </Suspense>
      )}
      {pptx.host}
      {dialog?.kind === "recipe" && (
        <Suspense fallback={null}>
          <RecipeDialog initialFiles={dialog.files} fresh={dialog.fresh} onClose={() => setDialog(null)} />
        </Suspense>
      )}
      {bundle.host}
    </>
  );
}

function ShareDialog({ dataId, onClose }: { dataId?: string; onClose: () => void }) {
  const { store, results, selectedId } = useProject();
  // The link is a snapshot of the project as it is when the dialog opens.
  const [project] = useState(() => store.project);
  const family = useMemo(() => (dataId ? familyProject(project, dataId) : null), [project, dataId]);
  const target = family ?? project;
  const [withResults, setWithResults] = useState(true);
  const copied = useLabelSwap();
  // Submit attempts, so a too-short password shows its problem (forms.md).
  const [attempts, setAttempts] = useState(0);
  // Password protection is on by default: a link travels through e-mail,
  // chat and link scanners, and the data is inside it.
  const [protect, setProtect] = useState(true);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [sealed, setSealed] = useState<ProtectedOutcome | null>(null);
  const [busy, setBusy] = useState(false);
  const [sealError, setSealError] = useState("");
  // With the results goes the software that computed them, so a build
  // that opens the link later recomputes and compares them (P-58).
  // An exercise for students (P-126): a task, and what stays withheld
  // until they commit answers in Help me choose.
  const [asExercise, setAsExercise] = useState(false);
  const [task, setTask] = useState("");
  const [hideTest, setHideTest] = useState(true);
  const taskText = cleanTask(task);
  const taskProblem = asExercise && !taskText ? "Enter the task the student sees" : null;
  const exercise = useMemo((): Exercise | null => (asExercise && taskText
    ? { task: taskText, hideTest } : null), [asExercise, taskText, hideTest]);
  const shareOpts = useMemo(() => ({ keys: results.fingerprints(), selected: selectedId,
    savedWith: currentSavedWith(), ...(exercise ? { exercise } : {}) }),
  [results, selectedId, exercise]);
  const current = useMemo(() => makeFragment(withResolvedOptions(target),
    withResults ? results.snapshot() : undefined, undefined, shareOpts),
  [target, withResults, results, shareOpts]);

  const base = `${location.origin}${location.pathname}${location.search}`;
  const outcome = protect ? sealed : current;
  // no link until an exercise has its task (it would open without one)
  const url = outcome?.ok && !taskProblem ? `${base}${outcome.fragment}` : "";
  const what = family ? `“${family.title}”` : "this project";
  const tooShort = protect && password.length < MIN_PASSWORD;
  // Any change makes a new link: the old one no longer matches the dialog.
  const reset = () => { setSealed(null); setSealError(""); };

  const seal = async () => {
    if (tooShort) { setAttempts((n) => n + 1); return; }
    if (busy) return;
    setBusy(true);
    try {
      setSealed(await makeProtectedFragment(withResolvedOptions(target), password,
        withResults ? results.snapshot() : undefined, undefined, shareOpts));
    } catch (e) {
      setSealError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const copy = async () => {
    if (await copyText(url)) copied.flash("Link copied");
    else {
      notify("Could not copy the link: the browser refused the clipboard. Select the link and copy it.",
        { tone: "error" });
    }
  };
  const download = () => {
    const blob = new Blob([serializeProject(target, results.snapshot(),
      { keys: results.fingerprints(), selected: selectedId })], { type: "application/json" });
    const slug = target.title.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "opendose-project";
    saveBlob(blob, `${slug}.json`);
    onClose();
  };

  const tooLarge = !current.ok || (protect && sealed?.ok === false);
  const needsSeal = protect && !sealed;
  const submit = tooLarge ? download : taskProblem ? () => setAttempts((n) => n + 1)
    : needsSeal ? () => { void seal(); } : () => { void copy(); };

  return (
    <Modal title={family ? `Share “${family.title}”` : "Share this project"}
      className="share-dialog" onClose={onClose} onSubmit={submit}
      actions={!tooLarge ? (
        <>
          <Button className="spacer" onClick={download}>Download file instead</Button>
          <Button onClick={onClose}>Done</Button>
          {needsSeal ? (
            <Button type="submit" variant="primary" busy={busy} busyLabel="Locking…">
              Create protected link
            </Button>
          ) : (
            <Button type="submit" variant="primary">
              <SwapLabel swapped={copied.swapped} done="Copied">Copy link</SwapLabel>
            </Button>
          )}
        </>
      ) : (
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary">Download project file</Button>
        </>
      )}>
      {!tooLarge ? (
        <>
          <p className="modal-text">
            Anyone with this link can open a read-only copy of {what} in their
            browser, with no account, and make their own copy to edit. OpenDose
            uploads nothing, and the link does not change when you keep working.
          </p>
          <p className="share-warning" role="note">
            <strong>The data travel inside the link itself.</strong> Anyone who
            gets it, and any app it passes through (e-mail, chat, link previews,
            browser history), can read it{protect ? " without the password" : ""}.
            {protect
              ? " Send the password separately: by phone, in person or in another app, never in the same message as the link. A forgotten password cannot be recovered."
              : " For sensitive data, protect the link with a password, or send the project file through a channel your lab approves."}
          </p>
          <label className="field-check">
            <input type="checkbox" checked={protect}
              onChange={(e) => { setProtect(e.target.checked); reset(); }} />
            Protect with a password (recommended)
          </label>
          {protect && (
            <div className="share-password-row">
              <Field label="Link password" description={`At least ${MIN_PASSWORD} characters.`}
                error={tooShort ? `Enter at least ${MIN_PASSWORD} characters` : null}
                submitCount={attempts}>
                <Input type={showPassword ? "text" : "password"} value={password}
                  autoComplete="new-password" spellCheck={false}
                  onChange={(e) => { setPassword(e.target.value); reset(); }} />
              </Field>
              <Button onClick={() => {
                setPassword(suggestPassword()); setShowPassword(true); reset();
              }}>Suggest one</Button>
            </div>
          )}
          {protect && (
            <label className="field-check">
              <input type="checkbox" checked={showPassword}
                onChange={(e) => setShowPassword(e.target.checked)} />
              Show the password
            </label>
          )}
          {url && (
            <Field label="Share link"
              description={protect ? "Locked with the password above." : undefined}>
              <Input className="share-url" readOnly value={url}
                onFocus={(e) => e.currentTarget.select()} />
            </Field>
          )}
          <label className="field-check">
            <input type="checkbox" checked={withResults}
              onChange={(e) => { setWithResults(e.target.checked); reset(); }} />
            Include the computed results (the link opens with numbers shown at once)
          </label>
          <label className="field-check">
            <input type="checkbox" checked={asExercise}
              onChange={(e) => { setAsExercise(e.target.checked); reset(); }} />
            Make it an exercise: withhold the results until the student commits answers in
            Help me choose
          </label>
          {asExercise && (
            <div className="share-exercise">
              <Field label="Task for the student" error={taskProblem} submitCount={attempts}
                description="Shown in place of the results, with Help me choose.">
                <Textarea value={task} rows={3} maxLength={MAX_TASK_LENGTH}
                  onChange={(e) => { setTask(e.target.value); reset(); }} />
              </Field>
              <label className="field-check">
                <input type="checkbox" checked={hideTest}
                  onChange={(e) => { setHideTest(e.target.checked); reset(); }} />
                Also withhold which test was run (analysis names, settings and methods)
              </label>
              <p className="share-warning" role="note">
                <strong>Withheld in the app only.</strong> The answer travels inside the link:
                anyone who makes a copy, or reads what the link holds, sees the results. Use
                exercise links for practice, not for marked tests.
              </p>
            </div>
          )}
          <p className="field-note" role="status">
            {outcome?.ok ? kb(outcome.length) : `About ${kb(current.ok ? current.length : 0)}`}
            {withResults && outcome?.ok && !outcome.withResults
              ? ", without the computed results (they would not fit; they are recomputed on opening)"
              : ""}. Links stay under {kb(SHARE_LIMIT)} so they paste into e-mail and chat intact.
            {needsSeal && !tooShort && " Press Create protected link to lock it with this password."}
            {sealError && ` Could not lock the link: ${sealError}. Try again, or download the file instead.`}
          </p>
        </>
      ) : (
        <p className="modal-text" role="alert">
          {family ? `“${family.title}”` : "This project"} is too large for a
          link: about {kb(outcome?.length ?? current.length)}, and links are kept under {kb(SHARE_LIMIT)} so
          they paste into e-mail and chat intact. Send the project file
          instead; it opens in OpenDose with Open, in any browser.
        </p>
      )}
    </Modal>
  );
}
