import { useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useProject } from "../app/context";
import { useSimpleView } from "../app/simpleView";
import { currentSavedWith } from "../app/reproduceCheck";
import { useBatchExport } from "../export/BatchExport";
import { canCopySvg, copyGraphImage } from "../export/clipboard";
import { saveBlob } from "../export/download";
import { graphBlob, graphPngBlob, graphSvg, graphTextPt, type JournalExport } from "../export/graph";
import {
  choiceLabel, findJournal, JOURNALS, JOURNALS_FETCHED, journalPrefs, journalSummary,
  readJournalChoice, textRule, writeJournalChoice, type JournalChoice,
} from "../export/journals";
import { PPTX_EDIT_HINT } from "../export/officeText";
import { RECIPE_FORMATS, recipeText } from "../export/recipe";
import { openPptxExport } from "../share/events";
import {
  applyPreset, belowFontFloor, DPI_CHOICES, EXTENSIONS, FONT_FLOOR_PT, FORMATS, fileStem,
  fromUnit, isVector, JOURNAL_PRESETS, physicalLabel, rasterSize, sanitizeExport,
  supportsTransparency, toUnit, tooLarge,
} from "../export/settings";
import { useExportSettings } from "../export/useExportSettings";
import { DENSE_POINTS, hasWebglTraces } from "../graph/dense";
import { isDarkMode, type SchemeId } from "../lib/palette";
import type { ExportFormat, ExportPrefs } from "../project/types";
import { Button, Field, notify, Num, NumberField, SwapLabel, useLabelSwap } from "./ui";
import { MaybeFold } from "./Fold";
import Popover from "./ui/Popover";
import { belowStickyHeader } from "./ui/Popover.anchor";

/** "Embed the figure recipe" (P-112): off at every page load, and never
 *  saved, because it puts the graph's data inside the image. */
let embedRecipe = false;

/**
 * Export strip under a graph: format, size, resolution, Download and
 * Copy, plus an Options popover (units, journal sizes, background, colour
 * handling, export of every graph at once, PowerPoint). The last settings
 * are kept with the project.
 *
 * Feedback (DECISIONS 6): Download and Copy say they worked by swapping
 * their own label; a failure is an error toast with the next step; the
 * export of every graph is a progress toast that resolves in place.
 */
export default function ExportPanel({
  filename = "opendose-graph", leading, scheme, graphId,
}: {
  /** File name without extension (normally from the sheet name). */
  filename?: string;
  /** Rendered at the start of the strip, so graph controls share one row. */
  leading?: ReactNode;
  /** The graph's colour scheme, for mapping dark-theme colours to print. */
  scheme?: SchemeId;
  /** The graph sheet shown (for "Export to PowerPoint" of this graph). */
  graphId?: string;
}) {
  const { project } = useProject();
  const [settings, setSettings] = useExportSettings();
  const s = settings;
  const [width, setWidth] = useState(() => String(toUnit(s.width, s.unit)));
  const [height, setHeight] = useState(() => String(toUnit(s.height, s.unit)));
  const [dpi, setDpi] = useState(() => String(s.dpi));
  const [busy, setBusy] = useState(false);
  const simple = useSimpleView();
  const [note, setNote] = useState("");
  const [open, setOpen] = useState(false);
  const [onePdf, setOnePdf] = useState(true);
  const [recipe, setRecipeState] = useState(embedRecipe);
  const setRecipe = (on: boolean) => { embedRecipe = on; setRecipeState(on); };
  const [textPt, setTextPt] = useState<{ min: number | null; max: number | null }>(
    { min: null, max: null });
  const minPt = textPt.min;
  // A journal preset (P-108): kept per browser; it sets the size, format
  // and resolution when picked, and the text and TIFF compression of
  // every export while it stays picked.
  const [journal, setJournal] = useState<JournalChoice | null>(() => readJournalChoice());
  const journalId = useId();
  const jc = findJournal(journal);
  const jx: JournalExport | undefined = jc
    ? { text: textRule(jc.journal), tiff: jc.journal.tiffCompression.value ?? undefined } : undefined;
  const panelRef = useRef<HTMLDivElement>(null);
  const batch = useBatchExport();
  const downloaded = useLabelSwap();
  const copied = useLabelSwap();

  // Effective settings: what is typed now, falling back to the stored values.
  const num = (v: string) => (v.trim() === "" ? NaN : Number(v.trim().replace(",", ".")));
  const typedW = num(width);
  const typedH = num(height);
  const eff: ExportPrefs = {
    ...s,
    width: Math.max(Number.isFinite(typedW) && typedW > 0 ? fromUnit(typedW, s.unit) : s.width, 100),
    height: Math.max(Number.isFinite(typedH) && typedH > 0 ? fromUnit(typedH, s.unit) : s.height, 100),
    dpi: Math.min(Math.max(num(dpi) || s.dpi, 36), 2400),
  };
  const vector = isVector(eff.format);
  const px = rasterSize(eff.width, eff.height, eff.dpi);

  const commit = (patch: Partial<ExportPrefs>) => setSettings({ ...eff, ...patch });
  const resync = (next: ExportPrefs) => {
    setWidth(String(toUnit(next.width, next.unit)));
    setHeight(String(toUnit(next.height, next.unit)));
    setDpi(String(next.dpi));
  };
  // Stored settings changed from outside the strip (a graph reopened from
  // its recipe restores the size and journal it was exported with): show
  // them. A change the strip made itself leaves what was typed alone.
  const stored = `${s.width}|${s.height}|${s.dpi}|${s.unit}`;
  useEffect(() => {
    if (s.width !== eff.width || s.height !== eff.height || s.dpi !== eff.dpi) resync(s);
    setJournal(readJournalChoice());
  }, [stored]); // eslint-disable-line react-hooks/exhaustive-deps

  const target = () => (panelRef.current?.closest(".plot-card")
    ?.querySelector<HTMLElement>(".plot.js-plotly-plot")
    ?? document.querySelector<HTMLElement>(".plot.js-plotly-plot"));

  // Font floor: smallest (and largest) text at the exported size.
  const { width: ew, height: eh, scaleText } = eff;
  const jKey = journal ? `${journal.journal}:${journal.column}` : "";
  useEffect(() => {
    const gd = target();
    setTextPt(gd ? graphTextPt(gd, { ...s, width: ew, height: eh, scaleText }, jx)
      : { min: null, max: null });
  }, [ew, eh, scaleText, open, busy, jKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const pickJournal = (value: string) => {
    const [id, column] = value.split(":");
    const next = value ? { journal: id, column } : null;
    const found = findJournal(next);
    setJournal(found ? next : null);
    writeJournalChoice(found ? next : null);
    if (found) {
      const n = journalPrefs(eff, found.journal, found.column);
      setSettings(n);
      resync(n);
    }
  };

  const file = (ext: string) => `${filename}.${ext}`;
  // Failures name the graph as the user named it (the sheet), not its file.
  const graphName = project.sheets.find((x) => x.id === graphId)?.name ?? filename;
  const failed = (verb: string, why: string) =>
    notify(`Could not ${verb} “${graphName}”: ${why}`, { tone: "error" });

  const download = async () => {
    const gd = target();
    if (!gd) return;
    setNote("");
    if (!vector && tooLarge(px.w, px.h)) {
      failed("export", `${px.w} × ${px.h} px is too large to render. Lower the DPI or the size.`);
      return;
    }
    setSettings(eff);
    setBusy(true);
    try {
      const withRecipe = recipe && graphId && RECIPE_FORMATS.has(eff.format)
        ? recipeText(project, graphId, { export: sanitizeExport(eff), journal,
          theme: isDarkMode() ? "dark" : "light", savedWith: currentSavedWith() })
        : undefined;
      const blob = await graphBlob(gd, eff, scheme, jx, withRecipe);
      const name = file(EXTENSIONS[eff.format]);
      saveBlob(blob, name);
      downloaded.flash(`Downloaded “${name}”.`);
      // Dense graphs draw their points with WebGL (graph/dense.ts): a
      // vector file then holds those points as an embedded image.
      if (vector && hasWebglTraces(gd)) {
        setNote(`This graph has more than ${DENSE_POINTS.toLocaleString("en-US")} points, drawn with WebGL: `
          + `in the ${eff.format.toUpperCase()} file they are one embedded image; axes, text and lines stay vector.`);
      }
    } catch {
      failed("export", "it did not render at that size. Try a smaller size or a lower DPI.");
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    const gd = target();
    if (!gd) return;
    setNote("");
    const png = { ...eff, format: "png" as const };
    const size = rasterSize(png.width, png.height, png.dpi);
    if (tooLarge(size.w, size.h)) {
      failed("copy", `${size.w} × ${size.h} px is too large to copy. Lower the DPI or the size.`);
      return;
    }
    const svg = canCopySvg();
    const outcome = await copyGraphImage(() => graphPngBlob(gd, png, scheme, jx),
      () => graphSvg(gd, { ...eff, format: "svg" }, scheme, jx));
    if (outcome === "copied") {
      copied.flash(svg ? "Copied as PNG and SVG: paste into Word or PowerPoint."
        : "Copied as PNG: paste into Word or PowerPoint.");
    }
    else {
      // No image clipboard here (or permission refused): download instead.
      try {
        const name = file("png");
        saveBlob(await graphPngBlob(gd, png, scheme, jx), name);
        notify(`This browser cannot copy pictures, so “${name}” was downloaded instead.`,
          { tone: "info" });
      } catch {
        failed("copy", "the browser refused the picture. Use Download instead.");
      }
    }
  };

  const exportAll = async () => {
    const ids = project.sheets.filter((x) => x.kind === "graph").map((x) => x.id);
    if (!ids.length) return;
    setNote("");
    setSettings(eff);
    // A long operation: one progress toast, resolved in place.
    const id = "export-all-graphs";
    notify(`Exporting ${ids.length} graph${ids.length === 1 ? "" : "s"}…`, { tone: "progress", id });
    const msg = await batch.run(ids, eff, `${fileStem(project.title, "opendose")}-graphs`,
      eff.format === "pdf" && onePdf, jx);
    notify(msg, { tone: /^Could not/.test(msg) ? "error" : "success", id });
  };

  const setFormat = (f: ExportFormat) => commit({ format: f });
  const graphCount = project.sheets.filter((x) => x.kind === "graph").length;
  const working = busy || batch.busy;

  return (
    <div className="export-panel" ref={panelRef}>
      {leading}
      <div className="export-actions">
        <Button onClick={download} disabled={batch.busy} busy={busy} busyLabel="Exporting…">
          <SwapLabel swapped={downloaded.swapped} done="Downloaded">Download</SwapLabel>
        </Button>
        <Button variant="ghost" onClick={copy} disabled={working}
          aria-label="Copy graph for Word or PowerPoint"
          title="Copy the graph as a picture (PNG, and SVG where the browser allows) to paste into Word or PowerPoint">
          <SwapLabel swapped={copied.swapped} done="Copied">Copy</SwapLabel>
        </Button>
        {/* Options: a popover in the top layer (the graph card clips its
            overflow), below the button or above it, whichever has room. */}
        <Popover open={open} onOpenChange={setOpen}>
          <Popover.Trigger variant="ghost">Options</Popover.Trigger>
          <Popover.Content className="export-pop" aria-label="Export options"
            side="bottom" align="end" collisionPadding={belowStickyHeader}>
            <fieldset className="field-radios export-fieldset">
              <legend>Size unit</legend>
              {(["px", "mm", "in"] as const).map((u) => (
                <label key={u}>
                  <input type="radio" name="export-unit" checked={s.unit === u}
                    onChange={() => { const n = { ...eff, unit: u }; setSettings(n); resync(n); }} />
                  {u === "px" ? "Pixels (96 per inch)" : u === "mm" ? "Millimetres" : "Inches"}
                </label>
              ))}
            </fieldset>
            <fieldset className="export-fieldset">
              <legend>Journal figure</legend>
              <Field label="Journal preset" id={journalId}
                description={jc ? `${journalSummary(jc.journal, jc.column)}.` : undefined}>
                <select id={journalId} value={jKey} onChange={(e) => pickJournal(e.target.value)}>
                  <option value="">None: size and text as set here</option>
                  {JOURNALS.flatMap((j) => j.columns.map((c) => (
                    <option key={`${j.id}:${c.id}`} value={`${j.id}:${c.id}`}>{choiceLabel(j, c)}</option>
                  )))}
                </select>
              </Field>
              <p className="hint-block">
                {jc ? (
                  <>
                    Read from <a href={jc.column.source} target="_blank" rel="noreferrer">
                    {jc.journal.name}&apos;s author guidelines</a> on <Num>{JOURNALS_FETCHED}</Num>; they change, so
                    check them before you submit. The graph on screen stays as it is.
                  </>
                ) : (
                  <>
                    Sets the width, the format and resolution, and the text font and sizes of the file.
                    Science, Cell Press and JBC are not listed: their guideline pages could not be
                    read on <Num>{JOURNALS_FETCHED}</Num>.
                  </>
                )}
              </p>
              <span className="export-sub">Typical widths</span>
              <div className="export-presets">
                {JOURNAL_PRESETS.map((p) => (
                  <Button key={p.id} size="sm" title={`Typical: ${p.note}`}
                    onClick={() => { const n = applyPreset(eff, p, eff.dpi >= 600 ? 600 : 300);
                      setSettings(n); resync(n); }}>
                    {p.label} <span className="export-sub">{p.widthMm} mm</span>
                  </Button>
                ))}
              </div>
              <div className="export-presets" role="group" aria-label="Resolution">
                {DPI_CHOICES.map((d) => (
                  <Button key={d} size="sm" aria-pressed={eff.dpi === d}
                    onClick={() => { setDpi(String(d)); commit({ dpi: d }); }}>
                    {d} dpi
                  </Button>
                ))}
              </div>
              <p className="hint-block">
                Journals usually ask for 300 dpi (photos, colour) or 600 dpi
                (line art) at the printed width. Check your journal&apos;s guide.
              </p>
            </fieldset>
            <div className="export-checks">
              <label className="check-row">
                <input type="checkbox" checked={s.scaleText}
                  onChange={(e) => commit({ scaleText: e.target.checked })} />
                <span>Scale the graph as shown (text grows or shrinks with it)</span>
              </label>
              {s.scaleText && (
                <p className="hint-block">
                  Text and line sizes set in points (Format graph, Format axes) print at
                  that size only with this off.
                </p>
              )}
              <label className="check-row">
                <input type="checkbox" checked={s.transparent && supportsTransparency(s.format)}
                  disabled={!supportsTransparency(s.format)}
                  onChange={(e) => commit({ transparent: e.target.checked })} />
                <span>
                  Transparent background
                  {!supportsTransparency(s.format) && (
                    <span className="export-sub"> (not in {s.format.toUpperCase()})</span>
                  )}
                </span>
              </label>
              <label className="check-row">
                <input type="checkbox" checked={s.paper}
                  onChange={(e) => commit({ paper: e.target.checked })} />
                <span>Print colours in dark theme</span>
              </label>
              <label className="check-row">
                <input type="checkbox" checked={recipe} disabled={!graphId}
                  aria-describedby={`${journalId}-recipe`}
                  onChange={(e) => setRecipe(e.target.checked)} />
                <span>
                  Embed the figure recipe
                  {!RECIPE_FORMATS.has(s.format) && (
                    <span className="export-sub"> (SVG, PNG and PDF only)</span>
                  )}
                </span>
              </label>
              <p className="hint-block" id={`${journalId}-recipe`}>
                The graph&apos;s data table, analysis and settings then travel inside the file,
                where anyone who gets it can read them. Drop the file on OpenDose to reopen the graph.
              </p>
            </div>
            <div className="export-all">
              {eff.format === "pdf" && (
                <label className="check-row">
                  <input type="checkbox" checked={onePdf}
                    onChange={(e) => setOnePdf(e.target.checked)} />
                  <span>One PDF, a page per graph</span>
                </label>
              )}
              <Button onClick={exportAll} disabled={busy || !graphCount} busy={batch.busy}
                busyLabel={`Exporting ${batch.progress}…`}>
                {`Export all ${graphCount} graph${graphCount === 1 ? "" : "s"} as `
                  + (eff.format === "pdf" && onePdf ? "one PDF" : `${s.format.toUpperCase()} (zip)`)}
              </Button>
            </div>
            <div className="export-all">
              <Button disabled={working || !graphCount}
                onClick={() => { setOpen(false); openPptxExport(graphId ?? null,
                  graphId ? { kind: "graph", graphId } : { kind: "all" }); }}>
                Export to PowerPoint (.pptx)…
              </Button>
              <p className="hint-block">One slide per graph. {PPTX_EDIT_HINT}</p>
            </div>
            <details className="export-help">
              <summary>About the formats</summary>
              <p>
                SVG and PDF are vector files: lines and text stay sharp at
                any size, and PDF text stays text. PNG, TIFF, JPEG and WebP
                are pixels; their sharpness is set by the DPI. TIFF and
                JPEG have no transparency, so semitransparent colours are
                flattened onto white there; PNG, WebP, SVG and PDF keep it.
              </p>
              <p>
                EPS is not offered: modern journal systems and vector
                editors accept PDF or SVG instead. PDFs embed Inter and an
                Arial-compatible sans, so symbols come out as typed; text
                in the system, serif or monospace fonts uses the PDF&apos;s
                standard fonts, which spell a few symbols (the minus sign,
                Greek letters) with their closest equivalent.
              </p>
            </details>
          </Popover.Content>
        </Popover>
      </div>
      <MaybeFold on={simple} title="File format and size"
        detail={`${s.format.toUpperCase()}, ${width} × ${height} ${s.unit}${vector ? "" : `, ${dpi} DPI`}`}>
      <div className="export-fields" role="group" aria-label="Export graph">
        <span className="export-title" aria-hidden="true">Export</span>
        <select value={s.format} aria-label="Export format"
          onChange={(e) => setFormat(e.target.value as ExportFormat)}>
          {FORMATS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
        </select>
        <NumberField label="Width" unit={s.unit} value={width} onValueChange={setWidth}
          fieldClassName="export-num" />
        <NumberField label="Height" unit={s.unit} value={height} onValueChange={setHeight}
          fieldClassName="export-num" />
        {!vector && (
          <NumberField label="DPI" aria-label="Resolution (DPI)" integer value={dpi}
            onValueChange={setDpi} fieldClassName="export-num" />
        )}
      </div>
      </MaybeFold>
      <div className="export-notes">
        <span className="export-hint">
          {vector ? physicalLabel(eff.width, eff.height)
            : `${px.w} × ${px.h} px, ${(px.w / eff.dpi).toFixed(1)} × ${(px.h / eff.dpi).toFixed(1)} in`}
        </span>
        <span className="status-slot" role="status">
          {jc ? (
            <span className="export-hint">
              {choiceLabel(jc.journal, jc.column)}
              {textPt.min !== null && textPt.max !== null
                && `: text ${textPt.min === textPt.max ? textPt.min : `${textPt.min} to ${textPt.max}`} pt`}
            </span>
          ) : belowFontFloor(minPt) && (
            <span className="export-warn">
              Smallest text prints at {minPt} pt; journals usually want at least {FONT_FLOOR_PT} pt.
            </span>
          )}
        </span>
        <span className="status-slot" role="status">{note && <span className="export-note">{note}</span>}</span>
        <span className="status-slot" role="status">
          {recipe && RECIPE_FORMATS.has(s.format) && (
            <span className="export-hint">Recipe on: the graph&apos;s data travels in the file</span>
          )}
        </span>
      </div>
      {batch.host}
    </div>
  );
}
