// Controls, results and methods text of the factorial ANOVA of a long
// table (P-130): outcome and factor roles, the Type III table, cell and
// marginal means, comparisons of each factor's marginal means and
// contrasts over the cell means (ticked as two sets, or typed). Model and
// payload: ./nway.ts; engine: engine/opendose/nway.py.
import type { ControlsProps, ResultsProps } from "../types";
import { CustomContrastsControl, CustomContrastsTable } from "../common/CustomContrasts";
import { FamilyComparisons } from "../common/mixedPanels";
import { fmtCI, levelPct } from "../common/statFormat";
import { Field, Section } from "./controls";
import { Card, Grid, Methods, Problem } from "./results";
import { TOOL, f, fmtP, list, summaryStars } from "./resultFormat";
import { variableName } from "./model";
import {
  cellNames, MAX_NWAY_FACTORS, NWAY_COMPARISON_LABELS, nwayLevels, type NwayComparisons, type NwayOptions,
} from "./nway";
import { pEquals } from "../../report/pformat";
import { notify } from "../../components/ui";
import { formatSig } from "../../types";

/* eslint-disable @typescript-eslint/no-explicit-any */
type R = Record<string, any>;

export function NwayControls({ table, options: o, onChange, readOnly }: ControlsProps<NwayOptions>) {
  const set = (p: Partial<NwayOptions>) => onChange({ ...o, ...p });
  const names = table.datasets.map((_, i) => variableName(table, i));
  // factors follow the table's column order (the first varies slowest)
  const factors = names.filter((n) => o.factors.includes(n) && n !== o.outcome);
  // the contrasts are coefficients over the cells, so a change of factors
  // removes them (and says so) rather than test them on other cells
  const toggle = (n: string, on: boolean) => {
    const k = o.customContrasts?.length ?? 0;
    set({ factors: names.filter((x) => (x === n ? on : o.factors.includes(x))), customContrasts: [] });
    if (k) notify(`${k} custom contrast${k > 1 ? "s" : ""} removed: changing the factors changes the cells `
      + `${k > 1 ? "they compare" : "it compares"}. Add ${k > 1 ? "them" : "it"} again over the new cells.`);
  };
  const compare = o.compareFactors ?? factors;
  const levels = nwayLevels(table, { ...o, factors });
  const cells = factors.length >= 2 ? cellNames(levels) : [];
  return (
    <div className="controls">
      <Section title="Variables">
        <Field label="Outcome">
          <select aria-label="Outcome" value={names.includes(o.outcome) ? o.outcome : ""}
            onChange={(e) => set({ outcome: e.target.value, factors: o.factors.filter((x) => x !== e.target.value) })}>
            <option value="">Choose…</option>
            {names.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </Field>
        <fieldset className="mv-varlist">
          <legend>Factors (2 to {MAX_NWAY_FACTORS})</legend>
          {names.filter((n) => n !== o.outcome).map((n) => (
            <label key={n} className="check-row">
              <input type="checkbox" checked={factors.includes(n)}
                disabled={!factors.includes(n) && factors.length >= MAX_NWAY_FACTORS}
                onChange={(e) => toggle(n, e.target.checked)} />
              <span>{n}</span>
            </label>
          ))}
        </fieldset>
        <p className="hint-block">
          One row per value: the outcome, and one column per factor naming the condition the value was
          measured under. The full factorial model is fitted (every main effect and interaction) with Type III
          sums of squares; every combination of the levels needs at least one value.
          {factors.length >= 2 && ` ${levels.map((l) => l.length).join(" × ")} = ${cells.length} combinations.`}
        </p>
      </Section>
      <Section title="Multiple comparisons">
        <Field label="Method">
          <select aria-label="Multiple comparisons method" value={o.comparisons}
            onChange={(e) => set({ comparisons: e.target.value as NwayComparisons })}>
            {(Object.keys(NWAY_COMPARISON_LABELS) as NwayComparisons[]).map((k) => (
              <option key={k} value={k}>{NWAY_COMPARISON_LABELS[k]}</option>
            ))}
          </select>
        </Field>
        {o.comparisons !== "none" && factors.length > 0 && (
          <fieldset className="mv-varlist">
            <legend>Compare the marginal means of</legend>
            {factors.map((n) => (
              <label key={n} className="check-row">
                <input type="checkbox" checked={compare.includes(n)}
                  onChange={(e) => set({ compareFactors: factors.filter((x) => (x === n ? e.target.checked
                    : compare.includes(x))) })} />
                <span>{n}</span>
              </label>
            ))}
          </fieldset>
        )}
        <p className="hint-block">
          A factor&apos;s marginal means average its cell means over the other factors, each cell weighted
          equally. Each factor&apos;s comparisons are one family, tested with the pooled residual.
        </p>
        <CustomContrastsControl names={cells} value={o.customContrasts ?? []} sets what="cell" readOnly={readOnly}
          onChange={(customContrasts) => set({ customContrasts })} />
      </Section>
      <Section title="Options">
        <Field label="Confidence level">
          <select aria-label="Confidence level" value={o.ciLevel}
            onChange={(e) => set({ ciLevel: Number(e.target.value) })}>
            {[0.9, 0.95, 0.99].map((l) => <option key={l} value={l}>{levelPct(l)}</option>)}
          </select>
        </Field>
      </Section>
    </div>
  );
}

function MeansGrid({ title, rows, level, first }: { title: string; rows: R[]; level: number; first: string }) {
  return (
    <Grid caption={title} head={[first, "n", "Mean", "SE", `${levelPct(level)} CI`]}
      rows={rows.map((m) => [m.label ?? m.level, String(m.n), f(m.mean), f(m.se), fmtCI(m.ci)])} />
  );
}

export function NwayResults({ result: r }: ResultsProps<NwayOptions, R>) {
  if (!r) return null;
  if (r.error) return <Problem result={r} />;
  const level = typeof r.ci_level === "number" ? r.ci_level : 0.95;
  const factors: string[] = Array.isArray(r.factor_names) ? r.factor_names : [];
  const rows: R[] = Array.isArray(r.anova) ? r.anova : [];
  const res = r.residual ?? {};
  const fams: R[] = Array.isArray(r.comparisons) ? r.comparisons : [];
  return (
    <Card title={`Factorial ANOVA of ${r.outcome}: ${factors.join(" × ")}`}>
      <p className="hint-block">
        {r.design} = {r.n_cells} combinations, {r.n} values{r.balanced ? ", the same number in each" : ""}. Full
        factorial model fitted by least squares with sum-to-zero coding; Type III sums of squares.
      </p>
      {(r.warnings ?? []).map((w: string) => <p key={w} className="result-note">{w}</p>)}
      {r.stale_contrasts > 0 && (
        <p className="result-note result-note-warn" role="note">
          {r.stale_contrasts} custom contrast{r.stale_contrasts > 1 ? "s were" : " was"} typed for a different set of
          cells (the factors or their levels changed) and {r.stale_contrasts > 1 ? "were" : "was"} not tested: add
          {r.stale_contrasts > 1 ? " them" : " it"} again.
        </p>
      )}
      <section aria-label="ANOVA table">
        <h4>ANOVA table</h4>
        <Grid caption="ANOVA table"
          head={["Source", "SS (Type III)", "df", "MS", "F", "P value", "", "Partial η²"]}
          rows={[...rows.map((x) => [x.term, f(x.ss), String(x.df), f(x.ms), x.F == null ? "n/a" : f(x.F),
            x.p == null ? "n/a" : fmtP(x.p), summaryStars(x.p), x.partial_eta_squared == null ? ""
              : f(x.partial_eta_squared)]),
          ["Residual", f(res.ss), String(res.df), f(res.ms), "", "", "", ""]]} />
        <p className="hint-block">
          Each term is tested against the residual mean square: F on (the term&apos;s df, {res.df}) df. A term&apos;s Type III
          sum of squares is what it adds after every other term, so the table does not depend on the order of the
          factors; car::Anova(type = 3) with sum-to-zero contrasts gives the same table.
          {r.r_squared != null && ` R² = ${formatSig(r.r_squared, 4)}.`}
        </p>
      </section>
      <section aria-label="Cell means">
        <h4>Cell means</h4>
        <MeansGrid title="Cell means" rows={r.cell_means ?? []} level={level} first={factors.join(" / ")} />
        <p className="hint-block">SE and CI from the pooled residual ({res.df} df).</p>
      </section>
      <section aria-label="Marginal means">
        <h4>Marginal means</h4>
        {factors.map((fn) => (
          <MeansGrid key={fn} title={`Marginal means of ${fn}`} rows={r.marginal_means?.[fn] ?? []} level={level}
            first={fn} />
        ))}
        <p className="hint-block">
          Least-squares means: each level&apos;s cell means averaged with equal weight over the other factors
          (emmeans), so an unbalanced design does not tilt them.
        </p>
      </section>
      {fams.map((fam) => (
        <FamilyComparisons key={fam.factor} block={fam} ciLevel={level}
          name={`Comparisons of ${fam.factor}`} what={`Compared: the marginal means of ${fam.factor}`} />
      ))}
      <CustomContrastsTable block={r.custom_contrasts} />
    </Card>
  );
}

export function NwayMethods({ result: r }: ResultsProps<NwayOptions, R>) {
  if (!r || r.error || !Array.isArray(r.anova)) return null;
  const factors: string[] = r.factor_names ?? [];
  const tests = (r.anova as R[]).filter((x) => x.F != null).map((x) => `${x.term}: F(${x.df}, ${r.residual.df}) = `
    + `${formatSig(x.F)}, P ${pEquals(x.p)}`);
  const fams: R[] = Array.isArray(r.comparisons) ? r.comparisons : [];
  const mc = fams.length ? ` Marginal means of ${list(fams.map((x) => String(x.factor)))} were compared with `
    + `${String(fams[0].family?.label ?? fams[0].method).replace(/, \d+ comparisons?.*$/, "")} within each factor.` : "";
  return <Methods text={`${r.outcome} was analysed by ${factors.length}-way factorial ANOVA (${list(factors)}; `
    + `${r.design} design, ${r.n} values) with all interactions, sum-to-zero coding and Type III sums of squares, `
    + `using ${TOOL}. ${tests.join("; ")}.${mc}`} />;
}
