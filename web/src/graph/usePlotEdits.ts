// React glue for dragging annotations on a Plotly graph. Call `attach(div)`
// after every Plotly.react; pass `rev` into FormatContext.editRevision.
import { useCallback, useEffect, useRef, useState } from "react";
import { relayoutToFormat } from "./edits";
import type { GraphFormat, LegendPosition } from "./format";
import { snapLegend } from "./pick";
import { pStyleKey } from "./significance";

type PlotDiv = HTMLElement & {
  on?: (ev: string, fn: (e: Record<string, unknown>) => void) => void;
  layout?: { annotations?: Record<string, unknown>[]; shapes?: Record<string, unknown>[] };
  _fullLayout?: { _size?: { l: number; t: number; w: number; h: number } };
  __odEdits?: boolean;
};

/** Where the legend was dropped: the Legend position nearest its centre. */
function droppedLegend(div: PlotDiv): Exclude<LegendPosition, "auto"> | null {
  const s = div._fullLayout?._size;
  const box = div.querySelector(".legend")?.getBoundingClientRect();
  if (!s || !box || !s.w || !s.h) return null;
  const at = div.getBoundingClientRect();
  const cx = (box.left + box.width / 2 - at.left - s.l) / s.w;
  const cy = 1 - (box.top + box.height / 2 - at.top - s.t) / s.h;
  return snapLegend(cx, cy);
}

export function usePlotEdits(format: GraphFormat,
  onChange: ((f: GraphFormat) => void) | undefined) {
  const [rev, setRev] = useState(0);
  const fmt = useRef(format);
  const cb = useRef(onChange);
  useEffect(() => { fmt.current = format; cb.current = onChange; }, [format, onChange]);
  // The project's P style and "hide ns" (Preferences → Reporting) are read
  // while the graph is drawn: a change redraws through a new revision.
  const pKey = pStyleKey();
  const lastKey = useRef(pKey);
  useEffect(() => {
    if (lastKey.current === pKey) return;
    lastKey.current = pKey;
    setRev((r) => r + 1);
  }, [pKey]);

  const attach = useCallback((el: HTMLElement | null) => {
    const div = el as PlotDiv | null;
    if (!div || div.__odEdits || typeof div.on !== "function") return;
    div.__odEdits = true;
    div.on("plotly_relayout", (ev) => {
      if (!cb.current) return;
      // A dragged legend (P-106) settles at the nearest Legend position.
      if ("legend.x" in ev || "legend.y" in ev) {
        const pos = droppedLegend(div);
        const f = fmt.current;
        if (pos && pos !== f.legend?.position) cb.current({ ...f, legend: { ...f.legend, position: pos } });
        else setRev((r) => r + 1);
        return;
      }
      const { format: next, foreign } = relayoutToFormat(fmt.current, ev,
        div.layout?.annotations, div.layout?.shapes);
      if (next) cb.current(next);
      // A generated label (bracket, letter, at-risk count) was dragged:
      // redraw with a new edit revision so it returns to its place.
      if (foreign) setRev((r) => r + 1);
    });
  }, []);

  return { rev, attach };
}
