// Words and tables of the generalized linear mixed model for counts and
// proportions (P-129, engine handler glmm, engine/opendose/glmm.py):
// binomial (logit) or Poisson (log) with one random intercept, fitted by
// Laplace or adaptive Gauss-Hermite quadrature. Every number comes from
// the engine; this module only picks and words them. Pure: unit-tested in
// __tests__/glmmModel.test.ts.
import { pEquals } from "../../report/pformat.ts";
import { SRC } from "../../guide/sources.ts";
import { formatSig } from "../../types.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
type R = Record<string, any>;

const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const raw = (v: unknown) => (num(v) ? String(v) : v == null ? "" : String(v));
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

export const GLMM_SRC = {
  lme4Glmm: { label: "Ly, Christensen, Bates, Mächler & Bolker, Fitting generalized linear mixed-effects "
    + "models using lme4 (lme4 vignette)", url: "https://cran.r-project.org/package=lme4" },
  pinheiroBates1995: { label: "Pinheiro & Bates 1995, Approximations to the log-likelihood function in the "
    + "nonlinear mixed-effects model, J Comput Graph Stat 4:12-35", url: "https://doi.org/10.1080/10618600.1995.10474663" },
  bolker2009: SRC.bolker2009,
  selfLiang1987: { label: "Self & Liang 1987, Asymptotic properties of maximum likelihood estimators and "
    + "likelihood ratio tests under nonstandard conditions, JASA 82:605-610", url: "https://doi.org/10.1080/01621459.1987.10478472" },
};

export const isBinomial = (r: R) => r?.family === "binomial";

/** "Odds ratio" or "Rate ratio". */
export function ratioName(r: R): string {
  return isBinomial(r) ? "Odds ratio" : "Rate ratio";
}

/** The model in words: "Binomial (logit) GLMM of incidence out of size". */
export function modelTitle(r: R): string {
  if (isBinomial(r)) {
    return r.totals ? `Binomial mixed model of ${r.outcome} out of ${r.totals}`
      : `Binomial (logistic) mixed model of ${r.outcome} (0 or 1)`;
  }
  return `Poisson mixed model of ${r.outcome}${r.exposure ? ` per unit of ${r.exposure}` : ""}`;
}

/** "Laplace approximation" or "adaptive Gauss-Hermite quadrature, 9 points". */
export function approximationPhrase(r: R): string {
  return num(r.n_agq) && r.n_agq > 1 ? `adaptive Gauss-Hermite quadrature with ${r.n_agq} points`
    : "the Laplace approximation";
}

/** Where the information comes from: groups, rows and what was counted. */
export function glmmDesignNote(r: R): string {
  const g = String(r.group ?? "group");
  const counted = isBinomial(r) && r.totals && num(r.total_counted)
    ? ` (${formatSig(r.total)} positive of ${formatSig(r.total_counted)} counted)`
    : !isBinomial(r) && num(r.total) ? ` (${formatSig(r.total)} counted in all)` : "";
  return `${plural(r.n_values, "row")}${counted} from ${plural(r.n_groups, `${g} group`)}: the ${g} `
    + `groups get a random intercept, so a ${isBinomial(r) ? "proportion" : "rate"} that differs between `
    + `${g} groups is not mistaken for an effect of the factors.`;
}

/** Copyable methods paragraph. */
export function glmmMethodsText(r: R): string {
  const f: string[] = Array.isArray(r.factor_names) ? r.factor_names : [];
  const c: string[] = Array.isArray(r.covariates) ? r.covariates : [];
  const fixed = [f.length === 2 ? `${f[0]}, ${f[1]} and their interaction` : f[0], c.length
    ? `${c.length > 1 ? "the covariates" : "the covariate"} ${c.join(" and ")}` : ""].filter(Boolean).join(" and ");
  const g = String(r.group ?? "group");
  const re = (r.random_effects ?? [])[0] as R | undefined;
  const what = isBinomial(r)
    ? (r.totals ? `The number positive (${r.outcome}) out of the number counted (${r.totals})`
      : `${r.outcome} (0 or 1)`)
    : `${r.outcome} (counts${r.exposure ? `, with log(${r.exposure}) as an offset` : ""})`;
  let t = `${what} was analysed with a ${isBinomial(r) ? "binomial generalized linear mixed model (logit link)"
    : "Poisson generalized linear mixed model (log link)"} with ${fixed || "an intercept"} as `
    + `${fixed.includes(" and ") ? "fixed effects" : "a fixed effect"} and a random intercept for each ${g} (lme4 notation: `
    + `${r.formula}), fitted by maximum likelihood with ${approximationPhrase(r)} on ${r.n_values} rows from `
    + `${plural(r.n_groups, `${g} group`)}. `;
  const tests: R[] = Array.isArray(r.term_tests) ? r.term_tests : [];
  if (tests.length) {
    t += "Terms were tested with Wald χ² tests: " + tests.map((x) => `${x.term}: χ²(${x.df}) = `
      + `${formatSig(x.chi2)}, P ${pEquals(x.p)}`).join("; ") + ". ";
  }
  if (re && num(re.variance)) {
    t += `${g} variance ${formatSig(re.variance)} (SD ${formatSig(re.sd)}) on the ${isBinomial(r) ? "log-odds"
      : "log"} scale. `;
  }
  if (r.boundary) t += `The fit was singular (the ${g} variance at zero). `;
  if (r.converged === false) t += "The optimisation did not converge. ";
  t += "Analysis in OpenDose (open-source, built on SciPy).";
  return t;
}

/** The fixed-effects table as a matrix for Copy / CSV. */
export function glmmFixedMatrix(r: R): string[][] {
  const rows: R[] = Array.isArray(r.fixed_effects) ? r.fixed_effects : [];
  const key = String(r.ratio_key ?? (isBinomial(r) ? "odds_ratio" : "rate_ratio"));
  return [["Term", "Estimate", "SE", "z", "P", "CI lower", "CI upper", ratioName(r),
    `${ratioName(r)} CI lower`, `${ratioName(r)} CI upper`],
  ...rows.map((x) => [String(x.term), raw(x.estimate), raw(x.se), raw(x.z), raw(x.p), raw(x.ci?.[0]),
    raw(x.ci?.[1]), raw(x[key]), raw(x[`${key}_ci`]?.[0]), raw(x[`${key}_ci`]?.[1])])];
}
