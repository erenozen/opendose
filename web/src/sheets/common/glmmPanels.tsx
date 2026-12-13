// Results and methods of the generalized linear mixed model for counts and
// proportions (P-129, engine handler glmm): the fixed effects with odds or
// rate ratios, Wald χ² tests of each term, the random intercept with its
// boundary test, convergence and boundary notes, the predicted proportions
// or rates per level, and the fit. Shown by the grouping-column mixed model
// of multiple-variables tables when the outcome is binomial or Poisson
// (mixedPanels.tsx delegates here). Words: ./glmmModel.ts.
import { formatSig } from "../../types";
import CopyableMethods from "./CopyableMethods";
import TableCopy from "./TableCopy";
import {
  approximationPhrase, GLMM_SRC, glmmDesignNote, glmmFixedMatrix, glmmMethodsText, isBinomial,
  modelTitle, ratioName,
} from "./glmmModel";
import { Sources } from "./mixedPanels";
import { factorsOf, MIXED_SRC } from "./mixedModel";
import { fmtCI, fmtP, levelPct, stars } from "./statFormat";
import "./sheetKit.css";
import "./mixed.css";

/* eslint-disable @typescript-eslint/no-explicit-any */
type R = Record<string, any>;

const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const f = (v: unknown, d?: number) => (num(v) ? formatSig(v, d) : "n/a");

function PredictedTable({ title, rows, level, what }: { title: string; rows: R[]; level: number; what: string }) {
  if (!rows.length) return null;
  return (
    <div className="results-scroll">
      <table className="results-table">
        <caption className="sr-only">{title}</caption>
        <thead>
          <tr><th scope="col">{title}</th><th scope="col">{what}</th><th scope="col">{levelPct(level)} CI</th>
            <th scope="col">Link scale</th><th scope="col">SE (link)</th></tr>
        </thead>
        <tbody>
          {rows.map((m) => (
            <tr key={m.level}><th scope="row">{m.level}</th><td>{f(m.response)}</td><td>{fmtCI(m.response_ci)}</td>
              <td>{f(m.link)}</td><td>{f(m.se)}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function GlmmResults({ result: r }: { result: R }) {
  const level = num(r.ci_level) ? r.ci_level : 0.95;
  const fixed: R[] = Array.isArray(r.fixed_effects) ? r.fixed_effects : [];
  const tests: R[] = Array.isArray(r.term_tests) ? r.term_tests : [];
  const re = ((r.random_effects ?? [])[0] ?? {}) as R;
  const rit = (r.random_intercept_test ?? {}) as R;
  const emm = (r.emmeans ?? {}) as Record<string, R[]>;
  const disp = (r.dispersion ?? {}) as R;
  const gof = (r.goodness_of_fit ?? {}) as R;
  const nFactors = Array.isArray(r.factor_names) ? r.factor_names.length : 0;
  const { a: fa, b } = factorsOf(r);
  const a = nFactors ? fa : null;
  const binomial = isBinomial(r);
  const key = String(r.ratio_key ?? (binomial ? "odds_ratio" : "rate_ratio"));
  const ratio = ratioName(r);
  const g = String(r.group ?? "group");
  const what = binomial ? "Predicted proportion" : `Predicted rate${r.exposure ? ` per ${r.exposure}` : ""}`;
  const covMeans = Object.entries((r.covariate_means ?? {}) as Record<string, number>);
  const testMatrix = () => [["Term", "Chi-square", "df", "P"],
    ...tests.map((x) => [String(x.term), String(x.chi2), String(x.df), String(x.p)])];
  return (
    <div className="result-card mixed-results glmm-results">
      <h3>{modelTitle(r)}, {g} as a random intercept</h3>
      <p className="mixed-design-note" role="note" aria-label="Where the information comes from">{glmmDesignNote(r)}</p>
      <p className="model-line">
        Fitted by maximum likelihood with {approximationPhrase(r)}; {binomial ? "logit" : "log"} link.
      </p>
      <p className="mixed-formula">lme4: {r.formula}</p>
      {(r.warnings ?? []).map((w: string) => <p key={w} className="result-note result-note-warn" role="note">{w}</p>)}

      <section className="mixed-block" aria-label="Fixed effects">
        <h4>Fixed effects</h4>
        <TableCopy name="Mixed model fixed effects" matrix={() => glmmFixedMatrix(r)} />
        <div className="results-scroll">
          <table className="results-table">
            <caption className="sr-only">Fixed effects</caption>
            <thead>
              <tr><th scope="col">Term</th><th scope="col">Estimate</th><th scope="col">SE</th>
                <th scope="col">z</th><th scope="col">P value</th><th scope="col">{levelPct(level)} CI</th>
                <th scope="col">{ratio}</th><th scope="col">{levelPct(level)} CI of {ratio.toLowerCase()}</th></tr>
            </thead>
            <tbody>
              {fixed.map((x) => (
                <tr key={x.term}>
                  <th scope="row">{x.term}</th><td>{f(x.estimate)}</td><td>{f(x.se)}</td>
                  <td>{f(x.z)}</td><td>{fmtP(x.p)}</td><td>{fmtCI(x.ci)}</td>
                  <td>{x[key] === undefined ? "" : f(x[key])}</td>
                  <td>{x[`${key}_ci`] ? fmtCI(x[`${key}_ci`]) : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="hint-block mixed-method">
          Estimates on the {binomial ? "log-odds" : "log-rate"} scale; the {ratio.toLowerCase()} is
          their exponential: the factor by which the {binomial ? "odds of a positive" : "count rate"} change
          {a ? ` against the first level (${r.levels?.[a]?.[0] ?? ""}${b ? `; ${b}: ${r.levels?.[b]?.[0] ?? ""}` : ""})` : ""}
          {covMeans.length ? " or per unit of a covariate" : ""}, within a {g}. Wald z tests and Wald
          intervals, as lme4&apos;s summary and confint(method = &quot;Wald&quot;); SEs from the Hessian of the
          deviance, as lme4.
        </p>
      </section>

      {tests.length > 0 && (
        <section className="mixed-block" aria-label="Tests of each term">
          <h4>Tests of each term</h4>
          <TableCopy name="Mixed model term tests" matrix={testMatrix} />
          <div className="results-scroll">
            <table className="results-table mixed-anova">
              <caption className="sr-only">Tests of each term</caption>
              <thead>
                <tr><th scope="col">Term</th><th scope="col">Wald χ² (df)</th><th scope="col">P value</th>
                  <th scope="col">Summary</th></tr>
              </thead>
              <tbody>
                {tests.map((x) => (
                  <tr key={x.term}>
                    <th scope="row">{x.term}</th>
                    <td>χ²({x.df}) = {f(x.chi2, 4)}</td>
                    <td>{fmtP(x.p)}</td><td>{stars(x.p)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="hint-block mixed-method">
            Each term tested as a whole on the cell means (a main effect averaged over the other factor),
            so the test does not depend on the reference level; car::Anova(type = 3) gives the same χ².
          </p>
        </section>
      )}

      <section className="mixed-block" aria-label="Random intercept">
        <h4>Random intercept</h4>
        <table className="results-table goodness">
          <caption className="sr-only">Random intercept</caption>
          <tbody>
            <tr><th scope="row">{g} variance{re.at_boundary ? " (boundary)" : ""}</th><td>{f(re.variance)}</td></tr>
            <tr><th scope="row">{g} SD</th><td>{f(re.sd)}</td></tr>
            <tr><th scope="row">{g} groups</th><td>{f(re.n_levels)}</td></tr>
            <tr><th scope="row">Likelihood ratio vs. no random intercept</th>
              <td>{f(rit.lr)}, P {num(rit.p) ? fmtP(rit.p) : "n/a"}</td></tr>
          </tbody>
        </table>
        <p className="hint-block mixed-method">
          The variance is on the {binomial ? "log-odds" : "log-rate"} scale. Its test halves the χ²(1) P value
          because a variance of 0 lies on the boundary (Self &amp; Liang 1987). There is no residual variance in a
          {binomial ? " binomial" : " Poisson"} model: the counting error is set by the
          {binomial ? " numbers counted" : " counts themselves"}.
        </p>
      </section>

      {a && (
        <section className="mixed-block" aria-label={`${what}s`}>
          <h4>{what}s at a typical {g}</h4>
          {covMeans.length > 0 && (
            <p className="hint-block mixed-method">
              At the mean of {covMeans.map(([k, v]) => `${k} (${formatSig(v)})`).join(" and ")}.
            </p>
          )}
          <PredictedTable title={a} rows={emm[a] ?? []} level={level} what={what} />
          {b && <PredictedTable title={b} rows={emm[b] ?? []} level={level} what={what} />}
          {b && <PredictedTable title="Cells" rows={emm.cells ?? []} level={level} what={what} />}
          <p className="hint-block mixed-method">
            For a {g} whose random intercept is 0, back-transformed from the link scale with its Wald interval.
            They are not population averages: averaged over {g} groups the {binomial ? "proportions" : "rates"} are
            {binomial ? " closer to one half" : " higher"}.
          </p>
        </section>
      )}

      <section className="mixed-block" aria-label="Goodness of fit">
        <h4>Goodness of fit</h4>
        <table className="results-table goodness">
          <tbody>
            <tr><th scope="row">Log likelihood</th><td>{f(gof.log_likelihood)}</td></tr>
            <tr><th scope="row">Deviance (−2 log L)</th><td>{f(gof.deviance)}</td></tr>
            <tr><th scope="row">AIC</th><td>{f(gof.aic)}</td></tr>
            <tr><th scope="row">BIC</th><td>{f(gof.bic)}</td></tr>
            <tr><th scope="row">Residual df</th><td>{f(gof.df_residual)}</td></tr>
            <tr><th scope="row">Pearson χ² / df (approximate)</th><td>{f(disp.ratio)} on {f(disp.df)} df</td></tr>
            <tr><th scope="row">Converged</th><td>{r.converged ? `yes (${r.convergence})` : `no: ${r.convergence}`}</td></tr>
          </tbody>
        </table>
        <p className="hint-block">
          AIC and BIC count the fixed effects and the variance, as lme4 does. A Pearson χ² / df well above 1
          suggests more variation between rows than {binomial ? "binomial" : "Poisson"} counting allows; it is a
          rough check for a mixed model (Bolker et al. 2009).
        </p>
      </section>
      <Sources list={[GLMM_SRC.lme4Glmm, MIXED_SRC.lme4, GLMM_SRC.pinheiroBates1995, GLMM_SRC.selfLiang1987,
        GLMM_SRC.bolker2009]} />
    </div>
  );
}

export function GlmmMethods({ result: r }: { result: R }) {
  if (!r || r.error || !Array.isArray(r.fixed_effects)) return null;
  return <CopyableMethods text={glmmMethodsText(r)} />;
}
