/** What the test for appropriate weighting (engine diagnostics.weighting_test)
 *  suggests, in words: never the weighting already in use. */
export function weightingAdvice(w: { weighting: string; appropriate: boolean; direction: string }): string {
  if (w.appropriate) return "weighting looks appropriate";
  const k = w.weighting === "none" ? 0 : w.weighting === "1/Y" ? 1 : w.weighting === "1/Y2" ? 2
    : Number(/^1\/Y\^([0-9.]+)$/.exec(w.weighting)?.[1] ?? NaN); // NaN: weighted by X
  if (w.direction === "rises") {
    if (k === 0) return "scatter grows with Y: weight more (e.g. 1/Y², relative)";
    if (k >= 2) return `scatter still grows with Y: weight more (1/Y^K with K above ${k})`;
    return "scatter still grows with Y: weight more (e.g. 1/Y²)";
  }
  if (k === 0) return "scatter shrinks as Y grows: weighting by Y would not help; with replicates, try 1/SD²";
  return `scatter shrinks as Y grows: weight less (e.g. ${k > 1 ? "1/Y" : "no weighting"})`;
}
