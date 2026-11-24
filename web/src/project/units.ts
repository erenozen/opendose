// Which unit a reported quantity carries (P-81): the table's Y unit
// (DataTableModel.yUnit, set in Format data table), its X unit, or none.
// Display only: no number changes, and no unit is invented for a
// quantity that has none. A Hill slope, a log parameter (LogIC50 is the
// log of a concentration, not a concentration), R², a ratio, a fraction,
// a CV in percent, skewness and kurtosis carry no unit; a slope or a rate
// constant carries a compound unit (Y per X, 1 per time) that OpenDose
// does not compose, so it is left without one too. Pure, unit-tested.
//
// Fitted parameters with the Y unit are levels or heights of the curve
// in the units of Y: the plateaus (GraphPad Curve Fitting Guide, "Top
// and Bottom are plateaus in the units of the Y axis"), Span = Top −
// Bottom, Y0, the baseline, Bmax and Vmax when Y is binding or velocity,
// the amplitude of a peak, and the Y intercept.

export type UnitKind = "y" | "x" | "none";

/** A unit as typed, tidied: trimmed, single spaces, outer brackets
 *  dropped ("(ng/mL)" -> "ng/mL"), at most 24 characters. */
export function cleanUnit(s: string): string {
  let u = s.replace(/\s+/g, " ").trim();
  const m = /^[([]\s*(.*?)\s*[)\]]$/.exec(u);
  if (m) u = m[1];
  return u.slice(0, 24).trim();
}

/** Fitted parameters in the units of Y. */
export const Y_PARAMS: readonly string[] = [
  "Top", "Bottom", "Span", "Plateau", "Plateau1", "Plateau2", "Y0", "Baseline", "Basal",
  "Background", "Bmax", "BmaxHi", "BmaxLo", "Vmax", "YM", "Ym", "Amplitude", "Amplitude1",
  "Amplitude2", "Yintercept", "Ycross",
];

// Concentrations, in the units of X (the list results already label
// "IC50 (M)": components/answer/keyFacts.ts).
const X_PARAMS = new Set(["IC50", "EC50", "Km", "Kd", "AbsoluteIC50"]);
const X_PATTERN = /^(IC|EC|ED)\d+(_\w+)?$|^EC50(Control|_\w+)$|^IC50_\w+$|^(Ki|KA|KB|Kb|A2)$/;

/** The unit kind of a fitted parameter, by its name. */
export function fitParamUnitKind(name: string): UnitKind {
  if (X_PARAMS.has(name) || X_PATTERN.test(name)) return "x";
  if (Y_PARAMS.includes(name)) return "y";
  return "none";
}

/** Rows of descriptive statistics and comparisons, by their label's
 *  start. In Y units: every location, spread and difference of the
 *  values. No unit: counts, percentages, shape, test statistics. */
const STAT_Y = [
  /^Minimum\b/, /^Maximum\b/, /^Range\b/, /^Median\b/, /^\d+% percentile\b/, /^Mean\b/, /^SD\b/,
  /^SEM\b/, /^95% CI of (mean|difference|the median)\b/, /^CI of the (median|difference)\b/,
  /^Geometric mean\b/, /^Sum\b/, /^Interquartile range\b/, /^Harmonic mean\b/,
  /^Quadratic mean\b/, /^Mode\b/, /^Trimmed mean\b/, /^Winsorized mean\b/,
  /^Difference between means\b/, /^Mean of differences\b/, /^Median of\b/,
  /^Hodges-Lehmann (difference|median)\b/, /^Discrepancy\b/,
];

// ...unless it is of ranks, logarithms or ratios, which have no unit.
const STAT_NONE = /\branks\b|\blog|ratio|\bfactor\b/i;

/** The unit kind of a statistic, by its row label. */
export function statUnitKind(label: string): UnitKind {
  return !STAT_NONE.test(label) && STAT_Y.some((re) => re.test(label)) ? "y" : "none";
}

/** The unit a quantity of `kind` carries, "" when none. */
export function unitFor(kind: UnitKind, units: { x?: string; y?: string }): string {
  return kind === "y" ? units.y?.trim() ?? "" : kind === "x" ? units.x?.trim() ?? "" : "";
}

/** "Mean" -> "Mean (ng/mL)", "Discrepancy (95% CI)" -> "Discrepancy
 *  (95% CI; ng/mL)"; unchanged without a unit. */
export function withUnit(label: string, unit: string | undefined): string {
  const u = unit?.trim();
  if (!u) return label;
  return /\)$/.test(label) ? `${label.slice(0, -1)}; ${u})` : `${label} (${u})`;
}

/** A statistic's row label with the unit its kind carries. */
export function statLabel(label: string, yUnit: string | undefined): string {
  return statUnitKind(label) === "y" ? withUnit(label, yUnit) : label;
}

/** Tables whose Y values are measurements with a unit. Contingency
 *  tables hold counts, survival tables times and event codes, and the
 *  columns of a multiple-variables table each have their own unit. */
export function takesYUnit(type: string): boolean {
  return type === "xy" || type === "column" || type === "grouped" || type === "nested"
    || type === "partsofwhole";
}

/** The table with its Y unit set ("" or blank removes it). */
export function setYUnit<T extends { yUnit?: string }>(t: T, unit: string): T {
  const u = cleanUnit(unit);
  if ((t.yUnit ?? "") === u) return t;
  const { yUnit: _old, ...rest } = t;
  void _old;
  return (u ? { ...rest, yUnit: u } : rest) as T;
}

// Automatic Y titles that name the table's own Y values: the Y unit
// belongs on them. Others are counts, percentages, folds, logs or a
// statistic of the values, and keep their title as it is.
const VALUE_TITLES = new Set(["Value", "Values", "Response", "Y", "Signal"]);

/** The automatic Y axis title with the table's Y unit: "Response" ->
 *  "Response (ng/mL)". A title of something else ("Percent survival",
 *  "Count", "Fold change vs control"), one that already ends in a
 *  bracket ("Inhibition (%)"), an empty one, and a table without a Y
 *  unit are returned as they are. */
export function yAxisTitle(auto: string, table: { yTitle?: string; yUnit?: string }): string {
  const unit = table.yUnit?.trim();
  const t = auto.trim();
  if (!unit || !t || /\)\s*$/.test(t) || t.includes(unit)) return auto;
  const own = (table.yTitle ?? "").trim();
  if (t !== own && !VALUE_TITLES.has(t)) return auto;
  return `${t} (${unit})`;
}

/** A graph kind's automatic titles with the Y unit on its Y title. */
export function withYUnitTitle(auto: { x: string; y: string },
  table: { yTitle?: string; yUnit?: string }): { x: string; y: string } {
  const y = yAxisTitle(auto.y, table);
  return y === auto.y ? auto : { ...auto, y };
}
