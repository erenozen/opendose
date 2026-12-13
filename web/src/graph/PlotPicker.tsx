// Click a graph element to format it, double-click a title to edit it in
// place (P-106). Wraps a graph card's plot panel, whatever draws it: a
// click is placed on the drawn graph (pick.ts hitTest) and opens that
// element's section of Format graph or Format axes; Plotly reports the data
// set of a clicked mark and of a legend entry. A double click on the graph
// title, an axis title or a legend entry puts a text box over it; Enter or
// leaving the box saves the text where the dialogs keep it, Escape drops
// it. The Settings panel's buttons stay the route on touch and from the
// keyboard: nothing here needs a hover.
import {
  useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode,
} from "react";
import {
  editableInPlace, hitTest, samePick, type Box, type PickTarget, type PlotGeometry,
} from "./pick";

type Trace = { meta?: { odTag?: { ds?: unknown; role?: unknown } } };
type PlotDiv = HTMLDivElement & {
  _fullLayout?: {
    _size?: { l: number; t: number; w: number; h: number };
    xaxis?: { visible?: boolean }; yaxis?: { visible?: boolean }; yaxis2?: { visible?: boolean };
  };
  _context?: { doubleClickDelay?: number };
  _ev?: unknown;
  __odPick?: unknown;
  data?: Trace[];
  on?: (ev: string, fn: (e: { points?: { curveNumber?: number }[] }) => unknown) => void;
};

/** A legend entry's data set: Plotly binds each entry to its trace. */
function legendDs(gd: PlotDiv, item: Element): number | null {
  const bound = (item as Element & { __data__?: { trace?: { index?: number } }[] }).__data__;
  const index = bound?.[0]?.trace?.index;
  const ds = typeof index === "number" ? gd.data?.[index]?.meta?.odTag?.ds : undefined;
  return typeof ds === "number" && ds >= 0 ? ds : null;
}

function rel(el: Element | null, origin: DOMRect): Box | null {
  if (!el || !el.textContent?.trim()) return null;
  const r = el.getBoundingClientRect();
  if (!r.width && !r.height) return null;
  return { left: r.left - origin.left, top: r.top - origin.top,
    right: r.right - origin.left, bottom: r.bottom - origin.top };
}

function geometry(gd: PlotDiv): PlotGeometry | null {
  const fl = gd._fullLayout;
  const s = fl?._size;
  if (!fl || !s) return null;
  const at = gd.getBoundingClientRect();
  const q = (sel: string) => rel(gd.querySelector(sel), at);
  const legend = gd.querySelector(".legend");
  return {
    plot: { left: s.l, top: s.t, right: s.l + s.w, bottom: s.t + s.h },
    title: q(".g-gtitle text"),
    axisTitles: { x: q(".g-xtitle text"), y: q(".g-ytitle text"), y2: q(".g-y2title text") },
    legend: legend ? rel(legend, at) ?? null : null,
    axes: {
      x: !!fl.xaxis && fl.xaxis.visible !== false,
      y: !!fl.yaxis && fl.yaxis.visible !== false,
      y2: !!fl.yaxis2 && fl.yaxis2.visible !== false,
    },
  };
}

/** The drawn element of a target, to place the text box over it. */
function targetBox(gd: PlotDiv, t: PickTarget, ds: number | null): DOMRect | null {
  const sel = t.kind === "title" ? ".g-gtitle text"
    : t.kind === "axisTitle" ? `.g-${t.axis}title text` : null;
  if (sel) return gd.querySelector(sel)?.getBoundingClientRect() ?? null;
  if (t.kind !== "legend" || ds === null) return null;
  for (const item of gd.querySelectorAll(".legend .traces")) {
    if (legendDs(gd, item) === ds) return (item.querySelector(".legendtext") ?? item).getBoundingClientRect();
  }
  return null;
}

export interface PlotPickerProps {
  children: ReactNode;
  /** Off for frozen and shared graphs: they are not formatted here. */
  enabled: boolean;
  /** Open the element's format section. */
  onOpen: (t: PickTarget) => void;
  /** The text of a title or legend entry as stored (markup, P-107); null
   *  when it cannot be edited in place. */
  textOf: (t: PickTarget) => string | null;
  /** The text box's accessible name ("Graph title"). */
  labelOf: (t: PickTarget) => string;
  onCommit: (t: PickTarget, text: string) => void;
  /** A click on a data point is the plot's own (leaving a value out of a
   *  curve fit, P-68): the data set opens from its curve or legend entry. */
  pointsPicked?: boolean;
}

/** The open text box: `id` changes per double click, not per keystroke. */
interface Editing { id: number; t: PickTarget; value: string; x: number; y: number; w: number }

export default function PlotPicker({
  children, enabled, onOpen, textOf, labelOf, onCommit, pointsPicked = false,
}: PlotPickerProps) {
  const wrap = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLInputElement>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const pending = useRef<{ t: PickTarget; timer: ReturnType<typeof setTimeout> } | null>(null);
  const props = useRef({ enabled, onOpen, textOf, onCommit, pointsPicked });
  useLayoutEffect(() => { props.current = { enabled, onOpen, textOf, onCommit, pointsPicked }; });

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const plotOf = () => el.querySelector<PlotDiv>(".js-plotly-plot");
    const startEdit = (gd: PlotDiv, t: PickTarget) => {
      const text = props.current.textOf(t);
      const card = el.parentElement;
      const r = targetBox(gd, t, t.kind === "legend" ? t.ds : null);
      if (text === null || !card || !r) return;
      const c = card.getBoundingClientRect();
      setEditing((cur) => ({ id: (cur?.id ?? 0) + 1, t, value: text, x: r.left + r.width / 2 - c.left, y: r.top + r.height / 2 - c.top,
        w: Math.max(r.width, r.height) }));
    };
    // Plotly's own handlers: a mark's data set; legend entries open their
    // format section instead of hiding the data set.
    const attach = () => {
      const gd = plotOf();
      if (!gd || typeof gd.on !== "function" || gd.__odPick === gd._ev) return;
      gd.__odPick = gd._ev;
      gd.on("plotly_legendclick", () => !props.current.enabled);
      gd.on("plotly_legenddoubleclick", () => !props.current.enabled);
      gd.on("plotly_click", (e) => {
        const p = props.current;
        if (!p.enabled) return;
        const n = e.points?.[0]?.curveNumber;
        const tag = typeof n === "number" ? gd.data?.[n]?.meta?.odTag : undefined;
        if (!tag || typeof tag.ds !== "number" || tag.ds < 0) return;
        if (p.pointsPicked && (tag.role === "points" || tag.role === "outliers")) return;
        p.onOpen({ kind: "dataset", ds: tag.ds });
      });
    };
    const click = (e: MouseEvent) => {
      const p = props.current;
      const gd = plotOf();
      const target = e.target as Element | null;
      if (!p.enabled || !gd || !target || !gd.contains(target)) return;
      if (target.closest(".modebar, .annotation, .shapelayer")) return;
      const at = gd.getBoundingClientRect();
      const item = target.closest(".legend .traces");
      let t: PickTarget | null = item ? { kind: "legend", ds: legendDs(gd, item) } : null;
      if (!t) {
        const g = geometry(gd);
        t = g ? hitTest(g, e.clientX - at.left, e.clientY - at.top) : null;
      }
      if (!t) return;
      const delay = gd._context?.doubleClickDelay;
      if (!editableInPlace(t) || p.textOf(t) === null || !delay) {
        p.onOpen(t);
        return;
      }
      // A second click on the same title edits it; one click opens its
      // section once the double-click time has passed.
      const prev = pending.current;
      if (prev) clearTimeout(prev.timer);
      pending.current = null;
      if (prev && samePick(prev.t, t)) { startEdit(gd, t); return; }
      const picked = t;
      pending.current = { t: picked, timer: setTimeout(() => {
        pending.current = null;
        props.current.onOpen(picked);
      }, delay) };
    };
    // A pointer over a title says it can be clicked (axes and legend
    // entries already show Plotly's own cursors). Once per frame.
    let raf = 0;
    const hover = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const gd = plotOf();
        const g = gd && props.current.enabled ? geometry(gd) : null;
        if (!gd) return;
        const at = gd.getBoundingClientRect();
        const t = g ? hitTest(g, e.clientX - at.left, e.clientY - at.top) : null;
        gd.toggleAttribute("data-pick-title", t?.kind === "title" || t?.kind === "axisTitle");
      });
    };
    el.addEventListener("pointerdown", attach, true);
    el.addEventListener("click", click);
    el.addEventListener("pointermove", hover);
    return () => {
      el.removeEventListener("pointerdown", attach, true);
      el.removeEventListener("click", click);
      el.removeEventListener("pointermove", hover);
      cancelAnimationFrame(raf);
      if (pending.current) clearTimeout(pending.current.timer);
    };
  }, []);

  // Keep the box inside the card, and focus it: the double click asked to type.
  useLayoutEffect(() => {
    const input = box.current;
    const card = wrap.current?.parentElement;
    if (!editing || !input || !card) return;
    const w = input.offsetWidth;
    // clear of the card's edge by the plot's own inset, so the focus ring shows
    const pad = Number.parseFloat(getComputedStyle(card).getPropertyValue("--space-8")) || 0;
    const left = Math.min(Math.max(editing.x - w / 2, pad), Math.max(card.clientWidth - w - pad, pad));
    input.style.left = `${left}px`;
    input.focus();
    input.select();
  }, [editing?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const done = useRef(false);
  useEffect(() => { done.current = false; }, [editing?.id]);
  const finish = (save: boolean) => {
    if (!editing || done.current) return;
    done.current = true;
    if (save && editing.value !== props.current.textOf(editing.t)) onCommit(editing.t, editing.value);
    setEditing(null);
  };

  return (
    <div className="plot-pick" ref={wrap}>
      {children}
      {editing && (
        <form className="plot-title-form" onSubmit={(e) => { e.preventDefault(); finish(true); }}>
          <input ref={box} className="plot-title-edit" aria-label={labelOf(editing.t)}
            value={editing.value} spellCheck={false} autoComplete="off"
            style={{ top: editing.y, "--title-w": `${editing.w}px` } as CSSProperties}
            onChange={(e) => setEditing({ ...editing, value: e.target.value })}
            onBlur={() => finish(true)}
            onKeyDown={(e) => {
              if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); finish(false); }
            }} />
        </form>
      )}
    </div>
  );
}

