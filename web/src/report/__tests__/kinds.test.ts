// The result kinds merged after P-66 in the statistics table (P-66) and
// "What this means" (P-69): relative potency, comparing two global
// models, a precision study, competing risks, parametric survival,
// meta-analysis, smoothing, uncertainty carried through Normalize, custom
// and repeated-measures interaction contrasts, and bootstrap CIs. Native
// engine results from kinds-fixtures.py (the engine tests' published
// examples: S. alba, the vmkmki inhibition data, tidycmprsk's trial,
// ovarian, the BCG trials, cars). Every row's numbers equal the results
// sheet's (formatSig of the engine's value); every sentence is pinned.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { meaningOf } from "../meaning.ts";
import { statsRows, STATS_KINDS, type StatsRow } from "../statsTable.ts";
import { analysisPy, analysisR, scriptCoverage } from "../scripts.ts";
import { resultSentences } from "../sentences.ts";
import { SRC } from "../../guide/sources.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
const FX = JSON.parse(readFileSync(new URL("./kinds-fixtures.json", import.meta.url), "utf8")) as
  Record<string, { payload: any; result: any }>;
const FORBIDDEN = /\bprove[sd]?\b|\b(is|was|were|are|shows?|showed|found) no (difference|effect|association)\b|\btrend\b|—/i;
const clone = (v: unknown) => JSON.parse(JSON.stringify(v));
const rows = (k: string, result: unknown = FX[k].result): StatsRow[] => statsRows({ sheet: k, data: "Data", analysisId: "x",
  analysisLabel: "Analysis", panels: [], result }, { style: "graphpad" });
const pick = (r: StatsRow, keys: (keyof StatsRow)[]) => Object.fromEntries(keys.map((k) => [k, r[k]]));
const mean = (result: unknown) => {
  const m = meaningOf({ analysisId: "x", result, style: "graphpad" });
  assert.ok(m, "a meaning");
  assert.doesNotMatch(m.sentence, FORBIDDEN);
  return m;
};
const cites = (m: { sources: { url: string }[] }, ...s: { url: string }[]) =>
  s.forEach((x) => assert.ok(m.sources.some((y) => y.url === x.url), `cites ${x.url}`));

test("every new kind has a statistics-table mapper", () => {
  for (const k of ["relative_potency", "compare_global_fits", "precision_study", "competing_risks",
    "parametric_survival", "meta_analysis"]) assert.ok(STATS_KINDS.includes(k), k);
});

test("relative potency: the parallelism F test and the Fieller CI of the potency ratio", () => {
  const [f, pot] = rows("relative_potency");
  assert.deepEqual(pick(f, ["comparison", "statistic", "value", "df", "p", "pExact"]), {
    comparison: "Glyphosate vs. Bentazone: parallel curves", statistic: "F", value: "2.747", df: "3, 60",
    p: "0.05066", pExact: "0.05066" });
  assert.deepEqual(pick(pot, ["estimate", "estimateValue", "ciLevel", "ciLower", "ciUpper", "note"]), {
    estimate: "Relative potency (EC50 of Bentazone / EC50 of Glyphosate)", estimateValue: "0.4254", ciLevel: "95%",
    ciLower: "0.3497", ciUpper: "0.5161", note: "Fieller (correlated estimates, parallel model)" });
  const m = mean(FX.relative_potency.result);
  assert.equal(m.sentence, "Glyphosate is 0.4254 times as potent as Bentazone (the EC50 of Bentazone divided by the EC50 "
    + "of Glyphosate; 95% Fieller CI 0.3497 to 0.5161); the data do not show that the curves differ in shape "
    + "(F test of parallelism P = 0.0507).");
  assert.match(m.misreading!, /a parallelism P above 0\.05 does not prove they are/);
  cites(m, SRC.fieller1954, SRC.ritz2015, SRC.amrhein2019);
  const r = clone(FX.relative_potency.result);
  r.f_test.p = 0.003;
  assert.match(mean(r).sentence, /; but the curves are not parallel \(F test P = 0\.0030\), so one ratio does not describe every response level\.$/);
});

test("two global models: F test and AICc", () => {
  const [row] = rows("compare_global_fits");
  assert.deepEqual(pick(row, ["comparison", "n", "statistic", "value", "df", "p", "pExact", "note"]), {
    comparison: "Competitive inhibition vs. Mixed model inhibition", n: "72 points", statistic: "F", value: "218.3",
    df: "1, 68", p: "< 0.0001", pExact: "6.553e-23", note: "AICc difference -101.2; AICc prefers Mixed model inhibition" });
  assert.equal(mean(FX.compare_global_fits.result).sentence, "Mixed model inhibition fits better than Competitive inhibition "
    + "(F(1, 68) = 218.3, P < 0.0001): a reduction in scatter this large would be unusual if the simpler model were right. "
    + "AICc also prefers Mixed model inhibition (difference −101.2).");
  const r = clone(FX.compare_global_fits.result);
  r.f_test.p = 0.2;
  assert.match(mean(r).sentence, /^The data do not show that Mixed model inhibition fits better than Competitive inhibition \(F\(1, 68\) = 218\.3, P = 0\.2000\), so the simpler model is kept\./);
  // not nested: AICc alone, no F row
  const nn = { ...clone(FX.compare_global_fits.result), f_test: null };
  assert.equal(rows("compare_global_fits", nn)[0].test, "AICc (global models, not nested)");
  assert.match(mean(nn).sentence, /^AICc prefers Mixed model inhibition \(difference −101\.2; probability 1 that it is the better of the two\); the models are not nested, so there is no F test\.$/);
});

test("the Compare fits sheet: the potency and the model comparison it wraps read the same", () => {
  // as sheets/xy/relativePotency.ts and compareFits.ts store them
  const pot = { analysis: "compare_fits", mode: "potency", rows: [], potency: FX.relative_potency.result, datasets: [] };
  assert.deepEqual(rows("relative_potency", pot).map((r) => r.estimateValue || r.value),
    rows("relative_potency").map((r) => r.estimateValue || r.value));
  assert.equal(mean(pot).sentence, mean(FX.relative_potency.result).sentence);
  const g = FX.compare_global_fits.result;
  const row = (name: string) => ({ name, n: g.n_points,
    f: { F: g.f_test.F, dfn: g.f_test.dfn, dfd: g.f_test.dfd, p: g.f_test.p, simpler: g.f_test.simpler_model },
    aicc: { aicc1: g.aicc.aicc_1, aicc2: g.aicc.aicc_2, delta: g.aicc.delta, probability1: g.aicc.probability_1,
      probability2: g.aicc.probability_2, prefer: g.aicc.prefer } });
  const glob = { analysis: "compare_fits", mode: "models", global: true, labels: ["Competitive inhibition", "Mixed model inhibition"],
    rows: [row("All data sets (one global fit per model)")], datasets: [] };
  assert.deepEqual(rows("compare_global_fits", glob), rows("compare_global_fits").map((r) => ({ ...r })));
  assert.equal(mean(glob).sentence, mean(g).sentence);
  // one comparison per data set
  const per = { ...glob, global: false, rows: [row("0"), row("6.25")] };
  assert.deepEqual(rows("compare_global_fits", per).map((r) => [r.test, r.comparison, r.value]), [
    ["extra sum-of-squares F test", "0: Competitive inhibition vs. Mixed model inhibition", "218.3"],
    ["extra sum-of-squares F test", "6.25: Competitive inhibition vs. Mixed model inhibition", "218.3"]]);
  assert.match(mean(per).sentence, /^For 0 \(first data set shown\): Mixed model inhibition fits better than Competitive inhibition/);
  // comparing one parameter is not tabulated yet, and says so
  const par = { analysis: "compare_fits", mode: "parameter", rows: [], datasets: [] };
  assert.match(rows("x", par)[0].note, /^Not tabulated: no statistics-table mapper for this comparison \(compare_fits, parameter\)/);
});

test("precision study: CVs and recovery with their CIs, no P", () => {
  const rs = rows("precision_study");
  assert.deepEqual(rs.map((r) => [r.estimate, r.estimateValue, r.ciLower, r.ciUpper, r.p]), [
    ["Repeatability CV (%)", "1.665", "1.24", "2.534", ""],
    ["Between-run CV (%)", "3.009", "0", "4.943", ""],
    ["Total (within-laboratory) CV (%)", "3.439", "2.106", "9.053", ""],
    ["Recovery (%)", "103.1", "97.97", "108.1", ""],
  ]);
  assert.equal(rs[3].note, "accepted (limits ±15% recovery, 15% CV)");
  const m = mean(FX.precision_study.result);
  assert.equal(m.sentence, "For QC mid, the repeatability CV is 1.665% (95% CI 1.24 to 2.534) and the within-laboratory "
    + "(total) CV is 3.439% (95% CI 2.106 to 9.053), from 20 values in 4 runs; recovery is 103.1% of the nominal 50 "
    + "(95% CI 97.97 to 108.1), within the acceptance limits.");
  cites(m, SRC.blandAltman1996);
});

test("competing risks: Gray's test per cause; P above 0.05 is not 'no difference'", () => {
  assert.deepEqual(rows("competing_risks").map((r) => [r.comparison, r.statistic, r.value, r.df, r.p]), [
    ["Cause 1: Drug A vs. Drug B", "χ²", "1.988", "1", "0.1585"],
    ["Cause 2: Drug A vs. Drug B", "χ²", "0.08857", "1", "0.766"],
  ]);
  const m = mean(FX.competing_risks.result);
  assert.equal(m.sentence, "The data do not show that the cumulative incidence of any cause differs between Drug A and "
    + "Drug B (Gray's test: cause 1 P = 0.1585, cause 2 P = 0.7660).");
  assert.match(m.misreading!, /^1 − Kaplan-Meier as the risk of one cause/);
  cites(m, SRC.gray1988, SRC.amrhein2019);
  const r = clone(FX.competing_risks.result);
  r.causes[0].gray.p = 0.01;
  assert.match(mean(r).sentence, /^The cumulative incidence of cause 1 differs between Drug A and Drug B: a difference this large would be unusual/);
});

test("parametric survival: likelihood-ratio test and the time ratio", () => {
  const [lr, tr] = rows("parametric_survival");
  assert.deepEqual(pick(lr, ["test", "comparison", "statistic", "value", "df", "p"]), {
    test: "parametric survival regression (Weibull AFT)", comparison: "Among all groups (likelihood ratio)",
    statistic: "χ²", value: "1.18", df: "1", p: "0.2775" });
  assert.deepEqual(pick(tr, ["comparison", "estimate", "estimateValue", "ciLower", "ciUpper", "p"]), {
    comparison: "rx 2 vs. rx 1", estimate: "Time ratio (acceleration factor)", estimateValue: "1.749",
    ciLower: "0.62", ciUpper: "4.936", p: "0.2906" });
  const m = mean(FX.parametric_survival.result);
  assert.equal(m.sentence, "Under the Weibull model, survival times in rx 2 are 1.749 times those in rx 1 (time ratio, "
    + "longer in rx 2; 95% CI 0.62 to 4.936); the data do not show a difference (P = 0.2906), and the CI includes 1.");
  assert.match(m.misreading!, /^a time ratio as a hazard ratio/);
  cites(m, SRC.wei1992);
});

test("meta-analysis: pooled ratio (random and common effect), heterogeneity", () => {
  const rs = rows("meta_analysis");
  assert.deepEqual(rs.map((r) => [r.comparison, r.statistic, r.value, r.p, r.estimateValue, r.ciLower, r.ciUpper]), [
    ["Pooled (random effects, REML)", "z", "-3.974", "< 0.0001", "0.4894", "0.3441", "0.6962"],
    ["Pooled (common effect, inverse variance)", "z", "-10.62", "< 0.0001", "0.6503", "0.6007", "0.704"],
    ["Between studies", "Q", "152.2", "< 0.0001", "", "", ""],
  ]);
  assert.equal(rs[0].note, "τ² = 0.3132, I² = 92.22%");
  const m = mean(FX.meta_analysis.result);
  assert.equal(m.sentence, "Combined over 13 studies, the pooled ratio is 0.4894 (random effects, REML; 95% CI 0.3441 to "
    + "0.6962); a ratio this far from 1 would be unusual (P < 0.0001) if the true ratio were 1; I² = 92.22% of the variation "
    + "between studies is beyond chance, and the true effect of a new study is expected between 0.1342 and 1.785 "
    + "(95% prediction interval).");
  cites(m, SRC.derSimonianLaird1986, SRC.higginsThompson2002, SRC.riley2011);
  // log ratios entered (the app's "Estimates are log ratios") read the same
  const logs = { ...clone(FX.meta_analysis.result), scale: "log_ratio" };
  assert.equal(mean(logs).sentence, m.sentence);
  assert.equal(rows("meta_analysis", logs)[0].estimateValue, "0.4894");
  // differences stay on their own scale
  const diff = { ...clone(FX.meta_analysis.result), scale: "difference" };
  assert.match(mean(diff).sentence, /the pooled estimate is −0\.7145 \(random effects, REML; 95% CI −1\.067 to −0\.3622\); a pooled effect this far from 0 would be unusual \(P < 0\.0001\) if the true effect were 0;/);
});

test("results sentences of competing risks, parametric survival and meta-analysis, in the three styles", () => {
  const say = (k: string, style: "graphpad" | "apa" | "nejm", result: unknown = FX[k].result) =>
    resultSentences(result, { style });
  const gray = "Gray's test of the cumulative incidence (Drug A vs. Drug B; two-sided, one test per cause, "
    + "not adjusted for the number of causes): ";
  assert.deepEqual(say("competing_risks", "graphpad"), [`${gray}cause 1, chi-square = 1.988, df = 1, P = 0.1585; `
    + "cause 2, chi-square = 0.08857, df = 1, P = 0.7660."]);
  assert.deepEqual(say("competing_risks", "apa"), [`${gray}cause 1, χ²(1) = 1.99, p = .159; cause 2, χ²(1) = 0.09, p = .766.`]);
  assert.deepEqual(say("competing_risks", "nejm"), [`${gray}cause 1, P=0.16; cause 2, P=0.77.`]);

  const aft = "Weibull accelerated failure time regression (26 subjects, 12 events; two-sided tests): ";
  assert.deepEqual(say("parametric_survival", "graphpad"), [`${aft}likelihood-ratio test, chi-square = 1.18, df = 1, `
    + "P = 0.2775; time ratio (rx 2 vs. rx 1) 1.749 (95% CI 0.62 to 4.936), P = 0.2906."]);
  assert.deepEqual(say("parametric_survival", "apa"), [`${aft}likelihood-ratio χ²(1) = 1.18, p = .277; `
    + "time ratio (rx 2 vs. rx 1) = 1.75, 95% CI [0.62, 4.94], p = .291."]);
  assert.deepEqual(say("parametric_survival", "nejm"), [`${aft}P=0.28 by the likelihood-ratio test; `
    + "time ratio (rx 2 vs. rx 1), 1.75 (95% CI, 0.62 to 4.94; P=0.29)."]);

  const reml = "Random-effects meta-analysis (REML; two-sided test) of 13 studies: ";
  assert.deepEqual(say("meta_analysis", "graphpad"), [`${reml}pooled ratio 0.4894 (95% CI 0.3441 to 0.6962), `
    + "z = −3.974, P < 0.0001; heterogeneity Cochran's Q = 152.2, df = 12, P < 0.0001, I² = 92.22%; "
    + "95% prediction interval 0.1342 to 1.785."]);
  assert.deepEqual(say("meta_analysis", "apa"), [`${reml}pooled ratio = 0.49, 95% CI [0.34, 0.70], z = −3.97, `
    + "p < .001; heterogeneity Q(12) = 152.23, p < .001, I² = 92.22%; 95% prediction interval 0.13 to 1.78."]);
  assert.deepEqual(say("meta_analysis", "nejm"), [`${reml}pooled ratio, 0.49 (95% CI, 0.34 to 0.70; P<0.001); `
    + "heterogeneity I² = 92.22%; 95% prediction interval 0.13 to 1.78."]);
  // differences stay on their own scale; a common-effect-only result says so
  const diff = { ...clone(FX.meta_analysis.result), scale: "difference" };
  assert.match(say("meta_analysis", "graphpad", diff)[0], /: pooled estimate −0\.7145 \(95% CI −1\.067 to −0\.3622\), z = −3\.974,/);
  const common = { ...clone(FX.meta_analysis.result), random: undefined };
  assert.match(say("meta_analysis", "graphpad", common)[0],
    /^Common-effect \(inverse-variance\) meta-analysis \(two-sided test\) of 13 studies: pooled ratio 0\.6503 \(95% CI 0\.6007 to 0\.704\), z = −10\.62, P < 0\.0001; heterogeneity Cochran's Q = 152\.2, df = 12, P < 0\.0001, I² = 92\.22%\.$/);
  for (const k of ["competing_risks", "parametric_survival", "meta_analysis"]) {
    for (const st of ["graphpad", "apa", "nejm"] as const) assert.doesNotMatch(say(k, st)[0], FORBIDDEN, `${k} ${st}`);
  }
});

test("smoothing: descriptive in the table; the meaning says it has no model CI", () => {
  for (const k of ["smooth_spline", "smooth_lowess", "curve_ops"]) {
    assert.equal(rows(k)[0].note, "Descriptive analysis or data manipulation: no test or estimate to tabulate.", k);
  }
  assert.equal(mean(FX.smooth_spline.result).sentence, "The curve through Distance is a smoothing spline (natural cubic, "
    + "penalised) with 2.636 effective degrees of freedom chosen by generalized cross-validation: it describes the shape of the data "
    + "and has no parameters, so it gives no model-based confidence interval.");
  assert.equal(mean(FX.smooth_lowess.result).sentence, "The curve through Distance is a LOWESS (locally weighted regression, "
    + "Cleveland 1979) with a span of 0.6667 of the points: it describes the shape of the data and has no parameters, so it gives no "
    + "model-based confidence interval.");
  cites(mean(FX.smooth_lowess.result), SRC.cleveland1979, SRC.cravenWahba1978);
  // the results sheet keeps the engine's fit as `smooth` beside a stub `fit`
  // for the XY graph (sheets/xy/smooth.ts smoothResult): the same sentence
  const raw = FX.smooth_spline.result;
  const sheet = { analysis: "smooth_xy", method: raw.method, no_model_ci: true, datasets: raw.datasets.map((d: any) => ({
    name: d.name, smooth: d.fit, fit: { model: "smooth_xy", label: d.fit.label, params: {}, param_order: [] } })) };
  assert.equal(mean(sheet).sentence, mean(raw).sentence);
  assert.equal(meaningOf({ result: FX.curve_ops.result, style: "graphpad" }), null);
});

test("custom contrasts and RM interaction contrasts follow the kind's own rows", () => {
  const cc = rows("custom_contrasts").filter((r) => r.estimate === "Contrast");
  assert.deepEqual(cc.map((r) => [r.comparison, r.value, r.df, r.p, r.adjustment, r.estimateValue, r.ciLower, r.ciUpper]), [
    ["Drugs vs vehicle: -2 × Vehicle + Drug A + Drug B", "3.446", "15", "0.003601", "none (planned)", "7.771", "2.964", "12.58"],
    ["Drugs vs vehicle: -2 × Vehicle + Drug A + Drug B", "3.446", "15", "0.0126", "Scheffe (2, 15 df)", "7.771", "1.651", "13.89"],
    ["A vs B: Drug A - Drug B", "-1.396", "15", "0.1831", "none (planned)", "-1.834", "-4.635", "0.9667"],
    ["A vs B: Drug A - Drug B", "-1.396", "15", "0.4002", "Scheffe (2, 15 df)", "-1.834", "-5.4", "1.732"],
  ]);
  const ic = rows("rm_contrasts").filter((r) => r.estimate === "Difference of the two effects");
  assert.deepEqual(ic.map((r) => [r.comparison, r.value, r.df, r.p, r.estimateValue, r.ciLower, r.ciUpper]), [
    ["(Drug - Vehicle) in KO minus (Drug - Vehicle) in WT", "2.577", "10", "0.02755", "2.165", "0.2932", "4.037"],
  ]);
  // the interaction contrast is the 2 x 2 interaction test: same P
  assert.equal(rows("rm_contrasts").find((r) => r.comparison === "Interaction")!.p, ic[0].p);
});

test("bootstrap CIs: the table and the meaning say how the CI was made", () => {
  const [ic50] = rows("dose_bootstrap");
  assert.deepEqual(pick(ic50, ["estimate", "estimateValue", "ciLower", "ciUpper", "note"]), {
    estimate: "IC50", estimateValue: "1.040e-7", ciLower: "9.761e-8", ciUpper: "1.131e-7",
    note: "CI by bootstrap (case resampling, 500 resamples, percentile)" });
  const m = mean(FX.dose_bootstrap.result);
  assert.match(m.sentence, /at 1\.040e-7, its IC50 \(95% bootstrap CI 9\.761e-8 to 1\.131e-7; case resampling, 500 resamples\);/);
  cites(m, SRC.efron1987);
  // an asymptotic fit keeps its wording
  const a = clone(FX.dose_bootstrap.result);
  a.datasets[0].fit.ci_method = "asymptotic";
  assert.match(mean(a).sentence, /its IC50 \(95% CI 9\.761e-8 to 1\.131e-7\);/);
  assert.equal(rows("dose_bootstrap", a)[0].note, "");
});

test("uncertainty carried through Normalize: what the SDs are, and are not", () => {
  const r = { analysis: "normalize", datasets: [], propagation: {
    method: "first-order (delta method) propagation, GUM (JCGM 100:2008) section 5.1, over the individual replicate values",
    warning: "Propagated SDs and SEs describe each derived value; they are not replicates. Do not enter them, or the derived values, into a t test or ANOVA as independent replicates: the baseline's error is shared by every value. Analyse the raw values with the control (blank) as a block instead.",
    datasets: [] } };
  const m = mean(r);
  assert.equal(m.sentence, "Each normalised value carries an SD and SE propagated from the scatter of its own replicates and "
    + "of the reference values (first-order (delta method) propagation, GUM (JCGM 100:2008) section 5.1, over the "
    + "individual replicate values).");
  assert.match(m.misreading!, /^the propagated SDs as replicates\. They describe each derived value/);
  cites(m, SRC.gum2008, SRC.curtis2018);
  assert.equal(meaningOf({ result: { analysis: "normalize", datasets: [] }, style: "graphpad" }), null);
});

test("GLMM (P-129): Wald χ² per term, then each odds ratio; the meaning says within the same herd", () => {
  const r = FX.glmm.result;
  const [term, p2] = rows("glmm");
  assert.deepEqual(pick(term, ["comparison", "n", "statistic", "value", "df", "p"]), {
    comparison: "period", n: "56 rows; 15 herd groups", statistic: "Wald χ²", value: "24.95", df: "3", p: "< 0.0001" });
  assert.match(term.test, /^binomial \(logit\) generalized linear mixed model \(maximum likelihood, Laplace; /);
  assert.deepEqual(pick(p2, ["comparison", "statistic", "value", "p", "estimate", "estimateValue", "ciLower", "ciUpper"]), {
    comparison: "period: 2", statistic: "z", value: "-3.236", p: "0.001212", estimate: "Odds ratio",
    estimateValue: "0.3707", ciLower: "0.2032", ciUpper: "0.6762" });
  assert.equal(rows("glmm").length, 4);
  const m = mean(r);
  assert.equal(m.sentence, "Period 2 multiplied the odds of incidence (out of size) by 0.3707 compared with period 1 "
    + "within the same herd (odds ratio, 95% CI 0.2032 to 0.6762); a ratio this far from 1 would be unusual "
    + "(P = 0.0012) if period had no effect.");
  assert.match(m.misreading!, /averaged over herd groups the odds ratio is closer to 1/);
  cites(m, SRC.bolker2009, SRC.wartonHui2011);
  const b = clone(r);
  b.boundary = true;
  assert.match(mean(b).sentence, /; the herd variance was estimated at zero \(a boundary fit\), so this is the ordinary binomial regression's estimate;/);
  const nc = clone(r);
  nc.converged = false;
  assert.match(mean(nc).sentence, /^The model did not converge \(.*\), so its estimates should not be reported/);
});

test("factorial ANOVA (P-130): one F per term with partial η², Tukey on a factor, contrasts; the highest interaction first", () => {
  // engine/tests/reference/nway_anova.py: statsmodels ols + anova_lm(typ = 3), sum-to-zero coding, 2 × 2 × 2 × 3
  const r = FX.nway_anova.result;
  const all = rows("nway_anova");
  assert.ok(STATS_KINDS.includes("nway_anova"));
  assert.equal(all.length, 15 + 3 + 2);
  const by = (c: string) => all.find((x) => x.comparison === c)!;
  assert.deepEqual(pick(by("Genotype"), ["statistic", "value", "df", "p", "adjustment", "effect", "effectValue", "n"]), {
    statistic: "F", value: "115.4", df: "1, 48", p: "< 0.0001", adjustment: "not adjusted (one test per term)",
    effect: "Partial η²", effectValue: "0.7062", n: "total 72" });
  assert.deepEqual(pick(by("Genotype × Diet"), ["value", "df", "pExact"]), { value: "4.982", df: "1, 48", pExact: "0.03032" });
  assert.deepEqual(pick(by("Sex × Genotype × Diet × Dose"), ["value", "df", "pExact"]), { value: "0.2758", df: "2, 48", pExact: "0.7602" });
  assert.match(all[0].test, /^4-way factorial ANOVA \(2 × 2 × 2 × 3; sum-to-zero coding, Type III sums of squares\)/);
  const tk = by("Dose: 0 vs. 1");
  assert.deepEqual(pick(tk, ["statistic", "estimate", "estimateValue", "pExact", "adjustment"]), {
    statistic: "q", estimate: "Difference", estimateValue: "-0.6321", pExact: "0.1535", adjustment: "Tukey" });
  const [planned, posthoc] = all.slice(-2);
  assert.match(planned.test, /custom contrast \(planned\)/);
  assert.deepEqual(pick(planned, ["value", "estimateValue", "df"]), { value: "5.425", estimateValue: "3.635", df: "48" });
  assert.match(posthoc.adjustment, /^Scheffe/);
  const m = mean(r);
  assert.equal(m.sentence, "The effect of Diet depended on Genotype (Genotype × Diet interaction P = 0.0303), so describe the "
    + "effect of Diet at each level of Genotype rather than averaged over it. With 15 tests in one table, about one term "
    + "in 20 with no real effect reaches P < 0.05 by chance.");
  assert.match(m.test!, /^4-way factorial ANOVA: splits the variation into 4 factors and every interaction among them \(15 terms/);
  cites(m, SRC.osbFactorial, SRC.greenland2016);
  const none = clone(r);
  none.anova.forEach((t: any) => { if (t.term.includes(" × ")) t.p = 0.5; });
  assert.match(mean(none).sentence, /^The data do not show that any factor's effect depends on another \(smallest interaction .*, P = 0\.5000\); averaged over the others, the main effects are Sex P < 0\.0001, Genotype P < 0\.0001, Diet P < 0\.0001 and Dose P < 0\.0001\.$/);
  const flat = clone(r);
  flat.anova.forEach((t: any) => { t.F = null; t.p = null; });
  assert.equal(meaningOf({ analysisId: "x", result: flat, style: "graphpad" }), null);
  assert.equal(rows("nway_anova", flat).filter((x) => x.statistic === "F").length, 0);
  // script export: the oracle's own calls
  const table = { type: "multivariable", x: [], xTitle: "", rowTitles: [], datasets: [], subcolumnFormat: "replicates" } as any;
  const entry = [{ sheet: "nway", analysisId: "mv_nway_anova", result: r, options: {}, table, dataName: "t", csv: "data/t.long.csv" }];
  const meta = { title: "t", app: "OpenDose", date: "2026-12-13T00:00:00.000Z" };
  assert.deepEqual(scriptCoverage(entry).run, ["nway"]);
  const py = analysisPy(entry, meta);
  assert.match(py, /smf\.ols\("Q\(\\"Weight\\"\) ~ C\(Q\(\\"Sex\\"\), Sum\) \* C\(Q\(\\"Genotype\\"\), Sum\) \* C\(Q\(\\"Diet\\"\), Sum\) \* C\(Q\(\\"Dose\\"\), Sum\)", data=m\)/);
  assert.match(py, /anova_lm\(fit, typ=3\)/);
  const rs = analysisR(entry, meta);
  assert.match(rs, /fit <- lm\(`Weight` ~ `Sex` \* `Genotype` \* `Diet` \* `Dose`, data = d, contrasts = list\(`Sex` = contr\.sum, `Genotype` = contr\.sum, `Diet` = contr\.sum, `Dose` = contr\.sum\)\)/);
  assert.match(rs, /print\(car::Anova\(fit, type = 3\)\)/);
});

test("script export: no pretend call for the kinds without one; each says why and names the closest R call", () => {
  const table = { type: "xy", x: [], xTitle: "", rowTitles: [], datasets: [], subcolumnFormat: "replicates" } as any;
  const entries = ["relative_potency", "compare_global_fits", "precision_study", "competing_risks", "parametric_survival",
    "meta_analysis", "smooth_spline", "curve_ops", "glmm"].map((k) => ({ sheet: k, analysisId: "x", result: FX[k].result,
    options: {}, table, dataName: "t", csv: "data/t.long.csv" }));
  assert.deepEqual(scriptCoverage(entries).run, []);
  const meta = { title: "t", app: "OpenDose", date: "2026-11-24T00:00:00.000Z" };
  const py = analysisPy(entries, meta);
  assert.match(py, /# Cumulative incidence with Gray's test: SciPy and statsmodels have no such call/);
  assert.match(py, /# statsmodels\.stats\.meta_analysis\.combine_effects pools the same estimates, but its random-effects tau² is DerSimonian-Laird or Paule-Mandel, not REML; not run here\./);
  assert.doesNotMatch(py, /No standard call is written for this analysis/);
  assert.match(py, /# statsmodels has no maximum-likelihood GLMM: its BinomialBayesMixedGLM and PoissonBayesMixedGLM are variational Bayes fits/);
  const r = analysisR(entries, meta);
  assert.match(r, /# Closest call: cmprsk::cuminc\(ftime, fstatus, group\)/);
  assert.match(r, /# Closest call: lme4::glmer\(cbind\(positives, counted - positives\) ~ factors \+ \(1 \| group\), family = binomial/);
  assert.match(r, /# Closest call: survival::survreg\(Surv\(time, event\) ~ group, dist = "weibull"\)/);
});
