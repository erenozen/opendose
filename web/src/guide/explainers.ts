// Explainers library: short, sourced answers to the questions users ask
// most (docs/research/forums-qa-graphpad-faq.md items 1-8). Surfaced as
// "Learn more" links from controls, results, chips and banners, and in the
// searchable Help panel (Ctrl/Cmd+/). Pure data.
import { SRC, type Source } from "./sources.ts";

export interface Explainer {
  id: string;
  title: string;
  /** One-line summary shown in lists and tooltips. */
  summary: string;
  /** Two to four short paragraphs, about 100 words in all: the answer
   *  first, then what to do. */
  body: string[];
  sources: Source[];
  /** Extra words the Help search matches. */
  keywords: string;
}

export const EXPLAINERS: Explainer[] = [
  {
    id: "sd-sem-ci",
    title: "SD, SEM or 95% CI?",
    summary: "SD shows how much the values vary; the 95% CI shows how precisely the mean is known. SEM bars are harder to read than either.",
    body: [
      "The SD (standard deviation) shows how much the values vary. It does not shrink as you "
        + "collect more data. Use it to show variability or, better, plot the points themselves.",
      "The SEM (standard error of the mean, SD/√n) and the 95% CI show how precisely the "
        + "mean is known. The 95% CI is the range that, in 95% of experiments, contains the true "
        + "mean. SEM bars are only about half as long (a quarter at n = 3), so they make results "
        + "look more certain than they are. To show precision, plot the 95% CI.",
      "With few values, plot every point. Always say in the legend what the bars are and "
        + "what n is.",
    ],
    sources: [SRC.altmanBland2005, SRC.cumming2007, SRC.weissgerber2015, SRC.sampl],
    keywords: "error bar standard deviation standard error confidence interval legend",
  },
  {
    id: "relative-absolute-ic50",
    title: "Relative vs absolute IC50; normalise or constrain?",
    summary: "The usual IC50 is halfway between the fitted plateaus, not the concentration giving 50% of control.",
    body: [
      "The usual IC50 is the relative one: the concentration that gives a response halfway "
        + "between the curve's own Top and Bottom. The absolute IC50 is the concentration that "
        + "gives 50% of the control response. A curve that never crosses 50% has no absolute "
        + "IC50.",
      "You don't have to normalise to 0% and 100% before fitting, and showing the actual "
        + "data is often better. Fix Bottom at 0 and Top at 100 (or at the control means) only "
        + "when the controls define those levels well and the curve does not reach them. Fixing "
        + "a plateau that the data contradict moves the IC50.",
      "Fit against log concentration. The uncertainty is even on the log scale, so the CI "
        + "looks lopsided in concentration units.",
    ],
    sources: [SRC.sebaugh2011, SRC.weimer2012, SRC.christopoulos1998],
    keywords: "ec50 gi50 dose response normalize normalise constrain top bottom plateau symmetric asymmetric",
  },
  {
    id: "posthoc",
    title: "Which multiple comparisons test?",
    summary: "Choose by question: Tukey for all pairs, Dunnett vs a control, Šídák for planned pairs.",
    body: [
      "Choose from the question you had before seeing the data. Every group against every "
        + "other: Tukey. Every group against one control: Dunnett, which makes fewer comparisons "
        + "and so has more power. A few pairs chosen in advance: Šídák, slightly more powerful "
        + "than Bonferroni. Picking pairs after looking at the data counts as making all the "
        + "comparisons.",
      "If the SDs may differ (Welch's ANOVA), use Games-Howell for large groups, or "
        + "Dunnett's T3 below about 50 per group. After Kruskal-Wallis or Friedman, use Dunn's "
        + "test. Fisher's LSD does not correct for multiple comparisons, and Newman-Keuls does "
        + "not hold the overall error rate.",
      "After two-way ANOVA, compare within a set that makes sense, such as treatment vs "
        + "control at each time point, not every cell with every other.",
    ],
    sources: [SRC.kim2015PostHoc, SRC.leeLee2018, SRC.hbsTwoWay],
    keywords: "post hoc post test tukey dunnett sidak bonferroni games-howell dunn family familywise",
  },
  {
    id: "survival",
    title: "Log-rank or Gehan-Breslow-Wilcoxon? Hazard ratio and median survival",
    summary: "Report the log-rank test unless you have a reason; the HR assumes proportional hazards.",
    body: [
      "Report the log-rank (Mantel-Cox) test unless you have a reason not to, and decide "
        + "before looking at the curves. It weights all times equally and is strongest when the "
        + "hazard ratio stays the same over time. Gehan-Breslow-Wilcoxon gives early deaths more "
        + "weight, and can mislead when many subjects are censored early.",
      "One hazard ratio describes the whole curve only if it stays the same over time "
        + "(proportional hazards). If the curves cross, describe the curves instead. The hazard "
        + "ratio is not the ratio of the median survival times.",
      "Median survival is the time at which the curve crosses 50%. If more than half the "
        + "subjects survive to the end it is undefined, but the log-rank P is still valid.",
    ],
    sources: [SRC.blandAltman2004, SRC.li2015, SRC.spruance2004, SRC.clark2003],
    keywords: "kaplan meier mantel cox gehan breslow wilcoxon hazard ratio median crossing curves",
  },
  {
    id: "r2",
    title: "R² is not a measure of curve quality",
    summary: "A high R² can come with nonsensical parameters, wide CIs or an ambiguous fit.",
    body: [
      "R² compares the scatter around the curve with the scatter around a flat line. For a "
        + "fitted curve that says little: R² can be 0.99 while the IC50 lies far outside the "
        + "doses you tested, or its CI spans orders of magnitude. It can even be negative, when "
        + "a constrained curve fits worse than a flat line.",
      "Don't choose a model by R²: adding a parameter almost always raises it. Check instead "
        + "that the parameters make scientific sense, that their CIs are reasonably narrow, that "
        + "the fit is not flagged ambiguous, and that the points scatter randomly around the "
        + "curve (see the residual plot and the runs test).",
    ],
    sources: [SRC.spiess2010, SRC.raue2009],
    keywords: "r squared goodness of fit model selection residuals nonlinear",
  },
  {
    id: "replicates",
    title: "Biological vs technical replicates (what is n?)",
    summary: "n is the number of independent biological units, not wells, cells or repeated readings.",
    body: [
      "n counts independent biological units: separate animals, patients, or experiments "
        + "done on different days with different cultures. Wells, repeated readings and cells "
        + "from one animal or dish are technical replicates. Counting them as n makes the CI too "
        + "narrow and P too small. Counting each cell can give false positives more than half "
        + "the time.",
      "Either average the technical replicates within each unit and test those means (three "
        + "experiments: n = 3, not 300 cells), or use a test that knows both levels: a nested t "
        + "test, a nested ANOVA or a mixed model.",
      "A SuperPlot shows both levels: a small point per cell, coloured by experiment, and a "
        + "large point for each experiment's mean. Give n with its unit (\"n = 4 mice\").",
    ],
    sources: [SRC.lord2020, SRC.hbsNested, SRC.natureSummary],
    keywords: "superplots pseudoreplication nested technical biological cells animals n pseudoreplicates hierarchy random effect",
  },
  {
    id: "tails",
    title: "One-tailed or two-tailed P?",
    summary: "Use two-tailed unless the direction was fixed beforehand and the other direction would count as nothing.",
    body: [
      "A two-tailed P counts differences in either direction. A one-tailed P counts only one "
        + "direction, and is half as large when the effect goes the way you predicted.",
      "Use a one-tailed P only if you predicted the direction before collecting the data and "
        + "would have reported a large difference the other way as no difference. That is rarely "
        + "true in biology. Switching to one-tailed after seeing the data is not allowed. If in "
        + "doubt, use two-tailed, and always say which you used.",
      "OpenDose always reports the two-tailed P. Most two-group tests and correlations can "
        + "show a one-tailed P beside it, in the direction you choose.",
    ],
    sources: [SRC.hbsTails, SRC.sampl],
    keywords: "one-sided two-sided one tail two tail directional hypothesis",
  },
  {
    id: "exact-adjusted",
    title: "Exact, uncorrected and multiplicity-adjusted P values",
    summary: "An adjusted P takes the whole family of comparisons into account; say which kind you report.",
    body: [
      "An adjusted P value already allows for the number of comparisons, so compare it "
        + "directly with 0.05. It depends on every comparison in the family: add or remove one "
        + "and it changes.",
      "An uncorrected P value (Fisher's LSD, uncorrected Dunn's) treats each comparison "
        + "alone. Use it only for a single planned comparison, or when you correct in some other "
        + "way, such as a false discovery rate.",
      "Don't call either one an \"exact\" P value. Write \"multiplicity-adjusted P\" or \"P "
        + "not corrected for multiple comparisons\", and name the method and the family.",
    ],
    sources: [SRC.chen2017],
    keywords: "multiplicity adjusted familywise uncorrected fisher lsd false discovery significance level",
  },
  {
    id: "ambiguous",
    title: "What \"ambiguous\" means in a curve fit",
    summary: "Several combinations of parameters fit equally well, so the data do not define them all.",
    body: [
      "Many different curves fit these data equally well, because a change in one parameter "
        + "can be made up for by the others (a dependency above 0.9999). The usual cause is a "
        + "dose-response curve that never reaches its top or bottom plateau. The confidence "
        + "intervals are then very wide.",
      "You may still be able to read values off the curve, but don't interpret its "
        + "parameters. To fix it, set the missing plateau to a value you know (the control mean, "
        + "or 0 and 100 after normalising), test a wider dose range, share the parameter with "
        + "other data sets in a global fit, or use a simpler model, for example with a fixed "
        + "Hill slope.",
    ],
    sources: [SRC.raue2009, SRC.sebaugh2011, SRC.nistNonlinear],
    keywords: "dependency unstable very wide plateau constrain global fit interpolation interpolate",
  },
  {
    id: "sphericity",
    title: "Sphericity and the Geisser-Greenhouse correction",
    summary: "Repeated-measures ANOVA assumes equal variance of all pairwise differences; the correction removes that assumption.",
    body: [
      "Repeated-measures ANOVA assumes sphericity: the differences between every pair of "
        + "conditions vary equally. Measurements over time usually break this, because nearby "
        + "times are more alike than distant ones. The P value is then too small.",
      "The Geisser-Greenhouse correction measures how far the data are from sphericity "
        + "(epsilon: 1 means it holds, lower is worse) and adjusts P to match. OpenDose reports "
        + "the corrected P and epsilon.",
      "Two more numbers are shown for reference. The Huynh-Feldt epsilon (with Lecoutre's "
        + "1991 correction) is less strict. Mauchly's test checks sphericity but does not choose "
        + "the correction, because it misses problems in small samples and flags trivial ones in "
        + "large samples.",
      "If some measurements are missing, a mixed-effects model fits the same design without "
        + "dropping those subjects.",
    ],
    sources: [SRC.kim2015Rm, SRC.armstrong2017, SRC.mauchly1940, SRC.lecoutre1991],
    keywords: "repeated measures epsilon greenhouse geisser compound symmetry huynh feldt mauchly conservative degrees of freedom afex car",
  },
  {
    id: "normalised-control",
    title: "Control normalised to 1 (or 100%) has SD 0",
    summary: "A control set to 1 is not data: test the treated values against 1, on the log scale.",
    body: [
      "Dividing every value by its own control (Western blots, qPCR fold change, % of "
        + "control) makes the control column all 1 (or 100), with SD 0. Those are not "
        + "measurements, so a t test or ANOVA against that column is not valid.",
      "Leave the control out and ask whether the treated values differ from 1. Ratios are "
        + "lopsided (0.5 and 2 are equally large effects), so test their logs: a one-sample t "
        + "test of log(ratio) against 0. OpenDose calls this the ratio t test (geometric mean vs "
        + "1).",
      "If you still have the raw control and treated values of each experiment, use a ratio "
        + "paired t test on them. It keeps the control's variability.",
    ],
    sources: [SRC.curtis2018, SRC.keene1995, SRC.blandAltmanTransform1996],
    keywords: "fold change western blot qpcr ratio t test sd zero normalised normalized hypothetical asymmetric",
  },
  {
    id: "normality",
    title: "Normality tests and choosing a nonparametric test",
    summary: "Don't let a normality test decide alone: it misses a lot with small n and flags trivia with large n.",
    body: [
      "A normality test asks whether the data could come from a Gaussian (bell-shaped) "
        + "distribution. With fewer than about a dozen values it can rarely tell, so passing "
        + "means little. With many values it flags small departures that do not matter.",
      "Decide from what you know about the measurement. Rank tests suit ordinal scores and "
        + "values off the instrument's scale. Skewed positive data, such as concentrations and "
        + "titres, are often lognormal: use the ordinary test on log(values) instead of ranks. "
        + "With tiny samples rank tests have little or no power: Mann-Whitney with 3 vs 3 cannot "
        + "give P < 0.05.",
      "Shapiro-Wilk works from n = 3 (without ties); D'Agostino-Pearson and Anderson-Darling "
        + "need n ≥ 8.",
    ],
    sources: [SRC.ghasemi2012, SRC.nahm2016, SRC.hbsNormality],
    keywords: "gaussian shapiro wilk dagostino nonparametric mann whitney lognormal parametric robust oversensitive weak",
  },
  {
    id: "rank-floor",
    title: "Rank tests with few values, and the t test on log values",
    summary: "With few values a rank test has a smallest possible P; 3 vs 3 Mann-Whitney can never give P < 0.05.",
    body: [
      "A rank test only looks at the order of the values. With 3 and 3 values there are 20 "
        + "ways to split the six ranks, so even two groups that do not overlap give P = 2/20 = "
        + "0.10. The design sets this limit before any data exist: 2 / C(n1 + n2, n1) for "
        + "Mann-Whitney, 2 / 2^n for the Wilcoxon test on n pairs.",
      "For concentrations, titres, ratios and other positive values that vary by a factor, a "
        + "t test (or ANOVA) on their logs compares the same groups and can reach P < 0.05 at "
        + "this n. It reports a ratio of geometric means with its CI. Choose it when you plan "
        + "the experiment: switching tests after seeing a result distorts the P value.",
    ],
    sources: [SRC.nahm2016, SRC.keene1995, SRC.ghasemi2012],
    keywords: "mann whitney wilcoxon kruskal friedman small sample smallest p minimum attainable log t test lognormal power logarithms",
  },
  {
    id: "equal-sds",
    title: "Equal SDs: Welch's t test and Welch's ANOVA",
    summary: "Welch's methods do not assume equal SDs and lose little when the SDs are equal.",
    body: [
      "The ordinary t test and one-way ANOVA assume that all groups vary equally. When they "
        + "don't, especially with unequal n, P can be badly wrong. Welch's t test does not "
        + "assume this and loses very little when the SDs are in fact equal, so it is the "
        + "recommended default.",
      "Decide from the design, not by testing the SDs first: those tests miss real "
        + "differences in small samples, and choosing a test from them distorts P. For three or "
        + "more groups use Welch's ANOVA, with Games-Howell or Dunnett's T3 comparisons. "
        + "Kruskal-Wallis does not fix unequal SDs.",
    ],
    sources: [SRC.delacre2017, SRC.delacre2019],
    keywords: "variance welch brown-forsythe bartlett unequal sd heteroscedasticity unpaired pool power equal variance",
  },
  {
    id: "missing-values",
    title: "Missing values in repeated measures: the mixed model",
    summary: "RM ANOVA drops every subject with a missing value; a mixed-effects model keeps them.",
    body: [
      "Repeated-measures ANOVA leaves out every subject with a missing value. A "
        + "mixed-effects model fits the same design and uses all the data. With no missing "
        + "values the two give identical results.",
      "OpenDose's two-way repeated-measures analysis switches to the mixed model by itself "
        + "when values are missing, and says so in the results. This is valid when values are "
        + "missing by chance, such as a failed well or a lost sample. If subjects dropped out "
        + "because of the treatment (animals removed at late time points, for example), no "
        + "analysis can fully correct that bias: report it.",
    ],
    sources: [SRC.krueger2004, SRC.osbWithin],
    keywords: "mixed effects model missing data dropout repeated measures random automatically",
  },
  {
    id: "outliers",
    title: "Outliers: flag, don't delete",
    summary: "ROUT and Grubbs identify candidate outliers; removing them needs a reason beyond the test.",
    body: [
      "Grubbs' test finds one outlier at a time. ROUT fits a robust model and flags values "
        + "too far from it, with a false discovery rate Q that you choose (usually 1%). Both "
        + "assume the other values are Gaussian: the long tail of a lognormal distribution is "
        + "not a set of outliers.",
      "Look at a flagged value before acting. A typing error or a failed well is a reason to "
        + "exclude it; an inconvenient result is not. Exclude it in the table, where it stays "
        + "visible and struck through, instead of deleting it. Report how many values you "
        + "excluded and why.",
    ],
    sources: [SRC.nistOutliers, SRC.curtis2018, SRC.sampl],
    keywords: "rout grubbs exclude exclusion outlier residuals delete",
  },
  {
    id: "normalize-sd",
    title: "What Normalize does to SD and SEM",
    summary: "Normalising rescales every value, so SD and SEM scale too; the 0% and 100% references count as exact.",
    body: [
      "Normalize turns the value you choose as 0% into 0 and the one you choose as 100% into "
        + "100: Y' = 100 × (Y − zero) / (hundred − zero). SD and SEM are multiplied by 100 / "
        + "(hundred − zero), so their size relative to the 0 to 100% range does not change.",
      "The two references count as exact numbers: their own uncertainty is not carried into "
        + "the result. If each replicate is divided by its own reference, the reference row ends "
        + "up with SD 0 and cannot be tested as if it were measured.",
      "Normalising is optional for curve fitting. Don't use weighting on normalised data.",
    ],
    sources: [SRC.weimer2012, SRC.curtis2018],
    keywords: "normalize normalise percent of control rescale constants",
  },
  {
    id: "stacked",
    title: "Stacked vs side-by-side replicates",
    summary: "Column tables stack a group's values down the rows; XY and Grouped tables put replicates side by side.",
    body: [
      "In a Column table each group is one column, with its values down the rows. Values in "
        + "the same row are unrelated, unless the data are paired (then one row is one subject). "
        + "In XY and Grouped tables the replicates of one condition sit side by side in the same "
        + "row.",
      "Is your data one long column of values with a second column of group names "
        + "(\"indexed\" or long format)? Create the table, then use Import › Unstack indexed "
        + "data to give each group its own column.",
      "If you only have means, choose \"Mean, SD, N\" (or SEM / CV) under \"Y values entered "
        + "as\" when you create the table.",
    ],
    sources: [SRC.hbsChooseTest],
    keywords: "indexed long format wide format unstack subcolumns data entry layout subcolumns summary data labels level factor",
  },
  {
    id: "paste-fidelity",
    title: "What happens to pasted cells",
    summary: "Blanks and spreadsheet errors stay missing, text is never read as 0, and identifiers are kept exactly as typed.",
    body: [
      "After every paste or import, a line above the table counts the numbers read and names "
        + "every other cell. Blanks and errors such as #DIV/0! or #N/A stay missing. Text in a "
        + "number column is kept as typed and counts as missing. A value followed by * is kept "
        + "and excluded. Nothing is ever turned into 0.",
      "Row titles and categories stay exactly as typed: 0001234, 1E5 or SEPT2 never become "
        + "numbers or dates. In a multiple-variables table, a pasted column of text becomes a "
        + "categorical variable.",
      "Decimal commas (1,5) and thousands separators are not guessed in a plain paste. Use "
        + "the Import dialog, where you choose the decimal separator. Each results sheet's Notes "
        + "say which cells were skipped.",
    ],
    sources: [SRC.ziemann2016, SRC.sampl],
    keywords: "paste excel import blank missing #DIV/0! #N/A text zero gene id decimal comma identifiers spreadsheet converted",
  },
  {
    id: "why-differ",
    title: "Why your number may differ from another program",
    summary: "Tails, ties, exact or approximate P, the correction, the quantile definition and the CI method can all differ by default.",
    body: [
      "Two correct programs can give different numbers for the same data because their "
        + "defaults differ. The usual reasons: one- or two-tailed P; exact or approximate P in "
        + "rank tests, and how ties are handled; the multiple-comparisons correction and its "
        + "family; the definition of a percentile; how the CI of a fitted parameter is computed; "
        + "relative or absolute IC50; Type I or III sums of squares; and the sphericity "
        + "correction.",
      "Each OpenDose result has a \"Why your number may differ\" note that lists the "
        + "settings it used, so you can match them in the other program. For example, Dunn's "
        + "test in R's dunn.test gives one-sided P values by default.",
    ],
    sources: [SRC.nistPercentiles, SRC.chen2017, SRC.christopoulos1998],
    keywords: "reproduce match r spss python excel prism defaults quantile type 6 type 7 zero differences normal approximation asymptotic profile delta method error term two-way repeated measures",
  },
  {
    id: "interaction",
    title: "Significant in one group, not in the other: does the effect differ?",
    summary: "Only the interaction answers it: the difference between the two effects, with its CI. Two separate tests do not.",
    body: [
      "Say a drug lowers a marker in WT mice (P = 0.01) but not significantly in KO mice (P "
        + "= 0.20). That does not show that the drug works differently in KO: the two effects "
        + "may be almost the same size, one just measured less precisely.",
      "To answer the question, test the difference between the two effects: (drug − vehicle "
        + "in KO) − (drug − vehicle in WT). This is the interaction in a two-way ANOVA. OpenDose "
        + "reports it with its 95% CI and P value, and draws the interaction plot, where lines "
        + "that are not parallel show an interaction.",
      "If the interaction's CI is wide, the honest conclusion is that the experiment cannot "
        + "tell whether the effects differ. This mistake is common: one review found it in as "
        + "many neuroscience papers as the correct test.",
    ],
    sources: [SRC.gelmanStern2006, SRC.nieuwenhuis2011, SRC.hbsTwoWay],
    keywords: "interaction difference of differences two-way anova genotype treatment wt ko  evidence"
      + "effect differs between groups separate t tests gelman stern nieuwenhuis",
  },
  {
    id: "limits",
    title: "Limits: how much data OpenDose handles",
    summary: "Tested with 500,000 rows in a table and in its graph, and 50 data sets; beyond that it slows but keeps working.",
    body: [
      "Tested sizes: a table of 500,000 pasted rows with its graph, a t test on 2 × 500,000 "
        + "values, a linear regression on 500,000 points, and 50 data sets in one table. Beyond "
        + "that nothing is cut off, it only gets slower: your browser's memory is the limit.",
      "Above 5,000 points a graph draws its points with WebGL. In an SVG or PDF export those "
        + "points are then one embedded image (axes and text stay vector), and box and violin "
        + "plots show outliers instead of every point.",
      "Some exact tests switch to approximations with many values; each result says which P "
        + "value it reports. Autosave has no size limit of its own. In a browser that only "
        + "offers localStorage (about 5 MB), a larger project is not autosaved, so save the "
        + "project file.",
    ],
    // Read 2026-10-09: WebGL traces draw 100,000 to a million points.
    sources: [{ label: "Plotly: WebGL vs SVG in JavaScript", url: "https://plotly.com/javascript/webgl-vs-svg/" }],
    keywords: "large data big table rows points limit slow performance webgl memory autosave size 100000 500000 rank tests fisher indexeddb scrolling",
  },
  {
    id: "dose-series",
    title: "Planning a dose series",
    summary: "Before an IC50 assay: put the concentrations around the expected IC50 with both plateaus covered, and check the expected CI.",
    body: [
      "The IC50 sits on the steep part of the curve, but its CI also depends on knowing the "
        + "plateaus. A fit that has to guess the top or the bottom can put the IC50 almost "
        + "anywhere. Plan at least two concentrations beyond each bend, where the curve leaves "
        + "its plateau (Sebaugh 2011). For a slope of 1 the bends lie about 0.67 log units "
        + "either side of the IC50.",
      "Plan an experiment… shows the expected 95% CI of the IC50 for a planned series, and "
        + "can check it by fitting simulated experiments. It needs your guess of the IC50, Hill "
        + "slope, plateaus and scatter of one well, so try a few values.",
      "Change one thing at a time (range, spacing or replicates) and watch the expected CI. "
        + "Never give the vehicle a made-up concentration to put it on the log axis.",
    ],
    sources: [SRC.sebaugh2011, SRC.sebaughMcCray2003],
    keywords: "ic50 ec50 dose range concentrations dilution series half-log plateau bend point planning assay design information matrix assumptions flag",
  },
];

export const EXPLAINER_ALIASES: Record<string, string> = { superplots: "replicates" };

export function explainer(id: string): Explainer | undefined {
  const key = EXPLAINER_ALIASES[id] ?? id;
  return EXPLAINERS.find((e) => e.id === key);
}

/** Help panel search: every word must match the title, summary, body or
 *  keywords; titles rank first. */
export function searchExplainers(query: string): Explainer[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return EXPLAINERS;
  const hay = (e: Explainer) =>
    `${e.title} ${e.summary} ${e.body.join(" ")} ${e.keywords}`.toLowerCase();
  return EXPLAINERS
    .filter((e) => words.every((w) => hay(e).includes(w)))
    .sort((a, b) => Number(words.some((w) => b.title.toLowerCase().includes(w)))
      - Number(words.some((w) => a.title.toLowerCase().includes(w))));
}
