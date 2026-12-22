import { useState, type RefObject } from "react";
import { useProject } from "../app/context";
import { SCHEME_LIST, type SchemeId } from "../lib/palette";
import { autosaveEnabled, setAutosaveEnabled } from "../project/autosave";
import { forgetBrowserData } from "../project/forget";
import type { Prefs, TableType } from "../project/types";
import { REGISTRY, TABLE_ORDER } from "../sheets/registry";
import { ERROR_BAR_LABELS, type ErrorBarKind } from "../types";
import {
  DECIMAL_LABELS, P_FLOOR_LABELS, P_STYLE_LABELS, SMD_LABELS, VARIANCE_LABELS, reportPrefsOf,
  thousandsLabels, type PFloor, type PStyle, type ReportPrefs, type SmdPref, type VariancePref,
} from "../report/prefs";
import type { ThousandsStyle } from "../lib/numberStyle";
import { Button, FileButton, Popover, SwapLabel, notify, useLabelSwap } from "./ui";
import { downloadKit, openLabKitImport } from "../app/labKit";
import StorageNote from "./StorageNote";
import GroupColorPins from "./GroupColorPins";
import FigureStylesPrefs from "./FigureStylesPrefs";

/** Every keyboard binding in the app, by where it works. Keep in sync
 *  with useShortcuts, the navigator, the data grid, the layout canvas,
 *  floating notes and the dialogs. */
const SHORTCUTS: { area: string; keys: [string, string][] }[] = [
  { area: "Anywhere", keys: [
    ["Ctrl/⌘ Z", "Undo"],
    ["Ctrl/⌘ Shift Z, Ctrl Y", "Redo"],
    ["Ctrl/⌘ K", "Find a command or sheet: type part of its name, ↑ ↓, Enter"],
    ["Ctrl/⌘ S", "Save the project file"],
    ["Ctrl/⌘ O", "Open a project or a Prism file"],
    ["Ctrl/⌘ /", "Open or close Help"],
    ["Ctrl/⌘ P", "Print the selected sheet"],
    ["Esc", "Close a dialog, menu, popover or the navigator drawer"],
  ] },
  { area: "Navigator", keys: [
    ["↑ ↓, Home, End", "Move between rows"],
    ["→ / ←", "Expand / collapse (or go to the parent row)"],
    ["Enter, Space", "Open the sheet or note; fold or unfold a section or group"],
    ["F2, double-click", "Rename the sheet or group"],
    ["Delete", "Delete the sheet, note, or group (a group's sheets stay)"],
    ["Alt ↑ / ↓", "Move the sheet or group up / down"],
    ["Shift F10, ⋯", "Menu: groups, templates, analyze like, notes, formats"],
    ["* / −", "Expand all / collapse all"],
    ["Drag a sheet", "Onto a group to move it in, a section title to take it out, another sheet to reorder"],
  ] },
  { area: "Data table", keys: [
    ["Arrows, Enter, Shift Enter", "Move between cells"],
    ["Shift arrows", "Select a block of cells"],
    ["Ctrl/⌘ arrows", "Jump to the edge of the data (with Shift: select up to it)"],
    ["Home, End", "First or last cell of the row (while editing a cell: start or end of its text)"],
    ["Ctrl/⌘ Home, End", "First cell of the table, or its last row and column with a value"],
    ["Ctrl/⌘ A", "Select the whole table (while editing a cell: its text first)"],
    ["Ctrl/⌘ D", "Fill down from the top row of the selection (one row: from the row above)"],
    ["Ctrl/⌘ C, X, V", "Copy, cut, paste (tab-separated)"],
    ["Delete", "Clear the selected block"],
    ["Ctrl/⌘ E", "Exclude / include the value(s)"],
    ["Ctrl/⌘ Shift Enter", "Insert a row below"],
    ["Ctrl/⌘ F", "Find in the table"],
    ["Ctrl H, ⌘ Shift H", "Replace in the table (only while the table has focus: elsewhere Ctrl H is the browser's history)"],
  ] },
  { area: "Workbench", keys: [
    ["← / → on the analysis tabs", "Switch analysis"],
    ["Arrows on a splitter", "Resize the panes"],
    ["Arrows on a note's grip", "Move a floating note (Shift: further)"],
    ["Esc in a note", "Fold it into its chip"],
  ] },
  { area: "Layout page", keys: [
    ["Arrows", "Move the selected item (Shift: 10 mm)"],
    ["Alt arrows", "Resize it"],
    ["Delete", "Remove it from the page"],
    ["Esc", "Deselect"],
  ] },
];

/** Preferences: kept in this browser and copied into the open project.
 *  Opened from View › Preferences… (or the palette) and placed under the
 *  View menu's trigger, which gets focus back when it closes. */
export default function PreferencesPopover({ open, onOpenChange, anchor }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  anchor: RefObject<HTMLElement | null>;
}) {
  const { prefs, setPrefs } = useProject();
  // Privacy on this computer: the autosave switch and "Forget".
  const [autosaveOn, setAutosaveOn] = useState(autosaveEnabled);
  const [forget, setForget] = useState<"" | "confirm" | "busy" | "blocked">("");
  const forgetNow = async () => {
    setForget("busy");
    const r = await forgetBrowserData();
    if (r.database === "blocked") { setForget("blocked"); return; }
    // Start again as on a first visit: no share link, no example.
    location.replace(location.pathname);
  };
  const set = <K extends keyof Prefs>(k: K, v: Prefs[K]) => setPrefs({ ...prefs, [k]: v });
  // Lab kit (P-75): this browser's set-up as one file, and back.
  const kitSaved = useLabelSwap();
  const exportKit = async () => {
    try {
      await downloadKit();
      kitSaved.flash("Lab kit downloaded");
    } catch (e) {
      notify(`Could not export the lab kit: ${String(e instanceof Error ? e.message : e).replace(/\.$/, "")}.`,
        { tone: "error" });
    }
  };
  // Reporting (src/report): P-value style, "ns", default effect sizes.
  const report = reportPrefsOf(prefs);
  const setReport = (patch: Partial<ReportPrefs>) => set("report", { ...report, ...patch });
  // Decimal comma and thousands (P-80): stored only when not the default.
  const setNumbers = (decimal: "." | ",", thousands: ThousandsStyle) => {
    const { decimal: _d, thousands: _t, ...rest } = report;
    void _d; void _t;
    set("report", {
      ...rest,
      ...(decimal === "," ? { decimal } : {}),
      ...(thousands !== "none" ? { thousands } : {}),
    });
  };

  return (
    <Popover open={open} onOpenChange={onOpenChange} anchor={anchor}>
        <Popover.Content className="prefs-pop" aria-label="Preferences" align="end">
          <h2 className="prefs-title">Preferences</h2>
          <label className="field">
            <span>New data tables start as</span>
            <select value={prefs.defaultTableType}
              onChange={(e) => set("defaultTableType", e.target.value as TableType)}>
              {TABLE_ORDER.map((t) => <option key={t} value={t}>{REGISTRY[t].label}</option>)}
            </select>
          </label>
          <label className="field">
            <span>Error bars on new XY fits</span>
            <select value={prefs.errorBars}
              onChange={(e) => set("errorBars", e.target.value as ErrorBarKind)}>
              {(Object.keys(ERROR_BAR_LABELS) as ErrorBarKind[]).map((k) => (
                <option key={k} value={k}>{ERROR_BAR_LABELS[k]}</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Confidence intervals on new fits</span>
            <select value={prefs.ciMethod}
              onChange={(e) => set("ciMethod", e.target.value as Prefs["ciMethod"])}>
              <option value="asymptotic">Asymptotic (symmetrical)</option>
              <option value="profile">Profile likelihood (asymmetrical)</option>
            </select>
          </label>
          <label className="field">
            <span>Color scheme for new graphs</span>
            <select value={prefs.scheme}
              onChange={(e) => set("scheme", e.target.value as SchemeId)}>
              {SCHEME_LIST.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
          </label>
          <label className="field">
            <span>Theme</span>
            <select value={prefs.theme}
              onChange={(e) => set("theme", e.target.value as Prefs["theme"])}>
              <option value="auto">Match system</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          </label>
          <label className="field">
            <span>Significant digits in results</span>
            <select value={prefs.digits}
              onChange={(e) => set("digits", Number(e.target.value))}>
              {[3, 4, 5, 6, 7, 8, 9, 10].map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </label>
          <label className="field field-check">
            <input type="checkbox" checked={!!prefs.colorByName}
              onChange={(e) => set("colorByName", e.target.checked || undefined)} />
            <span>Same colour for a group on every graph, by its name (a colour set on a
              graph still wins)</span>
          </label>
          <GroupColorPins />
          <h3 className="prefs-subtitle">Reporting</h3>
          <label className="field">
            <span>P-value style (tables, sentences, legends)</span>
            <select value={report.pStyle}
              onChange={(e) => setReport({ pStyle: e.target.value as PStyle })}>
              {(Object.keys(P_STYLE_LABELS) as PStyle[]).map((k) => (
                <option key={k} value={k}>{P_STYLE_LABELS[k]}</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Smallest P written exactly{report.pStyle !== "graphpad"
              ? " (Standard style only; APA and NEJM keep their own floor)" : ""}</span>
            <select value={report.pFloor} disabled={report.pStyle !== "graphpad"}
              onChange={(e) => setReport({ pFloor: e.target.value as PFloor })}>
              {(Object.keys(P_FLOOR_LABELS) as PFloor[]).map((k) => (
                <option key={k} value={k}>{P_FLOOR_LABELS[k]}</option>
              ))}
            </select>
          </label>
          <fieldset className="field-radios">
            <legend>Decimal mark (results, sentences, graphs)</legend>
            {(Object.keys(DECIMAL_LABELS) as ("." | ",")[]).map((k) => (
              <label key={k}>
                <input type="radio" name="prefs-decimal" checked={(report.decimal ?? ".") === k}
                  onChange={() => setNumbers(k, report.thousands ?? "none")} />
                <span>{DECIMAL_LABELS[k]}</span>
              </label>
            ))}
          </fieldset>
          <fieldset className="field-radios">
            <legend>Thousands, for numbers of five or more digits</legend>
            {(Object.entries(thousandsLabels(report.decimal ?? ".")) as [ThousandsStyle, string][])
              .map(([k, label]) => (
                <label key={k}>
                  <input type="radio" name="prefs-thousands" checked={(report.thousands ?? "none") === k}
                    onChange={() => setNumbers(report.decimal ?? ".", k)} />
                  <span>{label}</span>
                </label>
              ))}
          </fieldset>
          <p className="prefs-note">
            Only the separators change: every digit stays. Data tables keep what was typed, and
            the CSV of a data table has its own choice.
          </p>
          <label className="field field-check">
            <input type="checkbox" checked={report.hideNs}
              onChange={(e) => setReport({ hideNs: e.target.checked })} />
            <span>Hide “ns” for non-significant results</span>
          </label>
          <label className="field">
            <span>Standardized mean difference shown first</span>
            <select value={report.smd}
              onChange={(e) => setReport({ smd: e.target.value as SmdPref })}>
              {(Object.keys(SMD_LABELS) as SmdPref[]).map((k) => (
                <option key={k} value={k}>{SMD_LABELS[k]}</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Variance explained shown first</span>
            <select value={report.variance}
              onChange={(e) => setReport({ variance: e.target.value as VariancePref })}>
              {(Object.keys(VARIANCE_LABELS) as VariancePref[]).map((k) => (
                <option key={k} value={k}>{VARIANCE_LABELS[k]}</option>
              ))}
            </select>
          </label>
          <h3 className="prefs-subtitle">Lab kit</h3>
          <p className="prefs-note prefs-kit-note">
            Your templates, import recipes, plate layouts, equations, house figure styles,
            preferences and image export settings in one file, to set up another computer or a
            new lab member.
          </p>
          <div className="prefs-kit-actions">
            <Button size="sm" onClick={() => { void exportKit(); }}>
              <SwapLabel swapped={kitSaved.swapped} done="Downloaded">Export lab kit</SwapLabel>
            </Button>
            <FileButton size="sm" accept=".json,application/json" inputLabel="Import a lab kit file"
              onFile={(f) => { onOpenChange(false); openLabKitImport(f); }}>
              Import lab kit…
            </FileButton>
          </div>
          <FigureStylesPrefs onImport={() => onOpenChange(false)} />
          <h3 className="prefs-subtitle">Privacy on this computer</h3>
          <label className="field field-check">
            <input type="checkbox" checked={autosaveOn}
              onChange={(e) => {
                const on = e.target.checked;
                setAutosaveOn(on);
                void setAutosaveEnabled(on);
              }} />
            <span>Autosave my work in this browser</span>
          </label>
          <p className="prefs-note">
            {autosaveOn
              ? "Your work is kept in this browser, so a closed tab loses nothing; the next person at this computer could reopen it."
              : "Nothing is kept: save the project as a file before you close the tab. Saved sessions were deleted."}
          </p>
          <StorageNote autosaveOn={autosaveOn} />
          {forget === "" && (
            <button type="button" className="prefs-forget" onClick={() => setForget("confirm")}>
              Forget this computer&apos;s data…
            </button>
          )}
          {(forget === "confirm" || forget === "busy") && (
            <div className="prefs-confirm" role="group" aria-label="Forget this computer's data">
              <p>
                <strong>Deleted from this browser:</strong> autosaved sessions, saved
                versions, saved templates, import recipes, plate layouts, your equations and all
                settings. The open project closes: save it as a file first if you
                need it. Close other OpenDose tabs too.
              </p>
              <p>
                <strong>Kept:</strong> project files you saved (delete those yourself)
                and the offline copy of the app, which holds no data.
              </p>
              <div className="prefs-confirm-actions">
                <Button onClick={() => setForget("")} disabled={forget === "busy"}>
                  Cancel
                </Button>
                <Button variant="danger" onClick={() => { void forgetNow(); }}
                  busy={forget === "busy"} busyLabel="Forgetting…">
                  Forget and close the project
                </Button>
              </div>
            </div>
          )}
          {forget === "blocked" && (
            <div className="prefs-confirm" role="alert">
              <p>
                Settings and recipes are gone. The saved sessions are deleted as
                soon as every other OpenDose tab is closed: close them, then reload.
              </p>
              <div className="prefs-confirm-actions">
                <Button variant="primary"
                  onClick={() => location.replace(location.pathname)}>Reload</Button>
              </div>
            </div>
          )}
          <details className="advanced shortcuts">
            <summary>Keyboard shortcuts</summary>
            <section>
              {SHORTCUTS.map((g) => (
                <table key={g.area} className="results-table shortcuts-table">
                  <caption>{g.area}</caption>
                  <tbody>
                    {g.keys.map(([k, v]) => (
                      <tr key={k}><th scope="row"><kbd>{k}</kbd></th><td>{v}</td></tr>
                    ))}
                  </tbody>
                </table>
              ))}
            </section>
          </details>
        </Popover.Content>
    </Popover>
  );
}
