// Reporting preferences: how P values are written, whether "ns" is shown,
// and which effect-size family is the default. They live in the project
// preferences (Prefs.report), so a saved file reopens reporting the way
// it was made. Pure data + validation (no React), unit-tested.

/** P-value style presets (pformat.ts has the rules and their sources). */
export type PStyle = "graphpad" | "apa" | "nejm";

/** The smallest P written exactly in the GraphPad style; below it the
 *  results say "P < floor". "exact" writes every P to the results
 *  precision. APA and NEJM keep their journals' own floors. */
export type PFloor = "1e-4" | "1e-6" | "1e-10" | "exact";

export const P_FLOOR_LABELS: Record<PFloor, string> = {
  "1e-4": "0.0001 (smaller P shown as < 0.0001)",
  "1e-6": "0.000001 (smaller P shown as < 0.000001)",
  "1e-10": "1e-10 (smaller P shown as < 1e-10)",
  exact: "None: every P exact to the results precision",
};

/** Standardized mean difference shown first: Cohen's d or Hedges' g. */
export type SmdPref = "d" | "g";

/** Variance explained shown first: eta squared (partial in factorial
 *  designs) or omega squared (partial in factorial designs). */
export type VariancePref = "eta2" | "omega2";

export interface ReportPrefs {
  pStyle: PStyle;
  /** Leave the "ns" summary out (tables, brackets, legends). */
  hideNs: boolean;
  smd: SmdPref;
  variance: VariancePref;
  /** GraphPad style: the smallest P written exactly (default 0.0001). */
  pFloor: PFloor;
  /** Decimal comma on screen and in figures (P-80, lib/numberStyle.ts);
   *  absent = a decimal point. Only the separator changes. */
  decimal?: ",";
  /** Thousands grouping of numbers of five or more digits: a thin space
   *  or the mark the decimal does not use; absent = none. */
  thousands?: "space" | "mark";
}

export const DEFAULT_REPORT: ReportPrefs = {
  pStyle: "graphpad", hideNs: false, smd: "d", variance: "eta2", pFloor: "1e-4",
};

export const P_STYLE_LABELS: Record<PStyle, string> = {
  graphpad: "Standard (P = 0.0321, P < 0.0001)",
  apa: "APA 7 (p = .032, p < .001)",
  nejm: "NEJM (P=0.03, P<0.001)",
};

export const SMD_LABELS: Record<SmdPref, string> = {
  d: "Cohen's d",
  g: "Hedges' g (small-sample corrected)",
};

export const DECIMAL_LABELS: Record<"." | ",", string> = {
  ".": "Point (0.5)",
  ",": "Comma (0,5)",
};

/** The thousands choices, written with the decimal mark they go with. */
export function thousandsLabels(decimal: "." | ","): Record<"none" | "space" | "mark", string> {
  return {
    none: "None (12345)",
    space: `Thin space (12\u202f345${decimal}6)`,
    mark: decimal === "," ? "Point (12.345,6)" : "Comma (12,345.6)",
  };
}

export const VARIANCE_LABELS: Record<VariancePref, string> = {
  eta2: "η² (partial η² in factorial designs)",
  omega2: "ω² (partial ω² in factorial designs; less biased)",
};

const oneOf = <T extends string>(v: unknown, list: readonly T[], d: T): T =>
  (typeof v === "string" && (list as readonly string[]).includes(v) ? v as T : d);

export function sanitizeReport(raw: unknown): ReportPrefs {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    pStyle: oneOf(r.pStyle, ["graphpad", "apa", "nejm"] as const, DEFAULT_REPORT.pStyle),
    hideNs: r.hideNs === true,
    smd: oneOf(r.smd, ["d", "g"] as const, DEFAULT_REPORT.smd),
    variance: oneOf(r.variance, ["eta2", "omega2"] as const, DEFAULT_REPORT.variance),
    pFloor: oneOf(r.pFloor, ["1e-4", "1e-6", "1e-10", "exact"] as const, DEFAULT_REPORT.pFloor),
    // written only when chosen, so files keep their bytes at the default
    ...(r.decimal === "," ? { decimal: "," as const } : {}),
    ...(r.thousands === "space" || r.thousands === "mark" ? { thousands: r.thousands } : {}),
  };
}

/** The reporting preferences of a project (defaults when absent). */
export function reportPrefsOf(p: { report?: unknown } | null | undefined): ReportPrefs {
  return sanitizeReport(p?.report);
}
