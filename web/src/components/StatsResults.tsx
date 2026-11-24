import type { ReactNode } from "react";
import { formatSig } from "../types";
import { GRAPH_FREQUENCY, GRAPH_RESIDUAL_QQ } from "../project/builtin";
import { pLabel, tableP, tableStars } from "../report/pformat";
import { adjustedHeader, familyOf, hasUnadjusted } from "../report/family";
import { FIELLER_SOURCE, ratioText } from "../report/ratioToControl";
import FamilyLine from "../sheets/common/FamilyLine";
import EquivalenceResults from "../sheets/common/EquivalenceResults";
import ResidualsSection from "../sheets/column/residualsPanel";
import { LogAnovaRatios, LogTTest } from "../sheets/column/logScaleResults";
import { onLogScale } from "../sheets/column/logScale";
import { oneTailedAlternative } from "../sheets/column/tails";
import { FrequencyResults } from "../sheets/column/frequencyPanel";
import { MixedRmOneWay, RmComparisons } from "../sheets/column/rmPosthocResults";
import { rmComparisonsOf } from "../sheets/column/rmPosthoc";
import SphericityTable from "../sheets/common/SphericityTable";
import { OrderedTrendResults } from "../sheets/column/OrderedTrend";
import CochranQ from "../sheets/column/CochranQ";
import { RmCorrResults } from "../sheets/column/RmCorr";
import { CorrelationComparison } from "../sheets/column/CompareCorr";
import { CustomContrastsTable } from "../sheets/common/CustomContrasts";
import { statLabel } from "../project/units";

interface Props {
  result: Record<string, unknown> | null;
  /** The column analysis' options (which one-sided P to show, ...). */
  options?: { corrTails?: "two" | "greater" | "less"; ttestTails?: "two" | "greater" | "less" };
  /** The table's Y unit (P-81): on the rows in Y units (project/units.ts). */
  yUnit?: string;
  /** "Make graph" beside a figure that can be a graph sheet (P-70): the
   *  residual QQ plot and the frequency histogram, by graph kind. */
  makeGraph?: (kind: string) => ReactNode;
}

type Row = [string, string];

// P values and asterisks follow the project's P-value style
// (Preferences -> Reporting; src/report/pformat.ts).
const fmtP = tableP;
const stars = tableStars;

function fmtCI(ci: unknown): string {
  if (!Array.isArray(ci) || ci.length !== 2) return "n/a";
  return `${formatSig(ci[0] as number)} to ${formatSig(ci[1] as number)}`;
}

/** "exact" / "approximate" (the engine's p_method), for P value labels. */
function pKind(method: unknown): string {
  return method === "exact" || method === "approximate" ? `, ${method}` : "";
}

/** A CI whose confidence level is set by the data (rank-based CIs). */
function fmtAchievedCI(ci: unknown, level: unknown): string {
  const lvl = typeof level === "number" ? ` (actual confidence ${formatSig(100 * level, 4)}%)` : "";
  return `${fmtCI(ci)}${lvl}`;
}

/** The ratio to control rows of an unpaired t test (report/ratioToControl.ts). */
function ratioRows(r: any): Row[] {
  if (!r) return [];
  const t = ratioText(r, String(r.denominator ?? "A"));
  if (!t) return [];
  const level = typeof r.ci_level === "number" ? Math.round(r.ci_level * 100) : 95;
  return [[`Ratio ${r.numerator ?? "B"}/${r.denominator ?? "A"}`, t.value],
    [`${level}% CI of ratio (Fieller)`, t.ci]];
}

/** Each Dunnett comparison's mean over the control mean, with
 *  simultaneous Fieller intervals (engine anova._dunnett_ratios). */
function DunnettRatios({ mc }: { mc: any }) {
  const rows = (mc.comparisons as any[]).filter((c) => c.ratio && typeof c.ratio.value === "number");
  if (mc.method !== "dunnett" || !rows.length) return null;
  const control = String(rows[0].ratio.denominator ?? "the control");
  return (
    <>
      <h4>Ratio to control</h4>
      <table className="results-table ratio-table">
        <thead>
          <tr><th>Comparison</th><th>Ratio</th><th>% of {control}</th><th>95% CI (Fieller, simultaneous)</th></tr>
        </thead>
        <tbody>
          {rows.map((c, i) => {
            const t = ratioText(c.ratio, control);
            return (
              <tr key={i}>
                <th scope="row">{c.pair}</th>
                <td>{t?.ratio}</td>
                <td>{t?.percent}</td>
                <td>{t?.ci}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="model-line">
        Each group&apos;s mean divided by the control&apos;s, with confidence intervals that
        hold for the family of comparisons together (Dunnett&apos;s critical value in
        Fieller&apos;s formula, the plug-in method of Dilba, Bretz &amp; Guiard 2006, J Stat
        Plan Inference 136:2640; {FIELLER_SOURCE}).
      </p>
    </>
  );
}

function KV({ title, rows }: { title?: string; rows: Row[] }) {
  return (
    <table className="results-table goodness">
      {title && <thead><tr><th colSpan={2} scope="colgroup">{title}</th></tr></thead>}
      <tbody>
        {rows.map(([k, v]) => (
          <tr key={k}><th scope="row">{k}</th><td>{v}</td></tr>
        ))}
      </tbody>
    </table>
  );
}

/* eslint-disable @typescript-eslint/no-explicit-any */

/** Rows of normality test results (suffix: " (logarithms)" for the
 *  lognormality tests). */
function normalityRows(tests: Record<string, any> | null | undefined, suffix = ""): Row[] {
  return Object.entries(tests ?? {}).map(([key, v]: [string, any]) => {
    const label = ({
      shapiro_wilk: "Shapiro-Wilk",
      dagostino_pearson: "D'Agostino-Pearson",
      anderson_darling: "Anderson-Darling",
      kolmogorov_smirnov: "Kolmogorov-Smirnov",
    }[key] ?? key) + suffix;
    if (v?.error) return [label, String(v.error)];
    const pText = v.p == null && v.p_summary ? v.p_summary.replace("P>", "P > ")
      : `${pLabel(v.p)}`;
    const stat = key === "kolmogorov_smirnov" && v.KS != null
      ? `KS distance = ${formatSig(v.KS)}, ` : "";
    return [label,
      `${stat}${pText}, ${v.passed_alpha_05 ? "passed" : "failed"} (α=0.05)`];
  });
}

/** Rows with the Y unit on the statistics in Y units (P-81). */
const unitRows = (rows: Row[], yUnit: string | undefined): Row[] => (yUnit?.trim()
  ? rows.map(([k, v]) => [statLabel(k, yUnit), v]) : rows);

function ColumnStats({ result, yUnit }: { result: any; yUnit?: string }) {
  return (
    <>
      {result.datasets.map((ds: any, i: number) => {
        const d = ds.descriptive;
        const rows: Row[] = [
          ["n", String(d.n)],
          ["Minimum", formatSig(d.minimum)],
          [`25% percentile${d.percentile_method === "prism" ? " (rank (n + 1)p)" : ""}`,
            formatSig(d.percentile25)],
          ["Median", formatSig(d.median)],
          [`75% percentile${d.percentile_method === "prism" ? " (rank (n + 1)p)" : ""}`,
            formatSig(d.percentile75)],
          ["Maximum", formatSig(d.maximum)],
          ["Mean", formatSig(d.mean)],
          ["SD", formatSig(d.sd)],
          ["SEM", formatSig(d.sem)],
          ["95% CI of mean", fmtCI(d.ci_mean)],
          ["CV", d.cv_percent != null ? `${formatSig(d.cv_percent)}%` : "n/a"],
          ["Geometric mean", formatSig(d.geometric_mean)],
          ["Skewness", formatSig(d.skewness)],
          ["Kurtosis", formatSig(d.kurtosis)],
          ["Sum", formatSig(d.sum)],
        ];
        const norm: Row[] = normalityRows(ds.normality);
        const logn = ds.lognormality;
        const lognRows: Row[] = !logn ? [] : [
          ...(logn.tests ? normalityRows(logn.tests, " (logarithms)")
            : [["Lognormality tests", `not run: ${logn.not_run ?? "no test applies"}`] as Row]),
          logn.comparison?.error
            ? ["Normal vs lognormal likelihood", `not computed: ${logn.comparison.error}`]
            : ["Normal vs lognormal likelihood",
              `normal ${formatSig(100 * logn.comparison.p_normal, 3)}%, `
              + `lognormal ${formatSig(100 * logn.comparison.p_lognormal, 3)}%`],
        ];
        const extra: Row[] = [];
        if (ds.one_sample_t) {
          const t = ds.one_sample_t;
          extra.push(
            ["One-sample t vs " + formatSig(t.hypothetical),
             `t=${formatSig(t.t)}, df=${t.df}, P=${fmtP(t.p_two_tailed)} ${stars(t.p_two_tailed)}`],
            ["Discrepancy (95% CI)",
             `${formatSig(t.discrepancy)} (${fmtCI(t.ci_discrepancy)})`],
          );
          if (ds.wilcoxon) {
            const w = ds.wilcoxon;
            extra.push(["Wilcoxon signed rank",
              `W=${formatSig(w.W)}, P=${fmtP(w.p_two_tailed)}${w.p_method ? ` (${w.p_method})` : ""}`]);
            if (w.sum_positive_ranks !== undefined) {
              extra.push(["Sum of positive, negative ranks",
                `${formatSig(w.sum_positive_ranks)}, ${formatSig(w.sum_negative_ranks)}`]);
            }
            if (w.hodges_lehmann_median !== undefined) {
              extra.push(["Hodges-Lehmann median", formatSig(w.hodges_lehmann_median)],
                ["CI of the median", fmtAchievedCI(w.ci_median, w.ci_actual_level)]);
            }
            if (w.n_zero_differences) {
              extra.push(["Values equal to the hypothetical",
                `${w.n_zero_differences} (${w.zero_method === "pratt" ? "Pratt" : "ignored"})`]);
            }
          }
          const rt = ds.one_sample_ratio_t;
          if (rt?.error) extra.push(["Ratio t test", String(rt.error)]);
          else if (rt) {
            extra.push(["Ratio t test (geometric mean / hypothetical)",
              `${formatSig(rt.ratio)} (95% CI ${fmtCI(rt.ci_ratio)}), t=${formatSig(rt.t)}, df=${rt.df}, P=${fmtP(rt.p_two_tailed)}`]);
          }
        }
        const x = ds.extras;
        const more: Row[] = [];
        if (x) {
          for (const [pct, v] of Object.entries(x.percentiles ?? {})) {
            more.push([`${pct}% percentile`, formatSig(v as number)]);
          }
          more.push(["Interquartile range", formatSig(x.interquartile_range)]);
          if (x.median_ci) {
            more.push(["CI of the median",
              x.median_ci.ci ? fmtAchievedCI(x.median_ci.ci, x.median_ci.actual_level)
                : x.median_ci.note ?? "n/a"]);
          }
          more.push(
            ["Geometric SD factor", formatSig(x.geometric_sd_factor)],
            ["Harmonic mean", `${formatSig(x.harmonic_mean)}${x.ci_harmonic_mean ? ` (95% CI ${fmtCI(x.ci_harmonic_mean)})` : ""}`],
            ["Quadratic mean", `${formatSig(x.quadratic_mean)}${x.ci_quadratic_mean ? ` (95% CI ${fmtCI(x.ci_quadratic_mean)})` : ""}`],
            ["Mode", x.mode != null ? `${formatSig(x.mode)} (${x.mode_count} times${x.n_modes > 1 ? `, ${x.n_modes} modes` : ""})` : "none (no value repeats)"],
          );
          if (x.trim_k !== undefined) {
            more.push([`Trimmed mean (K = ${x.trim_k})`, formatSig(x.trimmed_mean)],
              [`Winsorized mean (K = ${x.trim_k})`, formatSig(x.winsorized_mean)]);
          }
        }
        return (
          <div key={i} className="result-card">
            <h3>{ds.name}</h3>
            <div className="stat-cols">
              <KV title="Descriptive" rows={unitRows(rows, yUnit)} />
              <div>
                <KV title="Normality" rows={norm} />
                {lognRows.length > 0 && <KV title="Lognormality" rows={lognRows} />}
                {extra.length > 0 && <KV title="One-sample tests" rows={unitRows(extra, yUnit)} />}
                {more.length > 0 && <KV title={`More descriptive statistics${x?.percentile_method === "prism" ? " (percentiles: rank (n + 1)p)" : ""}`} rows={unitRows(more, yUnit)} />}
              </div>
            </div>
            {ds.equivalence && (
              <EquivalenceResults block={ds.equivalence} a="mean"
                b={formatSig(ds.one_sample_t?.hypothetical)} />
            )}
          </div>
        );
      })}
    </>
  );
}

type Tails = "two" | "greater" | "less";

/** One-tailed P (and the one-sided 95% bound of t tests) in the direction
 *  the user chose; the two-tailed P stays above it. */
function oneTailedRows(result: any, tails: Tails | undefined): Row[] {
  if (tails !== "greater" && tails !== "less") return [];
  const p = tails === "greater" ? result.p_greater : result.p_less;
  if (typeof p !== "number") return [];
  const [a, b] = result.names ?? ["A", "B"];
  const rows: Row[] = [[`P value (one-tailed${pKind(result.p_method)}; alternative: ${oneTailedAlternative(result, tails)})`,
    `${fmtP(p)} ${stars(p)}`]];
  const ratio = result.test === "ratio_paired_t";
  const bound = ratio ? result[`ci_ratio_${tails}`] : result[`ci_difference_${tails}`];
  if (Array.isArray(bound)) {
    const what = ratio ? `${a}/${b}` : result.test === "paired_t" ? `mean of ${a} − ${b}` : `${a} − ${b}`;
    rows.push(["One-sided 95% confidence bound", tails === "greater"
      ? `${what} ≥ ${formatSig(bound[0])}` : `${what} ≤ ${formatSig(bound[1])}`]);
  }
  return rows;
}

function TTest({ result, tails, yUnit }: { result: any; tails?: Tails; yUnit?: string }) {
  const [nameA, nameB] = result.names ?? ["A", "B"];
  if (result.test === "kolmogorov_smirnov") return <KSTest result={result} />;
  if (result.test === "ratio_paired_t") return <RatioPaired result={result} tails={tails} />;
  const rows: Row[] = [];
  rows.push([`P value (two-tailed${pKind(result.p_method)})`,
    `${fmtP(result.p_two_tailed)} ${stars(result.p_two_tailed)}`]);
  rows.push(...oneTailedRows(result, tails));
  if (result.t !== undefined) {
    // The engine reports |t|; t carries the sign of the difference shown
    // below (A − B, or the mean of the paired differences A − B).
    const diff = result.difference ?? result.mean_difference;
    const t = typeof result.t === "number" && typeof diff === "number" && diff < 0
      ? -Math.abs(result.t) : result.t;
    rows.push(["t, df", `t=${formatSig(t)}, df=${formatSig(result.df)}`
      + (typeof diff === "number" ? ` (direction: ${nameA} − ${nameB})` : "")]);
  }
  if (result.U !== undefined) rows.push(["Mann-Whitney U", formatSig(result.U)]);
  if (result.sum_ranks_a !== undefined) {
    rows.push([`Sum of ranks in ${nameA}, ${nameB}`,
      `${formatSig(result.sum_ranks_a)}, ${formatSig(result.sum_ranks_b)}`]);
  }
  if (result.W !== undefined) rows.push(["Sum of signed ranks W", formatSig(result.W)]);
  if (result.sum_positive_ranks !== undefined) {
    rows.push(["Sum of positive, negative ranks",
      `${formatSig(result.sum_positive_ranks)}, ${formatSig(result.sum_negative_ranks)}`]);
  }
  if (result.n_zero_differences) {
    rows.push(["Pairs with zero difference",
      `${result.n_zero_differences} (${result.zero_method === "pratt" ? "ranked, then ignored (Pratt)" : "ignored (Wilcoxon)"})`]);
  }
  if (result.difference !== undefined) {
    rows.push(
      [`Mean of ${nameA}`, `${formatSig(result.mean_a)} ± ${formatSig(result.sem_a)} (n=${result.n_a})`],
      [`Mean of ${nameB}`, `${formatSig(result.mean_b)} ± ${formatSig(result.sem_b)} (n=${result.n_b})`],
      [`Difference between means (${nameA} − ${nameB})`,
       `${formatSig(result.difference)} ± ${formatSig(result.se_difference)}`],
      ["95% CI of difference", fmtCI(result.ci_difference)],
    );
    rows.push(...ratioRows(result.ratio_to_control));
  }
  if (result.mean_difference !== undefined) {
    rows.push(
      [`Mean of differences (${nameA} − ${nameB})`, formatSig(result.mean_difference)],
      ["95% CI of difference", fmtCI(result.ci_difference)],
    );
  }
  if (result.median_a !== undefined) {
    rows.push(
      [`Median of ${nameA}`, formatSig(result.median_a)],
      [`Median of ${nameB}`, formatSig(result.median_b)],
      ["Hodges-Lehmann difference", formatSig(result.hodges_lehmann_difference)],
    );
    if (result.ci_hodges_lehmann !== undefined) {
      rows.push(["CI of the difference",
        fmtAchievedCI(result.ci_hodges_lehmann, result.ci_actual_level)]);
    }
  }
  if (result.median_difference !== undefined) {
    rows.push(["Median of differences", formatSig(result.median_difference)]);
    if (result.hodges_lehmann !== undefined) {
      rows.push(["Hodges-Lehmann median of differences", formatSig(result.hodges_lehmann)],
        ["CI of the median difference", fmtAchievedCI(result.ci_median, result.ci_actual_level)]);
    }
  }
  if (result.r_squared !== undefined) {
    rows.push(["R squared (eta squared)", formatSig(result.r_squared)]);
  }
  if (result.f_test_variances) {
    const f = result.f_test_variances;
    rows.push(["F test (variances)",
      `F=${formatSig(f.F)} (${f.dfn}, ${f.dfd}), P=${fmtP(f.p)}`]);
  }
  if (result.pairing_correlation?.r != null &&
      !Number.isNaN(result.pairing_correlation.r)) {
    rows.push(["Pairing effectiveness",
      `r=${formatSig(result.pairing_correlation.r)}, P=${fmtP(result.pairing_correlation.p)}`]);
  }
  return (
    <div className="result-card">
      <h3>{nameA} vs. {nameB}</h3>
      <KV rows={unitRows(rows, yUnit)} />
      {result.ratio_to_control?.value != null && (
        <p className="model-line">
          Ratio: the mean of {nameB} over the mean of {nameA} (the first data set is the
          control), with Fieller&apos;s interval on the pooled SD ({FIELLER_SOURCE}).
        </p>
      )}
    </div>
  );
}

function ComparisonsTable({ mc, fallbackMethod }: { mc: any; fallbackMethod?: string }) {
  // The family (how many comparisons, which correction) and the
  // unadjusted P beside the adjusted one (report/family.ts).
  const fam = familyOf(mc, fallbackMethod);
  const unadj = hasUnadjusted(mc.comparisons);
  if (mc.method === "newman_keuls") {
    return (
      <>
        <FamilyLine family={fam} />
        <table className="results-table comparisons-table">
          <thead>
            <tr><th>Comparison</th><th>Difference</th><th>q</th><th>Steps</th>
              {unadj && <th>Unadjusted P</th>}
              <th>Significant (P &lt; 0.05)?</th></tr>
          </thead>
          <tbody>
            {mc.comparisons.map((c: any, i: number) => (
              <tr key={i}>
                <th scope="row">{c.pair}</th>
                <td>{formatSig(c.difference)}</td>
                <td>{formatSig(c.statistic)}</td>
                <td>{c.steps}</td>
                {unadj && <td>{fmtP(c.p_unadjusted)}</td>}
                <td>{c.significant ? "Yes" : c.tested === false ? "No (within a non-significant range)" : "No"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </>
    );
  }
  const showUnadj = unadj && fam?.kind !== "unadjusted";
  return (
    <>
      <FamilyLine family={fam} />
      <table className="results-table comparisons-table">
        <thead>
          <tr>
            <th>Comparison</th><th>Difference</th><th>CI</th>
            <th>{adjustedHeader(fam)}</th>{showUnadj && <th>Unadjusted P</th>}<th>Summary</th>
          </tr>
        </thead>
        <tbody>
          {mc.comparisons.map((c: any, i: number) => (
            <tr key={i}>
              <th scope="row">{c.pair}</th>
              <td>{formatSig(c.difference ?? c.mean_rank_difference)}</td>
              <td>{fmtCI(c.ci)}</td>
              <td data-p={c.p_adjusted ?? undefined}>
                {fmtP(c.p_adjusted ?? (fam?.kind === "unadjusted" ? c.p_unadjusted : null))}</td>
              {showUnadj && <td data-p={c.p_unadjusted ?? undefined}>{fmtP(c.p_unadjusted)}</td>}
              <td>{stars(c.p_adjusted ?? (fam?.kind === "unadjusted" ? c.p_unadjusted : null))}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <DunnettRatios mc={mc} />
    </>
  );
}

function Anova({ result }: { result: any }) {
  if (result.kind === "nonparametric") {
    return (
      <div className="result-card">
        <h3>Kruskal-Wallis test</h3>
        <KV rows={[
          ["Kruskal-Wallis H", formatSig(result.H)],
          ...(Array.isArray(result.group_summaries) && result.group_summaries.length > 1
            && result.p_method !== "exact"
            ? [["df (chi-square approximation)", String(result.group_summaries.length - 1)] as Row]
            : []),
          [`P value${pKind(result.p_method)}`, `${fmtP(result.p)} ${stars(result.p)}`],
        ]} />
        {result.dunns && (
          <>
            <h4>{result.dunns.corrected === false
              ? "Uncorrected Dunn's test (P not adjusted for multiple comparisons)"
              : "Dunn's multiple comparisons"}</h4>
            <ComparisonsTable mc={result.dunns} fallbackMethod="dunns" />
          </>
        )}
        <OrderedTrendResults block={result.jonckheere} />
      </div>
    );
  }
  const t = result.table;
  const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
  const msWithin = num(t.ms_within) ? t.ms_within
    : num(t.ss_within) && num(t.df_within) && t.df_within > 0 ? t.ss_within / t.df_within : null;
  const msBetween = num(t.ms_between) ? t.ms_between
    : num(t.ss_between) && num(t.df_between) && t.df_between > 0 ? t.ss_between / t.df_between : null;
  const ssTotal = num(t.ss_total) ? t.ss_total
    : num(t.ss_between) && num(t.ss_within) ? t.ss_between + t.ss_within : null;
  const variance: Row[] = [];
  const bf = result.brown_forsythe, bt = result.bartlett, fk = result.fligner_killeen;
  if (bf && num(bf.F)) variance.push(["Brown-Forsythe", `F=${formatSig(bf.F)}, P=${fmtP(bf.p)}`]);
  if (bt && num(bt.statistic)) {
    variance.push(["Bartlett's", `${formatSig(bt.statistic)}, P=${fmtP(bt.p)}`]);
  }
  if (fk && num(fk.statistic)) {
    variance.push(["Fligner-Killeen (median-centred)",
      `χ²=${formatSig(fk.statistic)}, df=${fk.df}, P=${fmtP(fk.p)}`]);
  }
  return (
    <div className="result-card">
      <h3>Ordinary one-way ANOVA{onLogScale(result) ? ` on ${result.log_scale.base ?? "log10"}(values)` : ""}</h3>
      <table className="results-table anova-table">
        <caption className="sr-only">ANOVA table</caption>
        <thead>
          <tr><th scope="col">Source of variation</th><th scope="col">SS</th>
            <th scope="col">DF</th><th scope="col">MS</th><th scope="col">F (DFn, DFd)</th>
            <th scope="col">P value</th></tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">Treatment (between columns)</th>
            <td>{formatSig(t.ss_between)}</td><td>{t.df_between}</td><td>{formatSig(msBetween)}</td>
            <td>{`F(${t.df_between}, ${t.df_within}) = ${formatSig(t.F)}`}</td>
            <td>{`${fmtP(t.p)} ${stars(t.p)}`}</td>
          </tr>
          <tr>
            <th scope="row">Residual (within columns)</th>
            <td>{formatSig(t.ss_within)}</td><td>{t.df_within}</td><td>{formatSig(msWithin)}</td>
            <td /><td />
          </tr>
          <tr>
            <th scope="row">Total</th>
            <td>{formatSig(ssTotal)}</td>
            <td>{num(t.df_between) && num(t.df_within) ? t.df_between + t.df_within : "n/a"}</td>
            <td /><td /><td />
          </tr>
        </tbody>
      </table>
      <KV rows={[
        ["F (DFn, DFd)", `F(${t.df_between}, ${t.df_within}) = ${formatSig(t.F)}`],
        ["P value", `${fmtP(t.p)} ${stars(t.p)}`],
        ["R squared", formatSig(t.r_squared)],
        ["SS (treatment / residual)",
         `${formatSig(t.ss_between)} / ${formatSig(t.ss_within)}`],
        ["MS (treatment / residual)", `${formatSig(msBetween)} / ${formatSig(msWithin)}`],
        ["Residual SD (pooled, √MS residual)",
         msWithin !== null ? formatSig(Math.sqrt(msWithin)) : "n/a"],
        ...variance,
      ]} />
      {result.multiple_comparisons && (
        <>
          <h4>
            {METHOD_NAMES[String(result.multiple_comparisons.method)]
              ?? String(result.multiple_comparisons.method).replace("_", "-")} multiple
            comparisons (df={result.multiple_comparisons.df})
            {result.multiple_comparisons.method === "fisher_lsd" && ", P not adjusted"}
          </h4>
          <ComparisonsTable mc={result.multiple_comparisons} />
        </>
      )}
      <CustomContrastsTable block={result.custom_contrasts} />
      {result.trend && <TrendBlock trend={result.trend} />}
    </div>
  );
}

/** Test for linear trend after one-way ANOVA (engine anova.linear_trend). */
function TrendBlock({ trend }: { trend: any }) {
  if (trend.error) return <p className="result-note">Test for linear trend: {String(trend.error)}</p>;
  const order = (trend.names ?? []).map((n: string, i: number) => `${n} = ${i + 1}`).join(", ");
  const rm = !!trend.repeated;
  const ps = trend.per_subject;
  return (
    <>
      <h4>Test for linear trend</h4>
      <KV rows={[
        [rm ? "Slope (change in mean per treatment)" : "Slope (change in mean per column)", formatSig(trend.slope)],
        ["R squared (effect size)", formatSig(trend.r_squared)],
        ["Alerting R squared", formatSig(trend.r_squared_alerting)],
        ["Linear trend: F (DFn, DFd), P",
          `F(1, ${trend.within.df}) = ${formatSig(trend.linear.F)}, ${pLabel(trend.linear.p)} ${stars(trend.linear.p)}`],
        ["Nonlinear variation: F (DFn, DFd), P",
          `F(${trend.nonlinear.df}, ${trend.within.df}) = ${formatSig(trend.nonlinear.F)}, ${pLabel(trend.nonlinear.p)}`],
        ...(rm && ps ? [["Linear trend, sphericity not assumed: t (df), P",
          `t(${ps.df}) = ${formatSig(ps.t)}, ${pLabel(ps.p)} ${stars(ps.p)}`] as [string, string]] : []),
      ]} />
      {rm ? (
        <p className="model-line">Treatments coded in the order entered ({order}); {trend.n_subjects} complete
          subjects. The F tests use the RM ANOVA residual (subject × treatment), which assumes
          sphericity; the t test uses each subject&apos;s own linear score, so it does not. R squared is
          the share of the within-subject variation the trend explains; the alerting R squared its share
          of the variation between the treatment means.</p>
      ) : (
        <p className="model-line">Columns coded in the order entered ({order}). R squared is the share of all
          the variation the trend explains; the alerting R squared its share of the variation between the
          column means. A small nonlinear-variation P says the means do not lie on a straight line.</p>
      )}
    </>
  );
}

function Outliers({ result }: { result: any }) {
  return (
    <>
      {result.datasets.map((ds: any, i: number) => (
        <div key={i} className="result-card">
          <h3>{ds.name}: Grubbs' test (α={ds.alpha})</h3>
          {ds.outliers.length === 0 ? (
            <p className="model-line">No outliers detected (n={ds.n}).</p>
          ) : (
            <KV rows={ds.outliers.map((o: any, j: number) => [
              `Outlier ${j + 1}`,
              `${formatSig(o.value)} (G=${formatSig(o.G)} > ${formatSig(o.G_critical)})`,
            ])} />
          )}
        </div>
      ))}
    </>
  );
}

function Correlation({ result, tails }: { result: any; tails?: "two" | "greater" | "less" }) {
  if (result.method === "rm_corr") return <RmCorrResults result={result} />;
  const [a, b] = result.names ?? ["A", "B"];
  const kendall = result.method === "kendall";
  const name = result.method === "pearson" ? "Pearson r"
    : kendall ? "Kendall's tau-b" : "Spearman r";
  const pType = result.p_type === "exact" || result.p_method === "exact" ? ", exact"
    : result.p_type === "normal" || result.p_type === "approximate" ? ", approximate" : "";
  const rows: Row[] = [
    [name, formatSig(kendall ? result.tau ?? result.r : result.r)],
    ["95% CI of r", fmtCI(result.ci_r)],
    [`P value (two-tailed${pType})`, `${fmtP(result.p_two_tailed)} ${stars(result.p_two_tailed)}`],
    ["n (XY pairs)", String(result.n)],
  ];
  if (result.r_squared !== undefined) {
    rows.splice(2, 0, ["R squared", formatSig(result.r_squared)]);
  }
  if (kendall) {
    rows.splice(1, 0, ["S (concordant − discordant pairs)",
      `${formatSig(result.S)} (${result.concordant} concordant, ${result.discordant} discordant)`]);
    rows[2] = ["95% CI of tau (Fisher z, approximate)", fmtCI(result.ci_r)];
  }
  if (tails === "greater" || tails === "less") {
    const p = tails === "greater" ? result.p_greater : result.p_less;
    const ci = tails === "greater" ? result.ci_r_greater : result.ci_r_less;
    const dir = tails === "greater" ? "positive (r > 0)" : "negative (r < 0)";
    rows.push([`P value (one-tailed, alternative: ${dir})`, `${fmtP(p)} ${stars(p)}`]);
    if (Array.isArray(ci)) rows.push([`One-sided 95% confidence bound`, fmtCI(ci)]);
  }
  return (
    <div className="result-card">
      <h3>Correlation: {a} vs. {b}</h3>
      <KV rows={rows} />
    </div>
  );
}

function TwoWayAnova({ result }: { result: any }) {
  const entries = Object.entries(result.sources) as [string, any][];
  return (
    <div className="result-card">
      <h3>Two-way ANOVA ({result.type})</h3>
      {result.model && (
        <p className="model-line">
          Model: {String(result.model)}. Without the interaction term its sum of
          squares is pooled into the residual, and the row and column effects are
          each tested against that residual (R&apos;s aov(y ~ A + B)).
        </p>
      )}
      <table className="results-table">
        <thead>
          <tr>
            <th>Source of variation</th><th>% of total</th><th>SS</th>
            <th>DF</th><th>MS</th><th>F</th><th>P value</th>
          </tr>
        </thead>
        <tbody>
          {entries.map(([name, s]) => (
            <tr key={name}>
              <th>{name}</th>
              <td>{s.percent_of_total != null
                ? `${formatSig(s.percent_of_total, 3)}%` : "n/a"}</td>
              <td>{formatSig(s.ss)}</td>
              <td>{s.df}</td>
              <td>{formatSig(s.ms)}</td>
              <td>{s.F != null ? formatSig(s.F) : "n/a"}</td>
              <td>{s.p != null ? `${fmtP(s.p)} ${stars(s.p)}` : "n/a"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {result.multiple_comparisons && (
        <>
          <h4>
            {String(result.multiple_comparisons.method) === "tukey"
              ? "Tukey" : String(result.multiple_comparisons.method)
                .replace(/^./, (ch: string) => ch.toUpperCase())}{" "}
            multiple comparisons
            {result.multiple_comparisons.direction === "all_cells"
              ? " of every cell mean with every other" : ""}
            {" "}(MS<sub>residual</sub> = {formatSig(result.multiple_comparisons.ms_residual)},
            df = {result.multiple_comparisons.df_residual})
          </h4>
          <FamilyLine mc={result.multiple_comparisons} />
          <table className="results-table comparisons-table">
            <thead>
              <tr>
                <th>Family</th><th>Comparison</th><th>Difference</th>
                <th>95% CI</th><th>Adjusted P</th>
                {hasUnadjusted(result.multiple_comparisons.comparisons) && <th>Unadjusted P</th>}
                <th>Summary</th>
              </tr>
            </thead>
            <tbody>
              {result.multiple_comparisons.comparisons.map((c: any, i: number) => (
                <tr key={i}>
                  <th>{c.family}</th>
                  <th scope="row">{c.pair}</th>
                  <td>{formatSig(c.difference)}</td>
                  <td>{fmtCI(c.ci95)}</td>
                  <td>{fmtP(c.p_adjusted)}</td>
                  {hasUnadjusted(result.multiple_comparisons.comparisons)
                    && <td>{fmtP(c.p_unadjusted)}</td>}
                  <td>{stars(c.p_adjusted)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}

function RMTwoWay({ result }: { result: any }) {
  const order = ["interaction", "row_factor", "column_factor",
    "subjects", "residual"];
  const entries = order
    .filter((k) => result.sources[k])
    .map((k) => [k, result.sources[k]] as [string, any]);
  const label: Record<string, string> = {
    interaction: "Interaction",
    row_factor: "Row factor (repeated)",
    column_factor: "Column factor",
    subjects: "Subjects",
    residual: "Residual (within-subject)",
  };
  return (
    <div className="result-card">
      <h3>Two-way repeated-measures ANOVA</h3>
      <p className="model-line">{result.design}, n = {result.n_subjects}{" "}
        subjects{result.gg_epsilon != null &&
          `, Geisser-Greenhouse ε = ${formatSig(result.gg_epsilon)}`}</p>
      <table className="results-table">
        <thead>
          <tr>
            <th>Source of variation</th><th>% of total</th><th>SS</th>
            <th>DF</th><th>MS</th><th>F</th><th>P value</th><th>P (GG)</th>
          </tr>
        </thead>
        <tbody>
          {entries.map(([name, s]) => (
            <tr key={name}>
              <th>{label[name] ?? name}</th>
              <td>{s.percent_of_total != null
                ? `${formatSig(s.percent_of_total, 3)}%` : "n/a"}</td>
              <td>{formatSig(s.ss)}</td>
              <td>{s.df}</td>
              <td>{formatSig(s.ms)}</td>
              <td>{s.F != null ? formatSig(s.F) : s.note ? "undefined (no scatter)" : "n/a"}</td>
              <td>{s.p != null ? `${fmtP(s.p)} ${stars(s.p)}` : "n/a"}</td>
              <td>{s.p_geisser_greenhouse != null
                ? fmtP(s.p_geisser_greenhouse) : "n/a"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <SphericityTable result={result} labels={{ row_factor: "Row factor (repeated)" }} />
    </div>
  );
}

/** Huynh-Feldt epsilon, its corrected P and Mauchly's test of an RM
 *  one-way ANOVA (engine repeated.sphericity); none without them. */
function sphericityRows(result: any): Row[] {
  const s = result.sphericity, t = result.table;
  if (!s || typeof s.gg_epsilon !== "number") return [];
  const hf = typeof s.hf_epsilon === "number";
  return [
    ["Huynh-Feldt epsilon (Lecoutre)", hf ? formatSig(s.hf_epsilon) : "undefined (too few subjects)"],
    ...(hf ? [["P (Huynh-Feldt corrected)", fmtP(t.p_huynh_feldt)] as Row] : []),
    ["Mauchly's test of sphericity", s.mauchly && typeof s.mauchly.W === "number"
      ? `W = ${formatSig(s.mauchly.W)}, ${pLabel(s.mauchly.p)}`
      : (s.contrasts ?? 2) <= 1 ? "not needed (2 levels)" : "undefined (too few subjects)"],
  ];
}

function RMAnova({ result }: { result: any }) {
  const t = result.table;
  const spher = sphericityRows(result);
  return (
    <div className="result-card">
      <h3>Repeated-measures one-way ANOVA</h3>
      <KV rows={[
        ["F (treatment)", formatSig(t.F)],
        ["P (Geisser-Greenhouse corrected)",
         `${fmtP(t.p_geisser_greenhouse)} ${stars(t.p_geisser_greenhouse)}`],
        ["P (assuming sphericity)", fmtP(t.p_assuming_sphericity)],
        ["Geisser-Greenhouse epsilon", formatSig(t.gg_epsilon)],
        ...spher,
        ["SS treatment / subject / error",
         `${formatSig(t.ss_treatment)} / ${formatSig(t.ss_subject)} / ${formatSig(t.ss_error)}`],
        ["n subjects (complete rows)", String(result.n_subjects)],
        ["R squared", formatSig(result.r_squared)],
      ]} />
      {spher.length > 0 && (
        <p className="model-line">
          Mauchly&apos;s test is reported, not used to choose the correction: P is
          Geisser-Greenhouse corrected either way.
        </p>
      )}
      {rmComparisonsOf(result) && <RmComparisons mc={rmComparisonsOf(result)} names={result.names} />}
      {result.trend && <TrendBlock trend={result.trend} />}
    </div>
  );
}

function Friedman({ result }: { result: any }) {
  return (
    <div className="result-card">
      <h3>Friedman test</h3>
      <KV rows={[
        ["Friedman statistic", formatSig(result.statistic)],
        [`P value${pKind(result.p_method)}`, `${fmtP(result.p)} ${stars(result.p)}`],
        ["n subjects", String(result.n_subjects)],
        ...(Array.isArray(result.rank_sums) ? [["Sum of ranks",
          result.rank_sums.map((v: number, i: number) =>
            `${result.names?.[i] ?? i + 1}: ${formatSig(v)}`).join(", ")] as Row] : []),
      ]} />
      {result.dunns && (
        <>
          <h4>Dunn's multiple comparisons</h4>
          <ComparisonsTable mc={result.dunns} fallbackMethod="dunns" />
        </>
      )}
      <OrderedTrendResults block={result.page} />
    </div>
  );
}

function Roc({ result }: { result: any }) {
  const [pat, ctl] = result.names ?? ["patients", "controls"];
  return (
    <div className="result-card">
      <h3>ROC: {pat} vs. {ctl}</h3>
      <KV rows={[
        ["Area under the ROC curve", formatSig(result.auc.value)],
        ["SE (DeLong)", formatSig(result.auc.se)],
        ["95% CI", fmtCI(result.auc.ci)],
        ["P (AUC vs 0.5)", `${fmtP(result.auc.p_vs_05)} ${stars(result.auc.p_vs_05)}`],
        ["n patients / controls",
         `${result.n_patients} / ${result.n_controls}`],
      ]} />
    </div>
  );
}

function BlandAltman({ result }: { result: any }) {
  const [a, b] = result.names ?? ["A", "B"];
  return (
    <div className="result-card">
      <h3>Bland-Altman: {a} vs. {b}</h3>
      <KV rows={[
        ["Bias (mean difference)",
         `${formatSig(result.bias.value)} (95% CI ${fmtCI(result.bias.ci)})`],
        ["SD of differences", formatSig(result.sd_of_differences)],
        ["95% limits of agreement",
         `${formatSig(result.loa_lower.value)} to ${formatSig(result.loa_upper.value)}`],
        ["n pairs", String(result.n)],
      ]} />
    </div>
  );
}

function RoutColumn({ result }: { result: any }) {
  return (
    <>
      {result.datasets.map((ds: any, i: number) => (
        <div key={i} className="result-card">
          <h3>{ds.name}: ROUT (Q = {ds.q * 100}%)</h3>
          {ds.outliers.length === 0 ? (
            <p className="model-line">No outliers detected (n={ds.n}).</p>
          ) : (
            <KV rows={[["Outliers",
              ds.outliers.map((v: number) => formatSig(v)).join(", ")]]} />
          )}
        </div>
      ))}
    </>
  );
}

const METHOD_NAMES: Record<string, string> = {
  tukey: "Tukey", dunnett: "Dunnett", bonferroni: "Bonferroni", sidak: "Šídák",
  holm_sidak: "Holm-Šídák", holm: "Holm (Bonferroni step-down)",
  newman_keuls: "Newman-Keuls", fisher_lsd: "Fisher's LSD",
  games_howell: "Games-Howell", dunnett_t3: "Dunnett T3", tamhane_t2: "Tamhane T2",
  welch_uncorrected: "Welch t (uncorrected)",
};

function KSTest({ result }: { result: any }) {
  const [a, b] = result.names ?? ["A", "B"];
  return (
    <div className="result-card">
      <h3>Kolmogorov-Smirnov test: {a} vs. {b}</h3>
      <KV rows={[
        [`P value (two-tailed${pKind(result.p_method)})`, `${fmtP(result.p)} ${stars(result.p)}`],
        ["Kolmogorov-Smirnov D", formatSig(result.D)],
        [`Median of ${a}`, `${formatSig(result.median_a)} (n=${result.n_a})`],
        [`Median of ${b}`, `${formatSig(result.median_b)} (n=${result.n_b})`],
        ...(result.ties ? [["Ties", "yes (P computed with the ties)"] as Row] : []),
      ]} />
    </div>
  );
}

function RatioPaired({ result, tails }: { result: any; tails?: Tails }) {
  const [a, b] = result.names ?? ["A", "B"];
  return (
    <div className="result-card">
      <h3>Ratio paired t test: {a} / {b}</h3>
      <KV rows={[
        ["P value (two-tailed)", `${fmtP(result.p_two_tailed)} ${stars(result.p_two_tailed)}`],
        ...oneTailedRows(result, tails),
        ["t, df", `t=${formatSig(result.t)}, df=${result.df}`],
        ["Geometric mean of the ratios", formatSig(result.geometric_mean_ratio)],
        ["95% CI of the ratio", fmtCI(result.ci_ratio)],
        ["Mean of log10(ratio)", `${formatSig(result.mean_log10_ratio)} ± ${formatSig(result.se_log10_ratio)}`],
        [`Geometric mean of ${a}, ${b}`,
          `${formatSig(result.geometric_mean_a)}, ${formatSig(result.geometric_mean_b)}`],
        ["Number of pairs", String(result.n_pairs)],
        ["R squared", formatSig(result.r_squared)],
      ]} />
    </div>
  );
}

function AnovaUnequal({ result }: { result: any }) {
  const w = result.welch, bf = result.brown_forsythe;
  const mc = result.multiple_comparisons;
  const statName = mc?.method === "games_howell" ? "q" : "t";
  const uFam = mc ? familyOf(mc) : null;
  const uUnadj = !!mc && hasUnadjusted(mc.comparisons) && mc.method !== "welch_uncorrected";
  return (
    <div className="result-card">
      <h3>One-way ANOVA, SDs not assumed equal</h3>
      <KV rows={[
        ["Welch's ANOVA W (DFn, DFd)", `W(${w.dfn}, ${formatSig(w.dfd)}) = ${formatSig(w.W)}`],
        ["Welch's P value", `${fmtP(w.p)} ${stars(w.p)}`],
        ["Brown-Forsythe ANOVA F* (DFn, DFd)", `F*(${bf.dfn}, ${formatSig(bf.dfd)}) = ${formatSig(bf.F)}`],
        ["Brown-Forsythe P value", `${fmtP(bf.p)} ${stars(bf.p)}`],
      ]} />
      <h4>Groups</h4>
      <table className="results-table">
        <thead><tr><th>Group</th><th>n</th><th>Mean</th><th>SD</th></tr></thead>
        <tbody>
          {result.group_summaries.map((g: any) => (
            <tr key={g.name}><th>{g.name}</th><td>{g.n}</td>
              <td>{formatSig(g.mean)}</td><td>{formatSig(g.sd)}</td></tr>
          ))}
        </tbody>
      </table>
      {mc && (
        <>
          <h4>{METHOD_NAMES[mc.method] ?? mc.method} multiple comparisons
            ({mc.family === "control" ? "each group vs. control" : "every pair"})</h4>
          <FamilyLine family={uFam} />
          <table className="results-table comparisons-table">
            <thead>
              <tr><th>Comparison</th><th>Difference</th><th>SE</th><th>{statName}</th>
                <th>df</th><th>{Math.round(100 * (mc.ci_level ?? 0.95))}% CI</th>
                <th>{mc.method === "welch_uncorrected" ? "P (not adjusted)" : "Adjusted P"}</th>
                {uUnadj && <th>Unadjusted P</th>}<th>Summary</th></tr>
            </thead>
            <tbody>
              {mc.comparisons.map((c: any, i: number) => (
                <tr key={i}>
                  <th scope="row">{c.pair}</th>
                  <td>{formatSig(c.difference)}</td>
                  <td>{formatSig(c.se)}</td>
                  <td>{formatSig(c.statistic)}</td>
                  <td>{formatSig(c.df)}</td>
                  <td>{fmtCI(c.ci)}</td>
                  <td>{fmtP(c.p_adjusted)}</td>
                  {uUnadj && <td>{fmtP(c.p_unadjusted)}</td>}
                  <td>{stars(c.p_adjusted)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}

const P_STACK_NAMES: Record<string, string> = {
  bky: "two-stage step-up method of Benjamini, Krieger and Yekutieli",
  bh: "method of Benjamini and Hochberg", by: "method of Benjamini and Yekutieli",
  holm_sidak: "Holm-Šídák step-down method", sidak: "Šídák method", bonferroni: "Bonferroni method",
  holm: "Holm step-down method", none: "no correction",
};

function PStack({ result }: { result: any }) {
  const fdr = result.approach === "fdr";
  const flag = fdr ? "Discovery?" : "Significant?";
  const rows: Row[] = [
    ["Method", P_STACK_NAMES[result.method] ?? String(result.method)],
    fdr ? ["Q (desired false discovery rate)", `${formatSig(100 * result.q)}%`]
      : ["α (family-wise)", formatSig(result.alpha)],
    ["P values in the family", String(result.n)],
    ...(result.n_omitted ? [["Blank or excluded rows (left out)", String(result.n_omitted)] as Row] : []),
    [fdr ? "Discoveries" : "Significant", `${result.discoveries} of ${result.n}`],
    ...(result.n_true_null_estimate != null
      ? [["Estimated true null hypotheses (first stage)", formatSig(result.n_true_null_estimate)] as Row] : []),
  ];
  return (
    <div className="result-card">
      <h3>Stack of P values</h3>
      <KV rows={rows} />
      <table className="results-table">
        <thead><tr><th>Comparison</th><th>P value</th><th>Rank</th>
          <th>{fdr ? "q value" : "Adjusted P"}</th>
          <th>Threshold</th><th>{flag}</th></tr></thead>
        <tbody>
          {(result.rows ?? []).map((r: any, i: number) => (
            <tr key={i}>
              <td>{r.label}</td>
              <td>{r.p == null ? "–" : fmtP(r.p)}</td>
              <td>{r.rank ?? "–"}</td>
              <td>{r.adjusted == null ? "–" : fmtP(r.adjusted)}</td>
              <td>{r.threshold == null ? "–" : formatSig(r.threshold, 3)}</td>
              <td>{r.significant == null ? "left out" : r.significant ? "Yes" : "No"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="model-line">
        {fdr ? "A comparison is a discovery when its P value is at or below the threshold for its rank (or "
          + "any larger-ranked one); its q value is the smallest Q at which it would be one."
          : "Adjusted P values account for the whole family; a comparison is significant when its adjusted P "
          + "is at or below α."}
      </p>
    </div>
  );
}

function MedianTest({ result }: { result: any }) {
  const rows: Row[] = [["Grand median", formatSig(result.grand_median)]];
  if (result.chi_square) {
    rows.push(["Chi-square, df", `${formatSig(result.chi_square.chi2)}, ${result.chi_square.df}`],
      ["P value", `${fmtP(result.chi_square.p)} ${stars(result.chi_square.p)}`]);
  }
  if (result.chi_square_yates) {
    rows.push(["Chi-square with Yates' correction",
      `${formatSig(result.chi_square_yates.chi2)}, ${pLabel(result.chi_square_yates.p)}`]);
  }
  if (result.fisher_exact) rows.push(["Fisher's exact test", `${pLabel(result.fisher_exact.p)}`]);
  if (result.note) rows.push(["Note", String(result.note)]);
  return (
    <div className="result-card">
      <h3>Median test</h3>
      <KV rows={rows} />
      {result.warning && <p className="model-line">{String(result.warning)}</p>}
      <h4>Values above and not above the grand median</h4>
      <table className="results-table">
        <thead><tr><th>Group</th><th>n</th><th>Median</th><th>Above</th><th>Not above</th></tr></thead>
        <tbody>
          {result.group_summaries.map((g: any) => (
            <tr key={g.name}><th>{g.name}</th><td>{g.n}</td><td>{formatSig(g.median)}</td>
              <td>{g.above}</td><td>{g.not_above}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function StatsResults({ result, options, yUnit, makeGraph }: Props) {
  if (!result) return null;
  if (result.error) {
    return <div className="results-error">Analysis failed: {String(result.error)}</div>;
  }
  const main = mainResults(result, options, yUnit, makeGraph);
  // QQ plot and residuals vs. fitted for the t tests and ANOVAs (run.ts)
  if (main && result.residual_check) {
    return <>{main}<ResidualsSection data={result.residual_check as Record<string, unknown>}
      makeGraph={makeGraph?.(GRAPH_RESIDUAL_QQ)} /></>;
  }
  return main;
}

function mainResults(result: Record<string, unknown>, options: Props["options"], yUnit?: string,
  makeGraph?: Props["makeGraph"]) {
  switch (result.analysis) {
    case "column_statistics": return <ColumnStats result={result} yUnit={yUnit} />;
    case "ttest": return (
      <>
        {onLogScale(result) && result.ratio != null
          ? <LogTTest result={result} /> : <TTest result={result} tails={options?.ttestTails} yUnit={yUnit} />}
        {result.equivalence != null && (
          <div className="result-card">
            <EquivalenceResults block={result.equivalence}
              a={String((result.names as string[] | undefined)?.[0] ?? "A")}
              b={String((result.names as string[] | undefined)?.[1] ?? "B")} />
          </div>
        )}
      </>
    );
    case "anova": return onLogScale(result) && result.kind !== "nonparametric" && result.table
      ? <><LogAnovaRatios result={result} /><Anova result={result} /></> : <Anova result={result} />;
    case "anova_unequal_var": return <AnovaUnequal result={result} />;
    case "median_test": return <MedianTest result={result} />;
    case "cochrans_q": return <CochranQ result={result} />;
    case "fdr_adjust": return <PStack result={result} />;
    case "frequency_distribution":
      return <FrequencyResults result={result} makeGraph={makeGraph?.(GRAPH_FREQUENCY)} />;
    case "ks_test": return <KSTest result={result} />;
    case "rm_one_way_anova": return <RMAnova result={result} />;
    case "mixed_rm_one_way": return <MixedRmOneWay result={result} />;
    case "friedman": return <Friedman result={result} />;
    case "two_way_anova": return <TwoWayAnova result={result} />;
    case "rm_two_way_mixed":
    case "rm_two_way_both": return <RMTwoWay result={result} />;
    case "correlation": return (
      <>
        <Correlation result={result} tails={options?.corrTails} />
        {result.comparison && <CorrelationComparison c={result.comparison} />}
      </>
    );
    case "correlation_x": return (
      <>
        {((result.items ?? []) as any[]).map((it, k) => (it?.error
          ? <div className="result-card" key={k}><p className="result-note">{String(it.error)}</p></div>
          : <Correlation key={k} result={it} tails={options?.corrTails} />))}
        {result.replicates_averaged === true && (
          <p className="hint-block">Replicate Y values were averaged per row: each correlation uses one point per
            row (X, mean Y), as Prism does with subcolumns.</p>
        )}
        {result.comparison && <CorrelationComparison c={result.comparison} />}
      </>
    );
    case "roc": return <Roc result={result} />;
    case "bland_altman": return <BlandAltman result={result} />;
    case "outliers": return <Outliers result={result} />;
    case "rout_column": return <RoutColumn result={result} />;
    default: return null;
  }
}
