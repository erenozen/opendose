// The marks toolbar of label fields (P-107): italic, superscript,
// subscript and a Greek letter for the selected text of a title, legend
// or annotation field. It only types the markup of graph/richText.ts into
// the field, so what the buttons do can always be typed by hand too.
import type { ReactNode } from "react";
import { IconButton, Menu, Tooltip } from "../components/ui";
import { GREEK, insertText, wrapSelection, type Mark } from "./richText";
import "./graph.css";

/** The field the toolbar acts on and how to set its text. */
export interface MarkTarget {
  el: HTMLInputElement | HTMLTextAreaElement | null;
  set: (value: string) => void;
}

const LETTERS = ["α", "β", "γ", "δ", "Δ", "ε", "η", "θ", "κ", "λ", "μ", "ν", "π", "ρ", "σ",
  "Σ", "τ", "φ", "χ", "ψ", "ω", "Ω"];
/** Each letter with the name that types it (\alpha). */
const NAME_OF = new Map(Object.entries(GREEK).map(([name, ch]) => [ch, name]));

const BUTTONS: { mark: Mark; label: string; glyph: ReactNode; hint: string }[] = [
  { mark: "italic", label: "Italic", glyph: <span className="marks-i">I</span>, hint: "*text*" },
  { mark: "sup", label: "Superscript", glyph: <span>x<sup>2</sup></span>, hint: "^text^" },
  { mark: "sub", label: "Subscript", glyph: <span>x<sub>2</sub></span>, hint: "~text~" },
];

export default function MarksToolbar({ target, hint = true }: {
  target: () => MarkTarget | null;
  /** Show the one-line markup summary under the buttons. */
  hint?: boolean;
}) {
  const edit = (fn: (v: string, a: number, b: number) => { value: string; start: number; end: number },
    later = false) => {
    const t = target();
    const el = t?.el;
    if (!t || !el) return;
    const r = fn(el.value, el.selectionStart ?? el.value.length, el.selectionEnd ?? el.value.length);
    t.set(r.value);
    // after React has written the value (and, from the menu, after it has
    // handed focus back to its trigger) the caret goes back into the field
    const restore = () => { el.focus(); el.setSelectionRange(r.start, r.end); };
    if (later) setTimeout(() => requestAnimationFrame(restore), 0);
    else requestAnimationFrame(restore);
  };
  return (
    <div className="marks">
      <div className="marks-bar" role="group" aria-label="Text marks">
        {BUTTONS.map((b) => (
          <Tooltip key={b.mark} content={`${b.label}: ${b.hint}`}>
            <IconButton size="sm" aria-label={b.label}
              onClick={() => edit((v, a, z) => wrapSelection(v, a, z, b.mark))}>
              {b.glyph}
            </IconButton>
          </Tooltip>
        ))}
        <Menu>
          <Tooltip content="Greek letter: \alpha">
            <Menu.Trigger variant="ghost" size="sm" className="btn--icon" aria-label="Greek letter">
              α
            </Menu.Trigger>
          </Tooltip>
          <Menu.Content aria-label="Greek letters">
            {LETTERS.map((g) => (
              <Menu.Item key={g} onSelect={() => edit((v, a, z) => insertText(v, a, z, g), true)}>
                {g} <span className="marks-name">\{NAME_OF.get(g)}</span>
              </Menu.Item>
            ))}
          </Menu.Content>
        </Menu>
      </div>
      {hint && (
        <span className="marks-hint">
          Type *italic*, 10^-6^ for a superscript, IC~50~ for a subscript, \mu for μ.
        </span>
      )}
    </div>
  );
}
