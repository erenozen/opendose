// Small labeled form controls shared by the graph-format dialogs. Every
// control is a real <label>ed input, so screen readers announce it and
// clicking the text focuses it. "Automatic" is always an explicit choice
// (an empty number field, an "Auto" colour), never a hidden default.
import {
  useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject,
} from "react";
import { Button } from "../components/ui";
import { contrastWarning } from "./color";
import { shownSize, storedSize, type SizeUnit } from "./sizeUnit";
import MarksToolbar from "./MarksToolbar";

export function NumField({ label, value, onChange, placeholder = "Auto", note, width }: {
  label: string;
  value: number | null | undefined;
  onChange: (v: number | undefined) => void;
  placeholder?: string;
  note?: string;
  width?: number;
}) {
  // Keep the typed text (e.g. "1." or "-") while it is not yet a number.
  const [text, setText] = useState(value == null ? "" : String(value));
  const last = useRef(value);
  const id = useId();
  useEffect(() => {
    if (value !== last.current) {
      last.current = value;
      setText(value == null ? "" : String(value));
    }
  }, [value]);
  return (
    <div className="field field-num fmt-num">
      <label htmlFor={id}>{label}</label>
      <input id={id} inputMode="decimal" value={text} placeholder={placeholder}
        style={width ? { width } : undefined}
        onChange={(e) => {
          const t = e.target.value;
          setText(t);
          const n = Number(t.trim().replace(",", "."));
          const next = t.trim() === "" ? undefined : Number.isFinite(n) ? n : null;
          if (next === null) return;
          last.current = next;
          onChange(next);
        }} />
      {note && <span className="field-note">{note}</span>}
    </div>
  );
}

export function TextField({ label, value, onChange, placeholder, multiline, marks, inputRef }: {
  label: string;
  value: string | undefined;
  onChange: (v: string | undefined) => void;
  placeholder?: string;
  multiline?: boolean;
  /** A label drawn on the graph: offer the marks toolbar (P-107). */
  marks?: boolean;
  /** The text box, for a dialog to focus on open (Modal initialFocus). */
  inputRef?: RefObject<HTMLElement | null>;
}) {
  const id = useId();
  const own = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const ref = (el: (HTMLInputElement & HTMLTextAreaElement) | null) => {
    own.current = el;
    if (inputRef) inputRef.current = el;
  };
  const set = (v: string) => onChange(v === "" ? undefined : v);
  return (
    <div className="field fmt-text">
      <label htmlFor={id}>{label}</label>
      {multiline ? (
        <textarea id={id} ref={ref} rows={3} value={value ?? ""} placeholder={placeholder}
          onChange={(e) => set(e.target.value)} />
      ) : (
        <input id={id} ref={ref} value={value ?? ""} placeholder={placeholder}
          onChange={(e) => set(e.target.value)} />
      )}
      {marks && <MarksToolbar target={() => ({ el: own.current, set })} hint={false} />}
    </div>
  );
}

export function SelectField<T extends string>({ label, value, options, onChange, inputRef }: {
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (v: T) => void;
  /** The select, for a dialog to focus on open (Modal initialFocus). */
  inputRef?: RefObject<HTMLSelectElement | null>;
}) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} ref={inputRef} value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </div>
  );
}

export function CheckField({ label, checked, onChange, note }: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  note?: string;
}) {
  return (
    <label className="check-row fmt-check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
      {note && <span className="field-note">{note}</span>}
    </label>
  );
}

/** Colour picker with an explicit "Auto" state and a contrast warning. */
export function ColorField({ label, value, auto, surface, onChange, mark = true }: {
  label: string;
  value: string | undefined;
  /** The colour shown while automatic (scheme or chrome colour). */
  auto: string;
  /** Plot background, for the contrast check. */
  surface: string;
  onChange: (v: string | undefined) => void;
  /** A data mark or text (checked for contrast); false for backgrounds. */
  mark?: boolean;
}) {
  const warn = mark ? contrastWarning(value, surface) : "";
  const id = useId();
  return (
    <div className="field fmt-color">
      <label htmlFor={id}>{label}</label>
      <span className="fmt-color-row">
        <input id={id} type="color" value={value ?? auto}
          onChange={(e) => onChange(e.target.value.toLowerCase())} />
        {value ? (
          <Button size="sm" onClick={() => onChange(undefined)}
            aria-label={`${label}: back to automatic`}>Auto</Button>
        ) : <span className="fmt-auto">Automatic</span>}
      </span>
      <span className="status-slot" role="status">{warn && <span className="fmt-warn">{warn}</span>}</span>
    </div>
  );
}

/** A text or line size, stored in px and shown in the dialogs' unit
 *  (sizeUnit.ts); the label names the unit: "Line width (pt)". */
export function SizeField({ label, unit, value, onChange, note }: {
  label: string;
  unit: SizeUnit;
  value: number | null | undefined;
  onChange: (px: number | undefined) => void;
  note?: string;
}) {
  return (
    <NumField label={`${label} (${unit})`} value={shownSize(value, unit)} note={note}
      onChange={(v) => onChange(storedSize(v, unit))} />
  );
}

/** "Sizes in: px / pt" for a format dialog (state: useSizeUnit.ts). */
export function SizeUnitChoice({ unit, onChange }: { unit: SizeUnit; onChange: (u: SizeUnit) => void }) {
  const name = useId();
  return (
    <fieldset className="field-radios fmt-units">
      <legend>Sizes in</legend>
      <label><input type="radio" name={name} checked={unit === "px"}
        onChange={() => onChange("px")} /> Pixels (px, as laid out on screen)</label>
      <label><input type="radio" name={name} checked={unit === "pt"}
        onChange={() => onChange("pt")} /> Points (pt, 1/72 inch at the exported size)</label>
    </fieldset>
  );
}

/** Section with a sentence-case label above a rule. */
export function Section({ title, children, wide }: {
  title: string; children: ReactNode; wide?: boolean;
}) {
  return (
    <fieldset className={`fmt-section${wide ? " wide" : ""}`}>
      <legend>{title}</legend>
      <div className="fmt-grid">{children}</div>
    </fieldset>
  );
}

/** Accessible tabs (arrow keys move between tabs). */
export function Tabs<T extends string>({ tabs, value, onChange, label }: {
  tabs: readonly (readonly [T, string])[];
  value: T;
  onChange: (v: T) => void;
  label: string;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKey = (e: KeyboardEvent, i: number) => {
    const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const j = (i + d + tabs.length) % tabs.length;
    onChange(tabs[j][0]);
    refs.current[j]?.focus();
  };
  return (
    // A segmented control: no press scale (data-still), and the selected
    // tab keeps its weight so the row does not reflow.
    <div className="fmt-tabs" role="tablist" aria-label={label} data-still>
      {tabs.map(([v, l], i) => (
        <button key={v} type="button" role="tab" ref={(b) => { refs.current[i] = b; }}
          aria-selected={v === value} tabIndex={v === value ? 0 : -1}
          className={v === value ? "active" : ""}
          onKeyDown={(e) => onKey(e, i)} onClick={() => onChange(v)}>{l}</button>
      ))}
    </div>
  );
}

/** Cancel / Apply / Apply and close row for the format dialogs. */
export function DialogActions({ onCancel, onApply, dirty }: {
  onCancel: () => void; onApply: () => void; dirty: boolean;
}) {
  return (
    <>
      <Button onClick={onCancel}>Cancel</Button>
      <Button onClick={onApply} disabled={!dirty}>Apply</Button>
      <Button type="submit" variant="primary">Apply and close</Button>
    </>
  );
}
