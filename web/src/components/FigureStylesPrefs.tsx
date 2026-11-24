// Preferences › House figure styles (P-109): the styles saved in this
// browser, each with what it sets and a Delete (with Undo), and the file
// to take them to another computer (a lab kit holding only the styles).
// They are applied from a graph's Settings › Figure style.
import { useEffect, useState } from "react";
import { downloadStyles, openLabKitImport } from "../app/labKit";
import { describeStyle, loadStyles, onStylesChange, storeStyles, type FigureStyle } from "../graph/figureStyle";
import { Button, FileButton, SwapLabel, notify, useLabelSwap } from "./ui";

export default function FigureStylesPrefs({ onImport }: { onImport: () => void }) {
  const [styles, setStyles] = useState(loadStyles);
  useEffect(() => onStylesChange(() => setStyles(loadStyles())), []);
  const saved = useLabelSwap();
  const remove = (s: FigureStyle) => {
    const before = loadStyles();
    if (!storeStyles(before.filter((x) => x.id !== s.id))) {
      notify(`Could not delete the house style “${s.name}”: this browser refused the change.`, { tone: "error" });
      return;
    }
    notify(`Deleted the house style “${s.name}”.`, { tone: "success",
      action: { label: "Undo", onAction: () => { storeStyles(before); } } });
  };
  return (
    <>
      <h3 className="prefs-subtitle">House figure styles</h3>
      <p className="prefs-note">
        Fonts, sizes, line widths, axis frame and palette saved from a graph (Settings › Figure
        style), to apply to any graph in this project or the next. The lab kit carries them too.
      </p>
      {styles.length ? (
        <ul className="prefs-styles">
          {styles.map((s) => (
            <li key={s.id}>
              <span className="prefs-style-name">{s.name}</span>
              <span className="prefs-note">{describeStyle(s)}</span>
              <Button size="sm" variant="ghost" aria-label={`Delete the house style “${s.name}”`}
                onClick={() => remove(s)}>Delete</Button>
            </li>
          ))}
        </ul>
      ) : <p className="prefs-note">None saved yet.</p>}
      <div className="prefs-kit-actions">
        <Button size="sm" disabled={!styles.length}
          onClick={() => { downloadStyles(); saved.flash("Figure styles downloaded"); }}>
          <SwapLabel swapped={saved.swapped} done="Downloaded">Export figure styles</SwapLabel>
        </Button>
        <FileButton size="sm" accept=".json,application/json" inputLabel="Import a figure styles file"
          onFile={(f) => { onImport(); openLabKitImport(f); }}>
          Import figure styles…
        </FileButton>
      </div>
    </>
  );
}
