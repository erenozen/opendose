import { useId, useState, useSyncExternalStore, type ReactNode } from "react";
import LearnMore from "../guide/LearnMore";
import type {
  BootstrapState, ConstraintState, ErrorBarKind, FitCIMethod, OptionsState,
  WeightingKind,
} from "../types";
import { DEFAULT_WEIGHT_K, ERROR_BAR_LABELS, WEIGHTING_LABELS, weightK } from "../types";
import {
  CONSTANT_LABELS, modelLibraryVersion, modelMeta, shareableParams,
  subscribeModelLibrary, USER_MODEL_ID,
} from "../lib/modelLibrary";
import {
  columnConstants, freeParameters, newEquation, requiredConstants, sharedParameters,
  type UserEquationDef,
} from "../lib/userEquation";
import {
  constraintKind, constraintState, numberInTitle, rangeProblems, routeFor, startParams,
  withConstraint, type ConstraintKind,
} from "../sheets/xy/fitOptions";
import {
  bootstrapState, MAX_RESAMPLES, MAX_SEED, MIN_RESAMPLES, RESAMPLING_LABELS,
} from "../sheets/xy/bootstrap";
import EquationEditor from "./EquationEditor";
import ModelPicker from "./ModelPicker";
import { Field, Input, NumberField } from "./ui";

interface Props {
  options: OptionsState;
  onChange: (o: OptionsState) => void;
  /** Data set names (for data-set constants such as [antagonist]). */
  datasetNames?: string[];
  readOnly?: boolean;
  /** Data entered as means with errors (no "minimise directly"). */
  summaryData?: boolean;
  /** Shown under the model picker (e.g. "the fit waits for a model"). */
  notice?: ReactNode;
}

const KIND_LABELS: [ConstraintKind, string][] = [
  ["constant", "Constant"], ["greater", "Greater than"], ["less", "Less than"], ["between", "Between"],
];

/** One parameter's constraint: held constant (the row as it always was)
 *  or, for built-in models, kept in a range with the reason stated (the
 *  curve-fitting guide's "Constraining parameters"; a range can hide a
 *  poor design, so the reason goes into the methods). */
function ConstraintRow({ label, state, onChange, ranges }: {
  label: string;
  state: ConstraintState;
  onChange: (c: ConstraintState) => void;
  /** Offer greater than / less than / between (built-in models). */
  ranges?: boolean;
}) {
  const radioName = useId();
  const kind = constraintKind(state);
  const range = state.enabled && kind !== "constant";
  const problems = rangeProblems(state);
  const set = (patch: Partial<ConstraintState>) => onChange({ ...state, ...patch });
  return (
    <div className="constraint">
      <label className="constraint-row">
        <input
          type="checkbox"
          checked={state.enabled}
          onChange={(e) => set({ enabled: e.target.checked })}
        />
        <span>{range ? `${label} in a range` : `${label} = constant`}</span>
        {!range && (
          <input
            className="constraint-value"
            inputMode="text"
            aria-label={`${label} constant value`}
            disabled={!state.enabled}
            value={state.value}
            onChange={(e) => set({ value: e.target.value })}
          />
        )}
      </label>
      {ranges && state.enabled && (
        <fieldset className="field-radios constraint-kind" data-still>
          <legend className="sr-only">Constrain {label} to</legend>
          {KIND_LABELS.map(([k, text]) => (
            <label key={k}>
              <input type="radio" name={`${radioName}-kind`} checked={kind === k}
                onChange={() => set({ kind: k })} />
              <span>{text}</span>
            </label>
          ))}
        </fieldset>
      )}
      {range && (
        <div className="constraint-range">
          {(kind === "greater" || kind === "between") && (
            <NumberField label={`${label} greater than`} fieldClassName="field-num"
              value={state.lo ?? ""} onValueChange={(v) => set({ lo: v })}
              error={problems.lo} />
          )}
          {(kind === "less" || kind === "between") && (
            <NumberField label={`${label} less than`} fieldClassName="field-num"
              value={state.hi ?? ""} onValueChange={(v) => set({ hi: v })}
              error={problems.hi} />
          )}
          <Field label={`Why ${label} cannot go past this`} error={problems.reason}
            description="Stated in the methods. A range can hide a poor design, so say what makes it true.">
            <Input value={state.reason ?? ""} autoComplete="off"
              placeholder="e.g. signal cannot be negative"
              onChange={(e) => set({ reason: e.target.value })} />
          </Field>
        </div>
      )}
    </div>
  );
}

/** Parameters of a user equation, from its rules (every parameter gets a
 *  rule when the editor applies it). */
/** Bootstrap settings (P-101): how to resample, how many times, and the
 *  seed that makes the intervals reproducible. */
function BootstrapFields({ state, onChange, summaryData }: {
  state: BootstrapState;
  onChange: (s: BootstrapState) => void;
  summaryData?: boolean;
}) {
  const name = useId();
  const set = (patch: Partial<BootstrapState>) => onChange({ ...state, ...patch });
  return (
    <div className="bootstrap-fields">
      <fieldset className="field-radios">
        <legend>Resampling</legend>
        {(Object.keys(RESAMPLING_LABELS) as BootstrapState["method"][]).map((m) => (
          <label key={m}>
            <input type="radio" name={name} checked={state.method === m}
              onChange={() => set({ method: m })} />
            <span>{RESAMPLING_LABELS[m]}</span>
          </label>
        ))}
      </fieldset>
      <div className="field-row">
        <NumberField label="Resamples" fieldClassName="field-num" integer min={MIN_RESAMPLES}
          max={MAX_RESAMPLES} value={state.resamples} onValueChange={(resamples) => set({ resamples })} />
        <NumberField label="Random seed" fieldClassName="field-num" integer min={0} max={MAX_SEED}
          value={state.seed} onValueChange={(seed) => set({ seed })} />
      </div>
      <p className="hint-block">
        Each resample is refitted with the same model, weighting and constraints; the CI is the
        middle 95% of the refitted values (Efron &amp; Tibshirani 1993, ch. 13). Resampling the
        points suits replicates at each X; resampling the residuals keeps the X values and assumes
        the same scatter everywhere (after weighting). The same seed gives the same CIs.
        {summaryData ? " Bootstrap CIs need the individual values, not means with errors." : ""}
        {" "}Curves fitted one at a time only.
      </p>
    </div>
  );
}

function userParams(def: UserEquationDef | null | undefined): string[] {
  return def ? Object.keys(def.rules) : [];
}

export default function ControlsPanel({
  options, onChange, datasetNames = [], readOnly, summaryData, notice,
}: Props) {
  useSyncExternalStore(subscribeModelLibrary, modelLibraryVersion);
  const [editing, setEditing] = useState<UserEquationDef | null>(null);
  const set = (patch: Partial<OptionsState>) => onChange({ ...options, ...patch });
  const isUser = options.model === USER_MODEL_ID;
  const ueq = isUser ? options.userEquation ?? null : null;
  const meta = modelMeta(options.model);
  const norm = options.normalize;
  const setNorm = (patch: Partial<typeof norm>) =>
    set({ normalize: { ...norm, ...patch } });

  const pickModel = (id: string) => {
    const m = modelMeta(id);
    const ok = new Set(shareableParams(m));
    // choosing a model is asking for the fit (sheets/xy/autofit.ts)
    set({
      model: id,
      sharedParams: m.globalOnly ? [...(m.shared ?? [])]
        : options.sharedParams.filter((p) => ok.has(p)),
      autoFit: "requested",
    });
  };
  const applyEquation = (def: UserEquationDef) => {
    set({ model: USER_MODEL_ID, userEquation: def, sharedParams: [], autoFit: "requested" });
    setEditing(null);
  };

  // What this model / equation needs from the user.
  const needsLogX = isUser ? !!ueq?.xIsLog : meta.needsLogX;
  const ps = userParams(ueq);
  const constrainable = isUser && ueq ? freeParameters(ueq, ps)
    .filter((p) => !sharedParameters(ueq, ps).includes(p)) : meta.constrainable;
  const fixedDefaults = isUser ? {} : meta.fixedByDefault ?? {};
  const constants = isUser && ueq ? requiredConstants(ueq, ps) : meta.constants ?? [];
  const perDataset = isUser && ueq ? columnConstants(ueq, ps) : meta.datasetConstants ?? [];
  const shareable = isUser ? [] : shareableParams(meta);
  const classic = meta.special === "gaddum_schild_classic" && !isUser;
  const starts = isUser ? [] : startParams(meta, options);
  const ids = useId();
  // global fits and the Gaddum/Schild model fit all data sets at once:
  // interpolation and the curve's range apply to curves fitted one at a time
  const globalRoute = routeFor(options) !== "dose_response";

  return (
    <div className="controls">
      <section>
        <h3>Model</h3>
        <ModelPicker value={options.model} userEquation={ueq} readOnly={readOnly}
          onPickModel={pickModel}
          onPickEquation={(def) => applyEquation(def)}
          onNewEquation={() => setEditing(newEquation())}
          onEditEquation={() => setEditing(ueq ?? newEquation())} />
        {notice}
        {needsLogX && (
          <label className="check-row">
            <input
              type="checkbox"
              checked={options.xIsLog}
              onChange={(e) => set({ xIsLog: e.target.checked })}
            />
            <span>X values are already log10(concentration)</span>
          </label>
        )}
        {isUser && ueq && sharedParameters(ueq, ps).length > 0 && (
          <p className="hint-block">
            Shared by all data sets (global fit): {sharedParameters(ueq, ps).join(", ")}.
          </p>
        )}
        {!isUser && meta.globalOnly && (
          <p className="hint-block">
            This model is fitted to all data sets at once; choose what they
            share under Advanced → Global fit.
          </p>
        )}
      </section>

      {constrainable.length > 0 && !classic && (
        <section>
          <h3>Constrain <LearnMore id="relative-absolute-ic50" label="When?" /></h3>
          {constrainable.map((p) => (
            <ConstraintRow key={p} label={p} state={constraintState(options, p)} ranges={!isUser}
              onChange={(c) => onChange(withConstraint(options, p, c))} />
          ))}
          {Object.entries(fixedDefaults).map(([p, v]) => (
            <p key={p} className="hint-block">{p} is fixed at {v} by this model.</p>
          ))}
          {/* P-104: the per-curve hold set in the results' zero-dose note */}
          {options.zeroDosePlateau && constrainable.includes(options.zeroDosePlateau.param) && (
            <p className="hint-block">
              {options.zeroDosePlateau.param} of each curve is held at its own zero-dose wells (the
              zero-dose note in the results); for curves with those wells it replaces a{" "}
              {options.zeroDosePlateau.param} set here.
            </p>
          )}
        </section>
      )}
      {classic && (
        <section>
          <h3>Constrain (hold constant) <LearnMore id="relative-absolute-ic50" label="When?" /></h3>
          {(["Top", "Bottom", "HillSlope"] as const).map((p) => (
            <ConstraintRow key={p} label={p} state={constraintState(options, p)}
              onChange={(c) => onChange(withConstraint(options, p, c))} />
          ))}
        </section>
      )}

      {constants.length > 0 && (
        <section>
          <h3>Experimental constants</h3>
          {constants.map((c) => (
            <label key={c} className="check-row">
              <span>{CONSTANT_LABELS[c] ?? c}</span>
              <input className="constraint-value" inputMode="text"
                value={options.modelConstants[c] ?? ""}
                placeholder="required"
                aria-label={CONSTANT_LABELS[c] ?? c}
                onChange={(e) => set({
                  modelConstants: {
                    ...options.modelConstants, [c]: e.target.value },
                })} />
            </label>
          ))}
        </section>
      )}

      {perDataset.length > 0 && (
        <section>
          <h3>Data set constants</h3>
          <p className="hint-block">
            One value per data set. Blank cells use the number in the data
            set&apos;s title.
          </p>
          {perDataset.map((p) => datasetNames.map((name, i) => {
            const typed = options.datasetConstants?.[p]?.[i] ?? "";
            const fromTitle = numberInTitle(name);
            return (
              <label key={`${p}-${i}`} className="check-row">
                <span>{p} for {name || `data set ${i + 1}`}</span>
                <input className="constraint-value" inputMode="text" value={typed}
                  aria-label={`${p} for ${name || `data set ${i + 1}`}`}
                  placeholder={fromTitle !== null ? String(fromTitle) : "required"}
                  onChange={(e) => {
                    const row = datasetNames.map((_, j) => options.datasetConstants?.[p]?.[j] ?? "");
                    row[i] = e.target.value;
                    set({ datasetConstants: { ...(options.datasetConstants ?? {}), [p]: row } });
                  }} />
              </label>
            );
          }))}
        </section>
      )}

      {classic && (
        <section>
          <h3 id={`${ids}-antagonist`}>Antagonist concentrations</h3>
          <p className="hint-block" id={`${ids}-antagonist-hint`}>
            One per dataset (linear units, 0 for the control curve),
            comma-separated. All curve parameters are shared globally.
          </p>
          <input className="antagonist-input" inputMode="decimal"
            aria-labelledby={`${ids}-antagonist`} aria-describedby={`${ids}-antagonist-hint`}
            placeholder="e.g. 0, 1e-7, 1e-6, 1e-5"
            value={options.antagonist}
            onChange={(e) => set({ antagonist: e.target.value })} />
          <label className="check-row">
            <input type="checkbox" checked={options.schildSlopeUnity}
              onChange={(e) => set({ schildSlopeUnity: e.target.checked })} />
            <span>Constrain SchildSlope = 1.0 (competitive antagonist)</span>
          </label>
        </section>
      )}

      {editing && (
        <EquationEditor initial={editing} onClose={() => setEditing(null)}
          onApply={applyEquation} />
      )}

      <section>
        <h3>Error bars <LearnMore id="sd-sem-ci" label="SD, SEM or CI?" /></h3>
        <select
          aria-label="Error bar type"
          value={options.errorBars}
          onChange={(e) => set({ errorBars: e.target.value as ErrorBarKind })}
        >
          {(Object.keys(ERROR_BAR_LABELS) as ErrorBarKind[]).map((k) => (
            <option key={k} value={k}>{ERROR_BAR_LABELS[k]}</option>
          ))}
        </select>
      </section>

      <details className="advanced">
        <summary>
          Advanced: weighting, outliers, bands, global fit, normalize
        </summary>
      <section>
        <h3>Fitting method</h3>
        <label className="check-row">
          <span>Method</span>
          <select aria-label="Fitting method" value={options.fitMethod ?? "least_squares"}
            onChange={(e) => set({ fitMethod: e.target.value as "least_squares" | "robust" })}>
            <option value="least_squares">Least squares (default)</option>
            <option value="robust">Robust regression (resists outliers; best-fit values only)</option>
          </select>
        </label>
        {options.fitMethod === "robust" && (
          <p className="hint-block">
            Robust regression assumes Lorentzian scatter, so a few wild points barely move the curve,
            but it cannot give standard errors, confidence intervals or bands. It is not weighted and
            not combined with ROUT (which already uses a robust fit to find outliers).
          </p>
        )}
        <label className="check-row">
          <span>Weighting</span>
          <select value={options.weighting}
            onChange={(e) => set({ weighting: e.target.value as WeightingKind })}>
            {(Object.keys(WEIGHTING_LABELS) as WeightingKind[]).map((w) => (
              <option key={w} value={w}>{WEIGHTING_LABELS[w]}</option>
            ))}
          </select>
        </label>
        {options.weighting === "1/YK" && (
          <>
            <NumberField label="Weighting exponent K" fieldClassName="field-num"
              key={weightK(options)} defaultValue={String(weightK(options))}
              min={0.1} max={10} step={0.1}
              onBlur={(e) => {
                const k = Number(e.currentTarget.value.replace(",", "."));
                set({ weightK: Number.isFinite(k) && k > 0 && k <= 10 ? k : DEFAULT_WEIGHT_K });
              }} />
            <p className="hint-block">
              Weights are 1/|Y|ᴷ of the fitted curve. K = 1 is 1/Y (scatter like counts), K = 2 is
              1/Y² (scatter proportional to Y); a K in between suits scatter that grows with Y but
              more slowly than Y. Default {DEFAULT_WEIGHT_K}; any K from above 0 to 10.
            </p>
          </>
        )}
        {options.weighting !== "none" && (
          <>
            <label className="check-row">
              <span>Weights</span>
              <select value={summaryData ? "predicted" : options.weightSource ?? "predicted"}
                disabled={summaryData}
                onChange={(e) => set({
                  weightSource: e.target.value as NonNullable<OptionsState["weightSource"]> })}>
                <option value="predicted">Reweight from the fitted curve (default)</option>
                <option value="objective">Minimise the weighted SS directly (R&apos;s nls weights)</option>
              </select>
            </label>
            <p className="hint-block">
              {options.weighting === "1/SD2" ? (
                <>Each X is weighted by 1/SD² of its replicates (at least two per X, not all
                  equal) or by the SD entered with mean / SD / n. The weights do not depend on
                  the curve, so both choices give the same fit. Not offered for global fits.</>
              ) : options.weighting === "1/X" || options.weighting === "1/X2" ? (
                <>These weights do not depend on the curve, so both choices give the same fit.</>
              ) : (
                <>
                  By default the weights come from the fitted curve, are held fixed
                  within each iteration and are then recomputed (iteratively
                  reweighted least squares). Minimising directly treats Σ w(Ŷ)·(Y − Ŷ)² as the
                  objective, the weights moving with the parameters, as R&apos;s nls
                  with weights = 1/fitted does. The estimates differ slightly
                  (Puromycin, treated: Vmax 207.78 vs 206.83).
                </>
              )}
              {summaryData ? " Minimising directly needs the replicate values, not means with errors."
                : " Global fits (shared parameters) always reweight from the curve."}
            </p>
          </>
        )}
        <label className="check-row">
          <span>Confidence intervals</span>
          <select value={options.ciMethod}
            onChange={(e) => set({ ciMethod: e.target.value as FitCIMethod })}>
            <option value="asymptotic">Asymptotic (approximate)</option>
            <option value="profile">Profile likelihood (asymmetrical, slower)</option>
            <option value="bootstrap">Bootstrap percentile (seconds of refits)</option>
          </select>
        </label>
        {options.ciMethod === "bootstrap" && (
          <BootstrapFields state={bootstrapState(options)} summaryData={summaryData}
            onChange={(bootstrap) => set({ bootstrap })} />
        )}
        <label className="check-row">
          <input type="checkbox" checked={options.routEnabled}
            onChange={(e) => set({ routEnabled: e.target.checked })} />
          <span>Detect and eliminate outliers (ROUT), Q =</span>
          <input className="constraint-value" inputMode="decimal" aria-label="ROUT Q (%)"
            disabled={!options.routEnabled}
            value={options.routQ}
            onChange={(e) => set({ routQ: e.target.value })} />
          <span>%</span>
        </label>
        <label className="check-row">
          <span>Bands</span>
          <select value={options.bands}
            onChange={(e) => set({
              bands: e.target.value as OptionsState["bands"] })}>
            <option value="none">No bands</option>
            <option value="confidence">95% confidence band</option>
            <option value="prediction">95% prediction band</option>
          </select>
        </label>
        <label className="check-row">
          <input type="checkbox" checked={options.diagnostics}
            onChange={(e) => set({ diagnostics: e.target.checked })} />
          <span>Diagnostics (replicates test, runs test, residual normality)</span>
        </label>
      </section>

      {shareable.length > 0 && !classic && (
      <section>
        <h3>Global fit (share across datasets)</h3>
        <div className="shared-params">
          {shareable.map((p) => (
            <label key={p} className="check-row">
              <input type="checkbox"
                checked={options.sharedParams.includes(p)}
                onChange={(e) => set({
                  sharedParams: e.target.checked
                    ? [...options.sharedParams, p]
                    : options.sharedParams.filter((s) => s !== p),
                })} />
              <span>{p}</span>
            </label>
          ))}
        </div>
      </section>
      )}

      <section>
        <h3 id={`${ids}-interp`}>Interpolate unknowns from the curve</h3>
        <label className="check-row">
          <input type="checkbox" checked={!!options.interpolateUnknowns}
            onChange={(e) => set({ interpolateUnknowns: e.target.checked })} />
          <span>Y values in rows with no X are unknowns</span>
        </label>
        {globalRoute && (options.interpolateUnknowns || options.interpolateY.trim() !== "") && (
          <p className="hint-block">
            Interpolation applies to curves fitted one at a time, not to global fits with
            shared parameters or the Gaddum/Schild model.
          </p>
        )}
        <textarea
          className="interp-input"
          aria-labelledby={`${ids}-interp`}
          rows={2}
          placeholder="Or type Y values, comma or newline separated"
          value={options.interpolateY}
          onChange={(e) => set({ interpolateY: e.target.value })}
        />
      </section>

      <section>
        <h3>Normalize <LearnMore id="normalize-sd" /></h3>
        <label className="check-row">
          <input
            type="checkbox"
            checked={norm.enabled}
            onChange={(e) => setNorm({ enabled: e.target.checked })}
          />
          <span>Normalize before fitting</span>
        </label>
        {norm.enabled && (
          <div className="normalize-options">
            <label>
              0% is
              <select value={norm.zeroMode}
                onChange={(e) => setNorm({ zeroMode: e.target.value as typeof norm.zeroMode })}>
                <option value="smallest">smallest value in each dataset</option>
                <option value="first">value in first row</option>
                <option value="value">this value:</option>
              </select>
              {norm.zeroMode === "value" && (
                <input className="constraint-value" inputMode="text" aria-label="Value for 0%"
                  value={norm.zeroValue}
                  onChange={(e) => setNorm({ zeroValue: e.target.value })} />
              )}
            </label>
            <label>
              100% is
              <select value={norm.hundredMode}
                onChange={(e) => setNorm({ hundredMode: e.target.value as typeof norm.hundredMode })}>
                <option value="largest">largest value in each dataset</option>
                <option value="last">value in last row</option>
                <option value="sum">sum of all values</option>
                <option value="value">this value:</option>
              </select>
              {norm.hundredMode === "value" && (
                <input className="constraint-value" inputMode="text" aria-label="Value for 100%"
                  value={norm.hundredValue}
                  onChange={(e) => setNorm({ hundredValue: e.target.value })} />
              )}
            </label>
            <label>
              Results as
              <select value={norm.asPercent ? "percent" : "fraction"}
                onChange={(e) => setNorm({ asPercent: e.target.value === "percent" })}>
                <option value="percent">percentages</option>
                <option value="fraction">fractions</option>
              </select>
            </label>
            <label>
              Subcolumns
              <select value={norm.subcolumns}
                onChange={(e) => setNorm({ subcolumns: e.target.value as typeof norm.subcolumns })}>
                <option value="mean">scale from row means</option>
                <option value="separate">normalize each separately</option>
              </select>
            </label>
          </div>
        )}
      </section>
      </details>

      {!isUser && !classic && starts.length > 0 && (
        <details className="advanced initial-values">
          <summary>Initial values</summary>
          <section>
            <p className="hint-block">
              Blank fields start from the model&apos;s rules; the results list the values used under
              Initial values. A typed start replaces the rule and the fit runs from it alone.
            </p>
            {starts.map((p) => (
              <NumberField key={p} label={`${p} start`} fieldClassName="field-num"
                placeholder="auto" readOnly={readOnly}
                value={options.initialValues?.[p] ?? ""}
                onValueChange={(v) => set({ initialValues: { ...(options.initialValues ?? {}), [p]: v } })} />
            ))}
          </section>
        </details>
      )}

      {!classic && (
        <details className="advanced curve-range">
          <summary>Curve</summary>
          <section>
            <p className="hint-block">
              Where the fitted curve is drawn and how many points draw it, in the graph&apos;s X
              units{needsLogX ? " (log10 of the concentration)" : ""}. Blank: the range of the
              data{needsLogX ? " and half a log unit each side" : ""}, 200 points. Beyond the data
              the curve is dotted: there it is the model, not a measurement.
            </p>
            <NumberField label="Start at X" fieldClassName="field-num" placeholder="auto"
              readOnly={readOnly} value={options.curveFrom ?? ""}
              onValueChange={(v) => set({ curveFrom: v })} />
            <NumberField label="End at X" fieldClassName="field-num" placeholder="auto"
              readOnly={readOnly} value={options.curveTo ?? ""}
              onValueChange={(v) => set({ curveTo: v })} />
            <NumberField label="Points on the curve" fieldClassName="field-num" placeholder="200"
              integer min={10} max={5000} readOnly={readOnly} value={options.curvePoints ?? ""}
              onValueChange={(v) => set({ curvePoints: v })} />
            {globalRoute && (
              <p className="hint-block">
                The curve&apos;s range applies to curves fitted one at a time, not to global fits
                with shared parameters.
              </p>
            )}
          </section>
        </details>
      )}
    </div>
  );
}
