// Rich text in graph labels (P-107): a small markup for italics, super-
// and subscripts and Greek letters, typed in axis titles, the graph title,
// legend text and text annotations.
//
//   *Gapdh*        italic          ^-6^   superscript   ~2~   subscript
//   \alpha \Delta  Greek letters by name ("\muM" is μM)  \*    a literal *
//
// The markup compiles to the tag subset Plotly draws (<i>, <sup>, <sub>),
// which Plotly writes as SVG tspans (font-style italic; a 70 % size and a
// dy shift for sup and sub). PNG, TIFF and PDF exports start from that
// SVG, so a label looks the same in every format (PDF embeds italic faces,
// export/pdfFonts.ts).
//
// Old labels keep their meaning: text without * ^ ~ or a backslash comes
// back unchanged (the same string), and everything that is not markup,
// "<" and Plotly's own tags included, passes through as it always has.
// Like Pandoc's, the markers only pair up tightly: ^ and ~ spans hold no
// spaces, an italic span neither starts nor ends with a space, and an
// unpaired marker stays a literal character ("P < 0.05 *", "~5 µM").
// Pure: no DOM, no Plotly.

/** Greek letters by name; a capitalised name gives the capital letter. */
export const GREEK: Readonly<Record<string, string>> = {
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", zeta: "ζ", eta: "η",
  theta: "θ", iota: "ι", kappa: "κ", lambda: "λ", mu: "μ", nu: "ν", xi: "ξ",
  omicron: "ο", pi: "π", rho: "ρ", sigma: "σ", tau: "τ", upsilon: "υ", phi: "φ",
  chi: "χ", psi: "ψ", omega: "ω",
  Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Xi: "Ξ", Pi: "Π", Sigma: "Σ",
  Upsilon: "Υ", Phi: "Φ", Psi: "Ψ", Omega: "Ω",
};

const TAG = { "*": "i", "^": "sup", "~": "sub" } as const;
type Marker = keyof typeof TAG;
const ESCAPABLE = "*^~\\";

/** Whether a label may hold markup (a fast test; false means unchanged). */
export function mayHaveMarkup(s: string): boolean {
  return /[*^~\\]/.test(s);
}

/** Where the span opened at `i` by `m` closes, or -1 when it does not. */
function closing(s: string, i: number, m: Marker): number {
  const first = s[i + 1];
  if (first === undefined || first === m || /\s/.test(first)) return -1;
  for (let j = i + 1; j < s.length; j++) {
    const c = s[j];
    if (c === "\\" && j + 1 < s.length && ESCAPABLE.includes(s[j + 1])) { j++; continue; }
    if (c === "\n") return -1;
    if (m !== "*" && /\s/.test(c)) return -1;
    if (c === m) return /\s/.test(s[j - 1]) ? -1 : j;
  }
  return -1;
}

const NAMES = Object.keys(GREEK).sort((a, b) => b.length - a.length);

/** The longest Greek name starting at `i` ("\muM" is μM, "\beta2" β2). */
function greekAt(s: string, i: number): string | undefined {
  return NAMES.find((n) => s.startsWith(n, i));
}

/** The label in Plotly's tag subset. */
export function markupToPlotly(s: string): string {
  if (!mayHaveMarkup(s)) return s;
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "\\") {
      const next = s[i + 1];
      if (next !== undefined && ESCAPABLE.includes(next)) { out += next; i++; continue; }
      const name = greekAt(s, i + 1);
      if (name) { out += GREEK[name]; i += name.length; continue; }
      out += c;
      continue;
    }
    if (c === "*" || c === "^" || c === "~") {
      const j = closing(s, i, c);
      if (j > 0) {
        const tag = TAG[c];
        out += `<${tag}>${markupToPlotly(s.slice(i + 1, j))}</${tag}>`;
        i = j;
        continue;
      }
    }
    out += c;
  }
  return out;
}

/** The label as plain text (for screen readers, file names and search):
 *  markers dropped, Greek names spelled as letters. */
export function markupToPlain(s: string): string {
  return markupToPlotly(s).replace(/<\/?(i|sup|sub)>/g, "");
}

// ----------------------------------------------------------- the figure

/* eslint-disable @typescript-eslint/no-explicit-any */
type Trace = Record<string, any>;
type Layout = Record<string, any>;

const conv = (v: unknown) => (typeof v === "string" ? markupToPlotly(v) : v);

/** A title (string or { text }) with its markup compiled; the same value
 *  when nothing changes. */
function title(t: unknown): unknown {
  if (typeof t === "string") return conv(t);
  if (t && typeof t === "object" && typeof (t as Layout).text === "string") {
    const text = markupToPlotly((t as Layout).text);
    return text === (t as Layout).text ? t : { ...(t as Layout), text };
  }
  return t;
}

/** Annotations that hold labels the user typed: text annotations
 *  ("user:<id>") and the one title of a discontinuous Y axis. Generated
 *  labels (stars, P values, letters, captions) are never read as markup. */
const userText = (a: Layout) => typeof a?.name === "string"
  && (a.name.startsWith("user:") || a.name === "gap-title");

/**
 * Compile the markup in every label of a figure: axis and graph titles,
 * category tick labels, legend entries (trace names) and text annotations.
 * Returns the very same objects when no label changes, so an unmarked
 * graph renders exactly as before.
 */
export function richLabels(traces: Trace[], layout: Layout): { traces: Trace[]; layout: Layout } {
  let lay: Layout | null = null;
  const edit = () => (lay ??= { ...layout });
  const t0 = title(layout.title);
  if (t0 !== layout.title) edit().title = t0;
  for (const k of Object.keys(layout)) {
    if (!/^[xy]axis\d*$/.test(k)) continue;
    const ax = layout[k];
    if (!ax || typeof ax !== "object") continue;
    const t = title(ax.title);
    const ticks = Array.isArray(ax.ticktext) ? ax.ticktext.map(conv) : null;
    const ticksChanged = !!ticks && ticks.some((v: unknown, i: number) => v !== ax.ticktext[i]);
    if (t !== ax.title || ticksChanged) {
      edit()[k] = { ...ax, ...(t !== ax.title ? { title: t } : {}),
        ...(ticksChanged ? { ticktext: ticks } : {}) };
    }
  }
  if (Array.isArray(layout.annotations)) {
    let changed = false;
    const anns = layout.annotations.map((a: Layout) => {
      if (!userText(a) || typeof a.text !== "string") return a;
      const text = markupToPlotly(a.text);
      if (text === a.text) return a;
      changed = true;
      return { ...a, text };
    });
    if (changed) edit().annotations = anns;
  }
  let outTraces: Trace[] | null = null;
  traces.forEach((t, i) => {
    if (typeof t?.name !== "string" || !mayHaveMarkup(t.name)) return;
    const name = markupToPlotly(t.name);
    if (name === t.name) return;
    outTraces ??= traces.slice();
    outTraces[i] = { ...t, name };
  });
  return { traces: outTraces ?? traces, layout: lay ?? layout };
}

// ---------------------------------------------------------- the editor

export type Mark = "italic" | "sup" | "sub";
const MARKER: Record<Mark, string> = { italic: "*", sup: "^", sub: "~" };

/**
 * Wrap the selection [start, end) of a field's text in a mark, or put an
 * empty pair at the caret. Returns the new text and the selection to set
 * (the wrapped text, or the caret between the markers). Spaces at the
 * edges of the selection stay outside the markers, since a span may not
 * start or end with one.
 */
export function wrapSelection(value: string, start: number, end: number, mark: Mark):
  { value: string; start: number; end: number } {
  const m = MARKER[mark];
  let a = Math.max(0, Math.min(start, end, value.length));
  let b = Math.max(a, Math.min(Math.max(start, end), value.length));
  while (a < b && /\s/.test(value[a])) a++;
  while (b > a && /\s/.test(value[b - 1])) b--;
  const inner = value.slice(a, b);
  const next = value.slice(0, a) + m + inner + m + value.slice(b);
  return { value: next, start: a + 1, end: a + 1 + inner.length };
}

/** Put text (a Greek letter) in place of the selection; the caret after it. */
export function insertText(value: string, start: number, end: number, text: string):
  { value: string; start: number; end: number } {
  const a = Math.max(0, Math.min(start, end, value.length));
  const b = Math.max(a, Math.min(Math.max(start, end), value.length));
  const next = value.slice(0, a) + text + value.slice(b);
  return { value: next, start: a + text.length, end: a + text.length };
}
