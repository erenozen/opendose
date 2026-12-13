// What an XY point's hover says about the numbers behind it, as a column
// bar's does (P-57, sheets/column/graphSettings.ts barHover): its error
// bar as drawn and the n it is the mean of. Screen only: exports carry no
// hover text. Pure.
import type { ErrorBarKind } from "../../types.ts";

const fmt = (v: number) => v.toPrecision(4);

/** "SD 1.392, n = 3", "95% CI 47.01 to 53.53, n = 3", "range 48.70 to
 *  51.20, n = 3", or "n = 1" where the point has no error bar (one value,
 *  or error bars off). `mean`, `lo` and `hi` are the engine's bar
 *  (descriptive.error_bars: lo and hi absolute). */
export function pointFacts(bar: { mean: number | null; lo: number | null; hi: number | null; n: number },
  kind: ErrorBarKind): string {
  const n = `n = ${bar.n}`;
  const { mean, lo, hi } = bar;
  if (mean === null || lo === null || hi === null || kind === "none") return n;
  if (kind === "sd" || kind === "sem") return `${kind.toUpperCase()} ${fmt(hi - mean)}, ${n}`;
  return `${kind === "ci95" ? "95% CI" : "range"} ${fmt(lo)} to ${fmt(hi)}, ${n}`;
}
