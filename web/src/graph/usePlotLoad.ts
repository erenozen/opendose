// Loading Plotly for one plot box, with what the box should say meanwhile
// (graph/PlotStatus.tsx).
import { useCallback, useState, useSyncExternalStore } from "react";
import type { Plotly } from "../lib/plotly";
import { loadPlotly, plotlyNow } from "../lib/plotly";
import {
  getNumberStyle, isDefaultStyle, subscribeNumberStyle, type NumberStyle,
} from "../lib/numberStyle";
import { localizeFigure } from "./localizeFigure";

/** Plotly whose `react` draws in the project's decimal mark (P-80). */
function styled(P: Plotly, style: NumberStyle): Plotly {
  if (isDefaultStyle(style)) return P;
  const react = ((div: never, data: never[], layout: never, config: never) => {
    const f = localizeFigure(data ?? [], layout ?? {}, style);
    return P.react(div, f.traces as never, f.layout as never, config);
  }) as unknown as Plotly["react"];
  return new Proxy(P, { get: (t, k) => (k === "react" ? react : t[k as keyof Plotly]) });
}

export type PlotLoad = "loading" | "ready" | "failed";

/**
 * Loads Plotly for a plot effect and tracks whether it arrived.
 * `draw(fn)` runs `fn` once Plotly is there (a failed download sets
 * "failed" instead of rejecting) and then marks the plot `drawn`;
 * `purge(div)` clears it; `retry()` asks again, and `attempt`
 * changes so the draw effect, which lists it as a dependency, runs again.
 */
export function usePlotLoad() {
  const [load, setLoad] = useState<PlotLoad>(() => (plotlyNow() ? "ready" : "loading"));
  const [attempt, setAttempt] = useState(0);
  const [drawn, setDrawn] = useState(false);
  // The project's decimal mark: a new `draw` when it changes, so every
  // draw effect (each lists `draw`) redraws in it.
  const style = useSyncExternalStore(subscribeNumberStyle, getNumberStyle, getNumberStyle);
  const draw = useCallback(<T,>(fn: (P: Plotly) => T | Promise<T>) => loadPlotly().then(
    async (P) => { setLoad("ready"); const out = await fn(styled(P, style)); setDrawn(true); return out; },
    () => { setLoad("failed"); return undefined; },
  ), [style]);
  /** Clears a drawn plot (its analysis failed: the old curve must not stay). */
  const purge = useCallback((div: HTMLElement) => {
    plotlyNow()?.purge(div);
    setDrawn(false);
  }, []);
  const retry = useCallback(() => { setLoad("loading"); setAttempt((a) => a + 1); }, []);
  return { load, attempt, drawn, draw, purge, retry };
}
