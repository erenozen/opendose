// Getting a plate layout in and out without drawing it (P-115): paste a
// grid of labels or a well list, open a layout file (OpenDose's own CSV, a
// well list or a Tecan D300e report), or export the map as that CSV.
// Reading is layoutText.ts; this is the row of controls under the
// template picker.
import { useEffect, useRef, useState } from "react";
import { Button, Field, FileButton, notify, SwapLabel, Textarea, useLabelSwap } from "../../../components/ui";
import { textOf } from "../../../lib/fileText";
import { layoutCsv, layoutSummary, readLayout, type LayoutRead } from "./layoutText";
import type { PlateFormat, PlateMap } from "./model";

export default function LayoutFiles({ format, wells, unit, onChange }: {
  format: PlateFormat;
  wells: PlateMap;
  unit: string;
  onChange: (wells: PlateMap) => void;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [note, setNote] = useState("");
  const area = useRef<HTMLTextAreaElement>(null);
  const exported = useLabelSwap();
  // the user asked to paste: the field takes focus
  useEffect(() => { if (open) area.current?.focus(); }, [open]);

  const take = (source: string, what: string) => {
    let got: LayoutRead;
    try {
      got = readLayout(source);
    } catch (e) {
      setNote(`Could not read ${what}: ${(e instanceof Error ? e.message : String(e)).replace(/\.$/, "")}.`);
      return;
    }
    if (got.format === 384 && format === 96) {
      setNote(`Could not read ${what}: it names wells beyond H12 (a 384-well plate) and this plate has 96 wells. `
        + "Choose the 384-well format first.");
      return;
    }
    const before = wells;
    onChange(got.wells);
    const unitNote = got.unit && got.unit !== unit
      ? ` The layout gives concentrations in ${got.unit}; this plate map's unit is ${unit}: set the unit to match.` : "";
    setNote(`Read ${what} as a ${got.kind === "grid" ? "grid of labels" : "well list"}: ${layoutSummary(got)}.`
      + `${got.warnings.length ? ` ${got.warnings.join(" ")}` : ""}${unitNote}`);
    if (Object.keys(before).length) {
      notify("Replaced the plate map.", { tone: "success", action: { label: "Undo", onAction: () => onChange(before) } });
    }
  };

  const exportLayout = () => {
    const blob = new Blob([layoutCsv(wells, format, unit)], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `plate-layout-${format}-wells.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    exported.flash("Layout downloaded");
  };

  return (
    <div className="plate-layout-files">
      <div className="wizard-row">
        <Button size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>Paste a layout…</Button>
        <FileButton size="sm" accept=".csv,.tsv,.txt,text/csv,text/plain" inputLabel="Layout file"
          onFile={async (f) => take(textOf(new Uint8Array(await f.arrayBuffer())), `“${f.name}”`)}>
          Open a layout file…
        </FileButton>
        <Button size="sm" disabled={!Object.keys(wells).length} onClick={exportLayout}>
          <SwapLabel swapped={exported.swapped} done="Downloaded">Export layout</SwapLabel>
        </Button>
      </div>
      {open && (
        <div className="plate-layout-paste">
          <Field label="Layout to paste"
            description="A grid of labels (8 × 12 or 16 × 24; Blank, Vehicle, Positive, or a compound and its concentration such as “Drug A 10”), or a list with a Well column (Well, Role, Compound, Concentration).">
            <Textarea ref={area} rows={5} value={text} spellCheck={false} autoComplete="off"
              onChange={(e) => setText(e.target.value)} />
          </Field>
          <Button size="sm" disabled={!text.trim()} onClick={() => take(text, "the pasted layout")}>
            Read the layout
          </Button>
        </div>
      )}
      <p className="field-note" role="status">{note}</p>
    </div>
  );
}
