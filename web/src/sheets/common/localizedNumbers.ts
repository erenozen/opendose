// Decimal comma and thousands on screen (P-80). The ~45 results panels,
// the answer, the sentences and the methods write numbers the one way
// their pinned formatters do; under a non-default style the text nodes
// below a root are rewritten as they arrive (lib/numberStyle.ts changes
// only the separators). React keeps its own copy of each string and
// writes a node only when that string changes, so a rewritten node stays
// rewritten until React replaces it, and the observer then rewrites the
// new text. Copy, Copy for Word and the CSV read the page, so they carry
// the same separators. The default style rewrites nothing.
import { useLayoutEffect, useSyncExternalStore, type RefObject } from "react";
import {
  getNumberStyle, isDefaultStyle, localizeText, subscribeNumberStyle, type NumberStyle,
} from "../../lib/numberStyle";

/** The open project's number style, as React state. */
export function useNumberStyle(): NumberStyle {
  return useSyncExternalStore(subscribeNumberStyle, getNumberStyle, getNumberStyle);
}

// Text that is typed, code, or drawn by Plotly (figures get the style
// through graph/localizeFigure.ts) keeps its characters.
const SKIP = "input, textarea, select, code, pre, kbd, samp, script, style, svg, "
  + "[contenteditable], [data-no-locale], .js-plotly-plot";

/** Rewrites the numbers in the text under `ref` in the project's style
 *  while it is mounted; restores the text when the style goes back. */
export function useLocalizedNumbers(ref: RefObject<HTMLElement | null>) {
  const style = useNumberStyle();
  // a layout effect: the first rewrite lands before the first paint
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root || isDefaultStyle(style)) return;
    // node -> [the text React wrote, the text shown]
    const seen = new WeakMap<Text, [string, string]>();
    const visit = (n: Text) => {
      const now = n.nodeValue ?? "";
      const had = seen.get(n);
      if (had && had[1] === now) return; // our own write
      const parent = n.parentElement;
      if (!parent || parent.closest(SKIP)) return;
      const out = localizeText(now, style);
      seen.set(n, [now, out]);
      if (out !== now) n.nodeValue = out;
    };
    const walk = (from: Node) => {
      if (from.nodeType === Node.TEXT_NODE) { visit(from as Text); return; }
      if (from.nodeType !== Node.ELEMENT_NODE && from.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) return;
      const it = document.createTreeWalker(from, NodeFilter.SHOW_TEXT);
      for (let n = it.nextNode(); n; n = it.nextNode()) visit(n as Text);
    };
    walk(root);
    // Observer callbacks run before the next paint: no frame shows the
    // unconverted text.
    const mo = new MutationObserver((records) => {
      for (const r of records) {
        if (r.type === "characterData") walk(r.target);
        else r.addedNodes.forEach(walk);
      }
    });
    mo.observe(root, { childList: true, subtree: true, characterData: true });
    return () => {
      mo.disconnect();
      const it = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n = it.nextNode() as Text | null; n; n = it.nextNode() as Text | null) {
        const had = seen.get(n);
        if (had && had[1] === n.nodeValue && had[0] !== had[1]) n.nodeValue = had[0];
      }
    };
  }, [ref, style]);
}
