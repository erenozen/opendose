// Figure legends: what is plotted (centre, dispersion, what the error bars
// mean), n with its unit, the test with its sidedness, the post hoc test
// and correction, the star scale when stars are drawn, and the software
// with its version. The items are the ones journals ask legends to carry:
// Nature reporting summary ("exact sample size (n) ... as a discrete
// number and unit of measurement", "the statistical test(s) used AND
// whether they are one- or two-sided", "a description of all covariates
// ... central tendency ... AND variation"), Cell STAR Methods ("what n
// represents", "definition of center and dispersion"), eLife (exact n,
// replicates defined), JCB / Lord et al. 2020 (independent experiments
// stated), SAMPL (state the test and the scale of the asterisks). Pure.
import { familyLegendClause, resultFamily } from "./family.ts";
import { describeResult, nCount, type GroupN, type TestInfo } from "./describe.ts";
import { starScale, type PStyle } from "./pformat.ts";
import { withheldInfo, withheldPhrase } from "../sheets/common/withheld.ts";
import { combinedLegend } from "./estimation/combined.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
type R = Record<string, any>;

export type ErrorBars = "sd" | "sem" | "ci95" | "ci" | "range" | "none";

const BAR_WORDS: Record<ErrorBars, string> = {
  sd: "the standard deviation (SD)",
  sem: "the standard error of the mean (SEM)",
  ci95: "the 95% confidence interval of the mean",
  ci: "the 95% confidence interval of the mean",
  range: "the range (minimum to maximum)",
  none: "",
};

/** "Points show the mean of the replicates with error bars showing the
 *  standard deviation (SD)": the points of an XY graph. */
export function xyPointsClause(errorBars: ErrorBars | null | undefined): string {
  const bars = errorBars ?? "sd";
  const err = bars === "none" ? "" : BAR_WORDS[bars];
  return `Points show the mean of the replicates${err ? ` with error bars showing ${err}` : ""}`;
}

/** One sentence on what the graph shows (null for an unknown kind). */
export function whatIsPlotted(graphType: string | null | undefined,
  opts: { errorBars?: ErrorBars | null; points?: boolean; estimation?: R | null } = {}): string | null {
  const bars = opts.errorBars ?? "sd";
  const err = bars === "none" ? "" : BAR_WORDS[bars];
  switch (graphType) {
    case "scatter":
      return `Points show individual values; horizontal lines show the mean and error bars ${err}.`;
    case "bar":
      return `Bars show the mean and error bars ${err}; points show individual values.`;
    case "box":
      return "Boxes show the median and interquartile range (IQR); whiskers extend to the most "
        + "extreme values within 1.5 × IQR of the box (Tukey); points show individual values.";
    case "violin":
      return "Violins show a kernel density estimate of the values with a line at the mean; "
        + "points show individual values.";
    case "schild_plot":
      return "Schild plot: log(dose ratio − 1) against log[antagonist], with each curve's EC50 "
        + "from a fit with Top, Bottom and Hill slope shared; the line is the least-squares fit, "
        + "and its slope is shown with its 95% confidence interval (Arunlakshana & Schild 1959). "
        + "pA2 and KB are reported from the global Gaddum/Schild fit.";
    case "fit_region":
      return "Joint 95% confidence region of two fitted parameters (solid line): every pair for "
        + "which the best fit of the other parameters keeps the sum of squares within the F limit "
        + "with 2 numerator degrees of freedom (profile likelihood; Bates & Watts 1988). The dashed "
        + "ellipse is the linear approximation behind the asymptotic standard errors; the point is "
        + "the best fit.";
    case "raincloud":
      return "Rainclouds show a kernel density estimate of the values (half violin), a box with "
        + "the median and interquartile range, and the individual values beside it.";
    case "estimation": {
      const e = opts.estimation;
      const ci = e?.ci_type === "percentile" ? "percentile" : "bias-corrected and accelerated (BCa)";
      const lvl = typeof e?.ci_level === "number" ? `${Math.round(e.ci_level * 100)}%` : "95%";
      const n = e?.n_resamples ?? 5000;
      const cumming = e?.plot?.kind === "cumming";
      return `${cumming ? "Upper panel" : "Left axis"}: individual values${e?.paired ? " (lines join paired values)" : ""}, `
        + "with the mean and SD drawn as a gapped line beside each group. "
        + `${cumming ? "Lower panel" : "Right axis"}: the ${e?.effects?.[0] === "median_diff" ? "median" : "mean"} difference from the control (dot) `
        + `with its ${lvl} ${ci} bootstrap confidence interval (vertical bar) and the bootstrap `
        + `distribution of the difference (${n} resamples, half-violin)`
        + `${cumming ? "" : ", on an axis whose zero is aligned with the control mean"}.`
        + combinedLegend(e ?? {});
    }
    case "xy":
      return `${xyPointsClause(bars)}; the curve is the fitted model.`;
    case "survival":
      return "Kaplan-Meier survival curves; tick marks show censored subjects.";
    case "nested_scatter":
      return "Points show individual values within each subcolumn and short lines the subcolumn "
        + "means; long lines show the group mean with its confidence interval from the nested model.";
    case "grouped_interleaved":
    case "grouped_separated":
    case "grouped_stacked":
    case "grouped_three_way":
      return `Bars show the mean${err ? ` and error bars ${err}` : ""}${opts.points ? "; points show individual values" : ""}.`;
    case "grouped_scatter":
      return `Points show individual values; horizontal lines show the mean${err ? ` and error bars ${err}` : ""}.`;
    case "grouped_box":
      return "Boxes show the median and interquartile range; whiskers extend to the most "
        + "extreme values within 1.5 × IQR (Tukey).";
    case "grouped_lines":
      return `Points show the mean${err ? ` with error bars showing ${err}` : ""}, joined across rows.`;
    case "grouped_volcano":
      return "Each point is one row: the difference between the two data sets against −log10(P).";
    default:
      return null;
  }
}

export interface ReportUnit {
  /** What one n is: "mice", "wells", "patients" (plural noun). */
  unit?: string;
  /** Number of independent experiments (biological replicates). */
  experiments?: number | null;
  /** What each n holds, in parentheses after the unit ("9 wells"): n
   *  counts experiments, every group has that many values. */
  within?: string;
  /** "group" (default) or "X value": what the n is per. */
  per?: string;
}

const UNIT_WORDS: Record<NonNullable<TestInfo["nUnit"]>, string> = {
  values: "", pairs: "pairs", subjects: "subjects", subcolumns: "subcolumns",
};

/** "n = 6 per group", "n = 6 mice per group from 3 independent
 *  experiments", "n = 6 (Control), 5 (Treated)", and for XY tables whose
 *  replicates differ between X values "n = 1 to 5 replicates per X value". */
export function nStatement(groups: GroupN[], info: Pick<TestInfo, "nUnit">,
  unit: ReportUnit = {}): string | null {
  // Groups without values (e.g. a data set of experiment labels) say nothing.
  const g = groups.filter((x) => Number.isFinite(x.n) && x.n > 0);
  if (!g.length) return null;
  const word = unit.unit?.trim() || (info.nUnit ? UNIT_WORDS[info.nUnit] : "");
  const exp = unit.experiments && unit.experiments > 0 && !/experiment/i.test(word)
    ? ` from ${unit.experiments} independent experiment${unit.experiments === 1 ? "" : "s"}` : "";
  // "1 to 5" where the count differs between X values or rows (describe.ts nCount)
  const same = g.every((x) => nCount(x) === nCount(g[0]));
  if (info.nUnit === "pairs" && same && unit.unit?.trim() && unit.within?.trim()) {
    return `n = ${nCount(g[0])} ${unit.unit.trim()} (${unit.within.trim()}) per group, paired${exp}`;
  }
  if (info.nUnit === "pairs" && same) {
    return `n = ${nCount(g[0])} ${unit.unit?.trim() ? `${unit.unit.trim()} (paired)` : "pairs"}${exp}`;
  }
  if (same) {
    const within = unit.within?.trim() ? ` (${unit.within.trim()})` : "";
    const per = unit.per ? ` per ${unit.per}` : g.length > 1 ? " per group" : "";
    return `n = ${nCount(g[0])}${word ? ` ${word}` : ""}${within}${per}${exp}`;
  }
  return `n = ${g.map((x) => `${nCount(x)} (${x.name})`).join(", ")}${word ? ` ${word}` : ""}${exp}`;
}

export interface LegendInput {
  /** Graph kind id of the figure (null: legend for the results alone). */
  graphType: string | null;
  /** What the graph draws, from the figure package's legend sentence
   *  (graph/legend.ts plottedClause); replaces whatIsPlotted when set, so
   *  the legend under a graph and its caption never disagree. */
  plotted?: string;
  /** Added in parentheses after the n statement ("54 cells in all"). */
  nNote?: string;
  /** Values excluded, per group, after the n statement:
   *  "n = 8 enrolled, 7 analysed (1 excluded: tumour ulceration)"
   *  (project/exclusions.ts exclusionSentence). */
  exclusions?: string;
  result: unknown;
  /** n per group from the table, used when the result has none. */
  groups?: GroupN[];
  unit?: ReportUnit;
  errorBars?: ErrorBars | null;
  points?: boolean;
  /** Data sets of other tables on the graph (P-133), after its own test. */
  also?: string;
  /** Stars are drawn on the figure (pairwise brackets as asterisks). */
  starsShown?: boolean;
  /** P values are drawn on the figure as numbers. */
  pShown?: boolean;
  style: PStyle;
  hideNs?: boolean;
  /** "OpenDose 0.2.0 (SciPy 1.14.1, NumPy 2.0.2)". */
  software: string;
  /** What the plotted values are: a named Normalize output's Y title
   *  ("% of vehicle (mean)"), stated after what is plotted. */
  valuesAre?: string;
}

/** The figure-legend paragraph. */
export function legendParagraph(i: LegendInput): string {
  const info = describeResult(i.result);
  const parts: string[] = [];
  const what = i.plotted?.trim() || whatIsPlotted(i.graphType, {
    errorBars: i.errorBars, points: i.points,
    estimation: (i.result as R | null)?.analysis === "estimation" ? i.result as R : null,
  });
  if (what) parts.push(what);
  if (i.valuesAre?.trim()) parts.push(`Values are ${i.valuesAre.trim()}.`);
  const wh = withheldInfo(i.result);
  const groups = wh?.all.length ? wh.all.map((g) => ({ name: g.name, n: g.n }))
    : info.groups.length ? info.groups : i.groups ?? [];
  const n = nStatement(groups, wh ? { nUnit: wh.matched ? "pairs" : "values" } : info, i.unit);
  if (n) parts.push(`${n}${i.nNote ? ` (${i.nNote})` : ""}.`);
  if (i.exclusions) parts.push(`${i.exclusions.replace(/\.$/, "")}.`);
  const est = (i.result as R | null)?.analysis === "estimation";
  if (wh) {
    parts.push(`Descriptive results only, exploratory (${withheldPhrase(wh)}): no statistical `
      + "test was performed and no P value is reported.");
  } else if (est) {
    const many = info.multiplicity === "uncorrected";
    parts.push(`Differences were estimated by bootstrap resampling; P values are from two-sided permutation tests${many ? ", not corrected for multiple comparisons" : ""}.`);
  } else if (info.test) {
    let t = `${article(info.test)} ${info.test}${info.sided ? ` (${info.sided === "two-sided" ? "two-tailed" : info.sided})` : ""}`;
    if (info.posthoc && info.multiplicity === "corrected") {
      // the family the P values were adjusted for (report/family.ts)
      const fam = resultFamily(i.result);
      t += ` followed by ${info.posthoc}, ${fam && fam.kind !== "unadjusted" ? familyLegendClause(fam)
        : `with P values adjusted for multiple comparisons (${info.correction})`}`;
    } else if (info.posthoc && info.multiplicity === "uncorrected") {
      t += ` followed by ${info.posthoc}, without correction for multiple comparisons`;
    } else if (info.multiplicity === "uncorrected") {
      t += ", without correction for multiple comparisons";
    }
    parts.push(`${t} was used.`);
  }
  if (i.also) parts.push(i.also);
  if (i.starsShown && !wh) parts.push(`${starScale(i.style, i.hideNs ?? false)}.`);
  if (i.pShown && !wh) parts.push("P values shown are exact.");
  parts.push(`Analysed and drawn with ${i.software}.`);
  return parts.join(" ");
}

/** "The" before a named test (Mann-Whitney), else "A" / "An". */
function article(s: string): string {
  if (/^[A-Z]/.test(s)) return "The";
  return /^[aeiou]/i.test(s) && !/^(one|uni|eu)/i.test(s) ? "An" : "A";
}
