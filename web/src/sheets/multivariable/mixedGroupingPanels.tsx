// Controls of the mixed model with a grouping column (multiple-variables
// tables); results, methods and graph are shared with the grouped table's
// nested two-way ANOVA (common/mixedPanels.tsx). A nested level or a
// covariate switches the sheet to the general linear mixed model (P-87,
// common/lmmPanels.tsx); a binomial or Poisson outcome type to the
// generalized one (P-129, common/glmmPanels.tsx).
import { parseCell } from "../../project/table";
import { MIXED_SRC, unitWords } from "../common/mixedModel";
import { Cite, UnitControls } from "../common/mixedPanels";
import type { ControlsProps } from "../types";
import {
  AGQ_CHOICES, isGeneralModel, isGlmm, ROW_TITLES, type MixedGroupingOptions, type OutcomeType,
} from "./mixedGrouping";
import { GLMM_SRC } from "../common/glmmModel";
import { variableName } from "./model";

export function MixedGroupingControls({ table, options: o, onChange }: ControlsProps<MixedGroupingOptions>) {
  const set = (patch: Partial<MixedGroupingOptions>) => onChange({ ...o, ...patch });
  const names = table.datasets.map((_, i) => variableName(table, i));
  const levels = (n: string) => {
    const d = table.datasets[names.indexOf(n)];
    const out: string[] = [];
    for (const row of d?.rows ?? []) {
      const x = (row[0] ?? "").trim();
      if (x && !out.includes(x)) out.push(x);
    }
    return out;
  };
  // a covariate is a numeric column: every filled cell a number
  const numeric = (n: string) => {
    const d = table.datasets[names.indexOf(n)];
    const cells = (d?.rows ?? []).map((r) => (r[0] ?? "").trim()).filter(Boolean);
    return d?.varType !== "categorical" && cells.length > 0 && cells.every((c) => parseCell(c) !== null);
  };
  const general = isGeneralModel(o);
  const glmm = isGlmm(o);
  const covariates = o.covariates ?? [];
  const slopes = o.slopes ?? [];
  // P-129: a binomial or Poisson model takes one random intercept, so
  // choosing one clears a nested level and random slopes
  const setType = (t: OutcomeType) => set(t === "continuous"
    ? { outcomeType: undefined }
    : { outcomeType: t, subgroup: undefined, slopes: undefined });
  const counter = (key: "totals" | "exposure", label: string, none: string) => (
    <label className="check-row">
      <span>{label}</span>
      <select aria-label={label} value={o[key] ?? ""} onChange={(e) => set({ [key]: e.target.value || undefined })}>
        <option value="">{none}</option>
        {names.filter((n) => numeric(n) && n !== o.outcome).map((n) => <option key={n} value={n}>{n}</option>)}
      </select>
    </label>
  );
  const pick = (key: "outcome" | "factor1" | "factor2" | "grouping" | "subgroup", label: string, none?: string) => (
    <label className="check-row">
      <span>{label}</span>
      <select aria-label={label} value={o[key] ?? ""} onChange={(e) => set({ [key]: e.target.value })}>
        <option value="">{none ?? "Choose…"}</option>
        {names.map((n) => <option key={n} value={n}>{n}</option>)}
        {key === "grouping" && <option value={ROW_TITLES}>Row titles (observation labels)</option>}
      </select>
    </label>
  );
  const taken = [o.outcome, o.factor1, o.factor2, o.grouping, o.subgroup ?? "", o.totals ?? "", o.exposure ?? ""];
  const candidates = names.filter((n) => numeric(n) && (!taken.includes(n) || covariates.includes(n)));
  const toggleCov = (n: string, on: boolean) => {
    const next = on ? [...covariates, n] : covariates.filter((c) => c !== n);
    set({ covariates: next, slopes: slopes.filter((s) => next.includes(s)) });
  };
  const toggleSlope = (n: string, on: boolean) => set({
    slopes: on ? [...slopes, n] : slopes.filter((s) => s !== n),
  });
  const g = o.grouping === ROW_TITLES ? unitWords(o.unit, o.unitCustom).singular : o.grouping || "group";
  const two = !!o.factor2 && o.factor2 !== o.factor1;
  return (
    <div className="controls">
      <section>
        <h3>Variables</h3>
        <label className="check-row">
          <span>Outcome type</span>
          <select aria-label="Outcome type" value={o.outcomeType ?? "continuous"}
            onChange={(e) => setType(e.target.value as OutcomeType)}>
            <option value="continuous">Measured value (linear mixed model)</option>
            <option value="binomial">Positives out of counted, or 0 / 1 (binomial)</option>
            <option value="poisson">Counts (Poisson)</option>
          </select>
        </label>
        {pick("outcome", glmm ? (o.outcomeType === "binomial" ? "Outcome (number positive)" : "Outcome (count)") : "Outcome")}
        {o.outcomeType === "binomial" && counter("totals", "Total counted", "None: the outcome is 0 or 1")}
        {o.outcomeType === "poisson" && counter("exposure", "Counted over (exposure)", "None (equal exposure)")}
        {pick("factor1", "Factor", general || glmm ? "None" : undefined)}
        {pick("factor2", "Second factor", "None (one factor)")}
        {pick("grouping", "Grouping column (random)")}
        {(!glmm || o.subgroup) && pick("subgroup", "Nested level (random)", "None")}
        <p className="hint-block">
          One row per value. The grouping column says which animal, litter or cage each value
          comes from; it is fitted as a random intercept (lme4: (1 | {g})), so a factor that is
          constant within each group is tested on the number of groups, not the number of rows
          (<Cite src={MIXED_SRC.lme4} />). A nested level (slice within animal, pup within litter)
          adds a random intercept for each of its groups within their {g} (lme4: (1 | {g}:
          {o.subgroup || "slice"})); its labels are read within each {g}, so slice 1 of two animals
          is two slices.
        </p>
        {glmm && (
          <p className="hint-block">
            {o.outcomeType === "binomial"
              ? "Binomial: the number positive out of the number counted in each row (cells stained of cells "
                + "scored, embryos affected of embryos), or a 0 / 1 outcome per row without a total. "
              : "Poisson: a count per row (colonies, cells per field, events); an exposure makes it a count "
                + "per unit of time, area or volume. "}
            The {g} groups get one random intercept on the {o.outcomeType === "binomial" ? "log-odds" : "log"} scale
            (lme4: glmer(…, family = {o.outcomeType}) with (1 | {g})), so a {g} whose
            {o.outcomeType === "binomial" ? " proportion" : " rate"} is high in every condition does not
            count as many independent rows (<Cite src={GLMM_SRC.lme4Glmm} />).
          </p>
        )}
      </section>
      <section>
        <h3>Covariates</h3>
        {candidates.length === 0 && (
          <p className="hint-block">No numeric variable is free to be a covariate.</p>
        )}
        {candidates.map((n) => (
          <div key={n}>
            <label className="check-row">
              <input type="checkbox" checked={covariates.includes(n)}
                onChange={(e) => toggleCov(n, e.target.checked)} />
              <span>{n}</span>
            </label>
            {covariates.includes(n) && (!glmm || slopes.includes(n)) && (
              <label className="check-row covariate-slope">
                <input type="checkbox" checked={slopes.includes(n)}
                  onChange={(e) => toggleSlope(n, e.target.checked)} />
                <span>Random slope of {n} by {g}</span>
              </label>
            )}
          </div>
        ))}
        {slopes.length > 0 && (
          <fieldset className="field-radios">
            <legend>Random intercept and slope</legend>
            <label><input type="radio" name="slope-structure" checked={o.slopeStructure !== "independent"}
              onChange={() => set({ slopeStructure: "correlated" })} /> Correlated (lme4: (1 + x | {g}))</label>
            <label><input type="radio" name="slope-structure" checked={o.slopeStructure === "independent"}
              onChange={() => set({ slopeStructure: "independent" })} /> Independent (lme4: (1 + x || {g}))</label>
          </fieldset>
        )}
        <p className="hint-block">
          A covariate is a measured number (cell size, age, day) whose slope is estimated. A random
          slope lets that slope differ between {g} groups, as each animal&apos;s response to the
          dose or each subject&apos;s change over days; it needs the covariate to vary within groups.
          {glmm ? "With a binomial or Poisson outcome the covariates get fixed slopes only."
            : "Covariates, a nested level or random slopes fit the general mixed model with Kenward-Roger "
              + "or Satterthwaite df."}
        </p>
      </section>
      {glmm && (
        <section>
          <h3>Likelihood</h3>
          <label className="check-row">
            <span>Integration</span>
            <select aria-label="Likelihood integration" value={o.nAgq ?? 1}
              onChange={(e) => set({ nAgq: Number(e.target.value) > 1 ? Number(e.target.value) : undefined })}>
              {AGQ_CHOICES.map((k) => (
                <option key={k} value={k}>{k === 1 ? "Laplace approximation (lme4's default)"
                  : `Adaptive Gauss-Hermite, ${k} points (nAGQ = ${k})`}</option>
              ))}
            </select>
          </label>
          <p className="hint-block">
            The likelihood integrates over the {g} random intercept. Laplace is lme4&apos;s default and is close
            when each {g} holds many counts; with few or small counts per {g} (a 0 / 1 outcome, a handful of
            rows) adaptive Gauss-Hermite quadrature is more accurate. Refit with more points until the
            estimates stop changing (<Cite src={GLMM_SRC.pinheiroBates1995} />).
          </p>
        </section>
      )}
      <UnitControls o={o} set={set} a={o.factor1 || "Factor"} b={two ? o.factor2 : null}
        la={levels(o.factor1)} lb={two ? levels(o.factor2) : []} general={general} glmm={glmm}
        comparisons={!glmm && (!general || !!o.factor1)} />
    </div>
  );
}
