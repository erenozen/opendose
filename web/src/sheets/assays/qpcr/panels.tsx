// qPCR: controls with the setup wizard (Cq import, reference genes and
// calibrator, efficiencies, QC limits and the test), the results sheet
// (replicate QC, ΔCq / ΔΔCq per sample, fold changes with asymmetric CIs
// and the statistics on ΔCq) and the methods text.
import { useRef, useState } from "react";
import { readWorkbook } from "../../../lib/engine";
import { textOf, unreadableSheet, workbookFormat } from "../../../lib/fileText";
import type { DataTableModel } from "../../../project/types";
import { parseSource } from "../../../share/recipes/presets";
import { isRdmlFile, RDML_ACCEPT, rdmlCqRows, readRdml } from "../../../share/recipes/rdml";
import CopyableMethods from "../../common/CopyableMethods";
import { useWorkbookRows } from "../../common/useWorkbookRows";
import WorkbookReport from "../../common/WorkbookReport";
import type { ControlsProps, ResultsProps } from "../../types";
import { takeWizardRequest } from "../kit/create";
import { interval, num, pValue, testSummary } from "../kit/format";
import { Chip, ColumnPicker, KV, LinkedOutputs, Note, Warnings } from "../kit/ui";
import { useAssay, type SpecsFor } from "../kit/useAssay";
import { RefCheck, WizardRefCheck } from "./refPanels";
import { ControlChecks, ControlStep } from "./controlPanels";
import { lodMethods } from "./lod";
import { Lod95 } from "./lodPanels";
import { controlChip } from "./controls";
import { referenceMethods } from "./refs";
import Wizard from "../kit/Wizard";
import { findCqHeader, guessCqMapping, isUndeterminedCq, resolveCqHeaders, type CqRole } from "./headers";
import {
  calibratorOf, dcqSettings, dcqTable, QPCR_ROLES, readQpcr, referenceGenes, runQpcr,
  tableFromRdml, tableFromStaging, TEST_LABELS, type PostTest, type QpcrOptions, type QpcrResult, type QTest,
} from "./model";
import { Button, FileButton } from "../../../components/ui";

/* eslint-disable @typescript-eslint/no-explicit-any */

const specsFor = (tableName: string): SpecsFor<QpcrOptions> => (engine, table, o) => {
  const res = runQpcr((p) => engine.analyze(p), table, o);
  const t = dcqTable(res);
  return t ? [{
    key: "dcq", name: `ΔCq of ${tableName}`, table: t,
    configure: (prev: unknown) => dcqSettings(prev, t),
  }] : [];
};

const MIQE_NOTE = "Statistics are computed on ΔCq (the log2 scale), never on fold changes; fold "
  + "changes and their asymmetric confidence intervals are back-transformed from it. ΔΔCq "
  + "(2^−ΔΔCq, Livak & Schmittgen 2001) is the special case of efficiency-corrected "
  + "quantification (Pfaffl 2001; qBase, Hellemans et al. 2007) with every efficiency at 100%; "
  + "MIQE 2.0 (Bustin et al. 2025) asks for measured efficiencies and validated reference genes.";

// ------------------------------------------------------------ controls

export function QpcrControls({ sheet, table, options: o, readOnly }: ControlsProps<QpcrOptions>) {
  const a = useAssay<QpcrOptions>(sheet);
  const [wizardAt, setWizardAt] = useState<number | null>(() => (takeWizardRequest(sheet.id) ? 0 : null));
  const set = (patch: Partial<QpcrOptions>) => a.save({ ...o, ...patch });
  const d = readQpcr(table, o);
  const refs = referenceGenes(o, d.targets);
  return (
    <div className="controls assay-controls">
      <section>
        <h3>qPCR relative quantification</h3>
        <div className="assay-setup">
          <Button variant="primary" disabled={readOnly}
            onClick={() => setWizardAt(0)}>Open setup wizard…</Button>
        </div>
        <p className="hint-block">
          {d.records.length} wells, {new Set(d.records.map((r) => r.sample)).size} samples,
          {" "}{d.targets.length} targets, {d.groups.length} groups.
          {" "}Reference: {refs.join(" + ") || "not chosen"}; calibrator: {calibratorOf(o, d.groups) || "n/a"}.
        </p>
        {d.problem && <p className="wizard-blocker">{d.problem}</p>}
      </section>
      <section>
        <h3>Reference genes and calibrator</h3>
        <RefFields o={o} set={set} targets={d.targets} groups={d.groups} readOnly={readOnly} />
      </section>
      <section>
        <h3>Statistics on ΔCq</h3>
        <TestFields o={o} set={set} readOnly={readOnly} />
      </section>
      <section>
        <h3>ΔCq table</h3>
        <LinkedOutputs outputs={a.outputs}
          onMake={readOnly || d.problem || a.outputs.length ? undefined
            : () => { void a.commit(o, null, specsFor(a.tableName)); }}
          makeLabel="Make the linked ΔCq table"
          hint="ΔCq per biological sample and group, for further analysis (t test, ANOVA, two-way ANOVA)." />
      </section>
      {wizardAt !== null && (
        <QpcrWizard start={wizardAt} table={table} options={o} hasOutputs={a.outputs.length > 0}
          onClose={() => setWizardAt(null)}
          onFinish={(opts, nt) => { setWizardAt(null); void a.commit(opts, nt, specsFor(a.tableName)); }} />
      )}
    </div>
  );
}

function RefFields({ o, set, targets, groups, readOnly }: {
  o: QpcrOptions; set: (p: Partial<QpcrOptions>) => void; targets: string[]; groups: string[]; readOnly?: boolean;
}) {
  const refs = referenceGenes(o, targets);
  return (
    <>
      <fieldset className="field-radios">
        <legend>Reference gene(s)</legend>
        <div className="gene-picks">
          {targets.map((g) => (
            <label key={g}>
              <input type="checkbox" checked={refs.includes(g)} disabled={readOnly}
                onChange={(e) => set({ referenceGenes: e.target.checked ? [...refs, g] : refs.filter((x) => x !== g), referenceCandidates: [] })} />
              {g}
            </label>
          ))}
          {!targets.length && <span className="hint-block">No targets in the table yet.</span>}
        </div>
        <span className="field-note">Several reference genes are combined by their geometric mean
          (Vandesompele et al. 2002).</span>
      </fieldset>
      <label className="field">
        <span>Calibrator group (fold change 1)</span>
        <select value={calibratorOf(o, groups)} disabled={readOnly} aria-label="Calibrator group"
          onChange={(e) => set({ calibrator: e.target.value })}>
          {groups.map((g) => <option key={g} value={g}>{g}</option>)}
        </select>
      </label>
    </>
  );
}

function TestFields({ o, set, readOnly }: {
  o: QpcrOptions; set: (p: Partial<QpcrOptions>) => void; readOnly?: boolean;
}) {
  return (
    <div className="wizard-row">
      <label className="field">
        <span>Test</span>
        <select value={o.test} disabled={readOnly} aria-label="Test"
          onChange={(e) => set({ test: e.target.value as QTest })}>
          {(Object.keys(TEST_LABELS) as QTest[]).map((k) => <option key={k} value={k}>{TEST_LABELS[k]}</option>)}
        </select>
      </label>
      <label className="field">
        <span>Post test (three or more groups)</span>
        <select value={o.comparisons} disabled={readOnly} aria-label="Post test"
          onChange={(e) => set({ comparisons: e.target.value as PostTest })}>
          <option value="dunnett">Dunnett: each group vs the calibrator</option>
          <option value="tukey">Tukey: every pair</option>
          <option value="bonferroni">Bonferroni</option>
          <option value="sidak">Šidák</option>
        </select>
      </label>
      <label className="field">
        <span>Confidence level</span>
        <select value={o.ciLevel} disabled={readOnly} onChange={(e) => set({ ciLevel: Number(e.target.value) })}>
          <option value={0.9}>90%</option><option value={0.95}>95%</option><option value={0.99}>99%</option>
        </select>
      </label>
    </div>
  );
}

// ------------------------------------------------------------ wizard

function QpcrWizard({ start, table, options, hasOutputs, onClose, onFinish }: {
  start: number; table: DataTableModel; options: QpcrOptions; hasOutputs: boolean;
  onClose: () => void; onFinish: (o: QpcrOptions, t: DataTableModel | null) => void;
}) {
  const [o, setO] = useState(options);
  const [nt, setNt] = useState<DataTableModel | null>(null);
  const t = nt ?? table;
  const set = (patch: Partial<QpcrOptions>) => setO((p) => ({ ...p, ...patch }));
  const d = readQpcr(t, o);
  const refs = referenceGenes(o, d.targets);
  const resolved = d.idx;
  const curveTargets = Object.entries(d.curves).filter(([, p]) => p.length >= 3).map(([k]) => k);
  return (
    <Wizard title="qPCR relative quantification" start={start} onClose={onClose}
      finishLabel={hasOutputs ? "Save settings" : "Create the ΔCq table"}
      onFinish={() => onFinish(o, nt)}
      steps={[
        {
          id: "data", title: "Cq data", blocker: d.problem,
          render: () => (
            <>
              <CqImport onTable={(table2) => { setNt(table2); set({ columns: {} }); }} />
              <h4>Columns</h4>
              <ColumnPicker table={t} specs={QPCR_ROLES} choice={o.columns} resolved={resolved}
                onChange={(columns) => set({ columns })} />
              <p className="hint-block">
                {d.records.length} wells: {new Set(d.records.map((r) => r.sample)).size} samples,
                targets {d.targets.join(", ") || "none"}; groups {d.groups.join(", ") || "none"}.
                Technical replicate wells of one sample and target are averaged.
              </p>
            </>
          ),
        },
        {
          id: "ref", title: "Reference and calibrator",
          blocker: refs.length ? (refs.length === d.targets.length ? "Leave at least one target that is not a reference gene." : null)
            : "Tick the reference gene(s).",
          render: () => <RefFields o={o} set={set} targets={d.targets} groups={d.groups} />,
        },
        {
          id: "eff", title: "Efficiencies",
          render: () => (
            <>
              <fieldset className="field-radios">
                <legend>Amplification efficiency</legend>
                <label><input type="radio" name="eff-mode" checked={o.efficiencyMode === "assumed"}
                  onChange={() => set({ efficiencyMode: "assumed" })} /> Assume 100% (E = 2) for every target: classic 2^−ΔΔCq</label>
                <label><input type="radio" name="eff-mode" checked={o.efficiencyMode === "entered"}
                  onChange={() => set({ efficiencyMode: "entered" })} /> Enter a measured efficiency per target</label>
                <label><input type="radio" name="eff-mode" checked={o.efficiencyMode === "curve"}
                  onChange={() => set({ efficiencyMode: "curve" })} /> From a dilution series in the table (rows with a Quantity)</label>
              </fieldset>
              {o.efficiencyMode === "entered" && (
                <table className="mini-grid eff-table">
                  <thead><tr><th>Target</th><th>Efficiency (factor 1.8–2.2, or %)</th></tr></thead>
                  <tbody>
                    {d.targets.map((g) => (
                      <tr key={g}><th>{g}</th><td>
                        <input value={o.efficiencies[g] ?? ""} placeholder="2" aria-label={`Efficiency of ${g}`}
                          onChange={(e) => set({ efficiencies: { ...o.efficiencies, [g]: e.target.value } })} />
                      </td></tr>
                    ))}
                  </tbody>
                </table>
              )}
              {o.efficiencyMode === "curve" && (
                <p className="hint-block">
                  {curveTargets.length
                    ? `Dilution series found for ${curveTargets.join(", ")}: E = 10^(−1/slope) of Cq on log10 quantity.`
                    : "No dilution series yet: add rows with the target, its Cq and a Quantity (at least three points), and choose the Quantity column in step 1."}
                  {" "}Targets without a series keep E = 2. A series with replicate wells that gave no Cq is a hit-rate series: the results add its LoD95.
                </p>
              )}
              <p className="wizard-explain">{MIQE_NOTE}</p>
            </>
          ),
        },
        {
          id: "refcheck", title: "Reference check",
          render: () => (
            <>
              <p className="hint-block">
                Before any fold change: does a reference gene move with treatment? Each reference
                gene's Cq is compared across groups, with its geNorm stability.
              </p>
              <WizardRefCheck table={t} options={o} onChange={set} />
            </>
          ),
        },
        {
          id: "qc", title: "QC and statistics",
          render: () => (
            <>
              <div className="wizard-row">
                <label className="field field-num"><span>Flag Cq above</span>
                  <input defaultValue={o.maxCq} inputMode="decimal" aria-label="Maximum Cq"
                    onBlur={(e) => { const v = Number(e.target.value); if (v > 0) set({ maxCq: v }); }} /></label>
                <label className="field field-num"><span>Replicate spread at most (cycles)</span>
                  <input defaultValue={o.maxSpread} inputMode="decimal" aria-label="Maximum replicate spread"
                    onBlur={(e) => { const v = Number(e.target.value); if (v > 0) set({ maxSpread: v }); }} /></label>
                <label className="field field-num"><span>Undetermined wells as Cq (blank = left out)</span>
                  <input defaultValue={o.undetermined} inputMode="decimal" aria-label="Undetermined Cq"
                    onBlur={(e) => set({ undetermined: e.target.value.trim() })} /></label>
                <label className="check-row">
                  <input type="checkbox" checked={o.excludeHighCq} onChange={(e) => set({ excludeHighCq: e.target.checked })} />
                  Leave out wells above the Cq limit
                </label>
              </div>
              <ControlStep table={t} o={o} set={set} controls={d.controls} />
              <h4>Statistics</h4>
              <TestFields o={o} set={set} />
              <p className="wizard-explain">{MIQE_NOTE}</p>
            </>
          ),
        },
      ]} />
  );
}

/** Roles chosen in the import's mapping step (column index, -1 = none). */
type CqMap = Record<CqRole, number>;

const MAP_ROLES: { key: CqRole; label: string; required: boolean }[] = [
  { key: "sample", label: "Sample column", required: true },
  { key: "target", label: "Target (gene) column", required: true },
  { key: "cq", label: "Cq / Ct column", required: true },
  { key: "group", label: "Group column", required: false },
  { key: "well", label: "Well column", required: false },
];

function CqImport({ onTable }: { onTable: (t: DataTableModel) => void }) {
  const [text, setText] = useState("");
  const [fromName, setFromName] = useState(true);
  const [msg, setMsg] = useState("");
  // The export when its headers do not name all of sample, target and Cq:
  // the user maps the columns instead of the export being refused.
  const [src, setSrc] = useState<{ headers: string[]; rows: string[][] } | null>(null);
  const [map, setMap] = useState<CqMap | null>(null);
  const build = (headers: string[], rows: string[][], columns?: CqMap) => {
    const { cq, sample } = columns ?? resolveCqHeaders(headers);
    const used = rows.filter((x) => (x[sample] ?? "").trim() !== "" || (x[cq] ?? "").trim() !== "");
    const undetermined = used.filter((x) => isUndeterminedCq(x[cq] ?? "")).length;
    onTable(tableFromStaging(headers, used, fromName, columns));
    setMsg(`Read ${used.length} wells.${undetermined === 1 ? " 1 well without a Cq (undetermined) is kept as missing."
      : undetermined ? ` ${undetermined} wells without a Cq (undetermined) are kept as missing.` : ""}`);
  };
  // The columns chosen for the last export used: the same export read
  // again (its workbook report's buttons) goes into the table with them.
  const usedMap = useRef<{ headers: string; map: CqMap } | null>(null);
  const take = (m: string[][], again = false) => {
    const found = findCqHeader(m);
    if (!again) usedMap.current = null;
    if (found?.complete) {
      setSrc(null); setMap(null);
      build(found.headers, bodyRows(m, found.row));
      return;
    }
    const at = found?.row ?? m.findIndex((r) => r.some((c) => String(c ?? "").trim()));
    if (at < 0) { setMsg("Nothing to read: the export is empty."); return; }
    const headers = m[at].map((h, i) => String(h ?? "").trim() || `Column ${i + 1}`);
    const rows = bodyRows(m, at);
    if (!rows.length) { setMsg("Need a header row and at least one well below it."); return; }
    const key = headers.join("\t");
    if (again && usedMap.current?.headers === key) { build(headers, rows, usedMap.current.map); return; }
    const keepMap = again && map && src?.headers.join("\t") === key;
    setSrc({ headers, rows });
    if (!keepMap) setMap(guessCqMapping(headers, rows));
    const missing = MAP_ROLES.filter((r) => r.required && (found?.idx[r.key] ?? -1) < 0)
      .map((r) => (r.key === "cq" ? "Cq" : r.key));
    const list = missing.length > 1 ? `${missing.slice(0, -1).join(", ")} and ${missing[missing.length - 1]}` : missing[0];
    setMsg(`${rows.length} rows read; the headers do not say which column holds the ${list}: `
      + "check the columns below, then use them.");
  };
  // An RDML run names its sample, target and Cq fields: no mapping step.
  const takeRdml = (bytes: Uint8Array) => {
    const rows = rdmlCqRows(readRdml(bytes));
    usedMap.current = null;
    setSrc(null); setMap(null);
    onTable(tableFromRdml(rows, fromName));
    setMsg(rows.notes.join(" "));
  };
  // the first sheet of a workbook
  const workbook = useWorkbookRows((sheets, again) => take(sheets[0] ?? [], again));
  const ready = map && MAP_ROLES.every((r) => !r.required || map[r.key] >= 0);
  return (
    <>
      <p className="hint-block">
        Paste or open an instrument export (Bio-Rad CFX, QuantStudio, LightCycler …) or an RDML
        file, or type the records into the table: one row per well with sample, group, target and Cq.
        Common column names (Sample Name, Well Name, Target Name, Gene, Detector, CT, Cq Mean …)
        are recognised; otherwise you choose the columns. Undetermined wells are kept as missing.
      </p>
      <div className="wizard-row">
        <div className="field">
          <span>Cq export (.csv, .txt, .xlsx, .xls, .ods or .rdml)</span>
          <FileButton size="sm" accept={`.csv,.tsv,.txt,.xlsx,.xls,.ods,${RDML_ACCEPT},.xml,text/csv,text/plain`}
            inputLabel="Cq export file"
            onFile={async (f) => {
              const refused = unreadableSheet(f.name);
              workbook.clear();
              if (refused) { setMsg(refused); return; }
              try {
                const bytes = new Uint8Array(await f.arrayBuffer());
                const fmt = workbookFormat(f.name);
                if (fmt) workbook.read((await readWorkbook(bytes, fmt)).slice(0, 1), fmt);
                else if (isRdmlFile(f.name, bytes)) takeRdml(bytes);
                else take(parseSource(textOf(bytes)));
              } catch (err) {
                setMsg(`Could not read “${f.name}”: ${String(err instanceof Error ? err.message : err).replace(/\.$/, "")}.`);
              }
            }}>
            Choose the Cq export file…</FileButton>
        </div>
        <label className="check-row">
          <input type="checkbox" checked={fromName} onChange={(e) => setFromName(e.target.checked)} />
          Group = sample name without its trailing number (when the export has no group column)
        </label>
      </div>
      <WorkbookReport {...workbook.report} />
      <label className="field">
        <span>…or paste it</span>
        <textarea className="wizard-paste" value={text} aria-label="Paste Cq export"
          placeholder={"Well,Sample,Target,Cq\nA1,Ctrl 1,GAPDH,18.2\n…"} onChange={(e) => setText(e.target.value)} />
      </label>
      <div className="assay-setup">
        <Button disabled={!text.trim()} onClick={() => { workbook.clear(); take(parseSource(text)); }}>Read pasted export</Button>
        <span className="hint-block" role="status">{msg}</span>
      </div>
      {src && map && (
        <div className="cq-mapping">
          <h4>Which column is which?</h4>
          <div className="column-picker">
            {MAP_ROLES.map((r) => (
              <label key={r.key} className="field">
                <span>{r.label}{r.required ? "" : " (optional)"}</span>
                <select value={map[r.key]} aria-invalid={r.required && map[r.key] < 0 ? true : undefined}
                  onChange={(e) => setMap({ ...map, [r.key]: Number(e.target.value) })}>
                  <option value={-1}>{r.required ? "Choose a column" : "None"}</option>
                  {src.headers.map((h, i) => <option key={i} value={i}>{h}</option>)}
                </select>
              </label>
            ))}
          </div>
          <div className="assay-setup">
            <Button variant="primary" disabled={!ready}
              onClick={() => {
                if (!map) return;
                build(src.headers, src.rows, map);
                usedMap.current = { headers: src.headers.join("\t"), map };
                setSrc(null); setMap(null);
              }}>Use these columns</Button>
            {!ready && <span className="hint-block">Choose the sample, target and Cq columns.</span>}
          </div>
        </div>
      )}
    </>
  );
}

/** Non-empty rows below a header row. */
function bodyRows(m: string[][], header: number): string[][] {
  return m.slice(header + 1).map((r) => r.map((c) => String(c ?? "")))
    .filter((r) => r.some((c) => c.trim() !== ""));
}

// ------------------------------------------------------------ results

const FLAG_TEXT: Record<string, string> = {
  replicate_spread: "replicates spread", high_cq: "high Cq", undetermined: "undetermined well",
  all_undetermined: "all undetermined", undetermined_substituted: "undetermined replaced",
  single_replicate: "single well",
};

export function QpcrResults({ sheet, options: o, result: r }: ResultsProps<QpcrOptions, QpcrResult>) {
  const a = useAssay<QpcrOptions>(sheet);
  const [allReps, setAllReps] = useState(false);
  if (!r) return null;
  if (r.error) {
    return <div className="result-card assay-results"><h3>qPCR</h3><div className="results-error">{r.error}</div></div>;
  }
  const level = `${Math.round(o.ciLevel * 100)}%`;
  const reps: any[] = r.replicates ?? [];
  const shown = allReps ? reps : reps.filter((x) => x.flags?.length);
  return (
    <div className="result-card assay-results qpcr-results">
      <h3>qPCR relative quantification</h3>
      <p className="model-line">
        Reference: {(r.reference_genes ?? []).join(" + ")}{(r.reference_genes ?? []).length > 1 ? " (geometric mean)" : ""}; calibrator: {r.calibrator};
        {" "}{r.method}.
      </p>
      <RefCheck stab={r.reference_stability} used={r.reference_genes ?? []} calibrator={r.calibrator}
        readOnly={sheet.frozen}
        onChoose={(act, cands) => a.save({ ...o, referenceGenes: act.genes, referenceCandidates: cands })} />
      <Note>{MIQE_NOTE}</Note>
      {r.controls && (
        <>
          <h4>No-template and no-RT controls</h4>
          <ControlChecks c={r.controls} />
        </>
      )}

      {(r.per_target ?? []).map((pt: any) => {
        const st = pt.statistics;
        const sum = testSummary(st);
        return (
          <div key={pt.target} className="qpcr-target">
            <h4>{pt.target} (efficiency {num(pt.efficiency, 4)})</h4>
            <div className="results-scroll">
              <table className="results-table">
                <thead><tr><th scope="col">Group</th><th scope="col">n</th><th scope="col">Mean ΔCq</th>
                  <th scope="col">SD</th><th scope="col">ΔΔCq</th><th scope="col">Fold change</th>
                  <th scope="col">{level} CI</th><th scope="col">log2 fold change</th></tr></thead>
                <tbody>
                  {pt.groups.map((g: any) => (
                    <tr key={g.group}>
                      <th scope="row">{g.group}{g.group === r.calibrator ? " (calibrator)" : ""}</th>
                      <td>{g.n}</td><td>{num(g.mean_dcq)}</td><td>{num(g.sd_dcq)}</td><td>{num(g.mean_ddcq)}</td>
                      <td><strong>{num(g.fold_change)}</strong></td><td>{interval(g.fold_change_ci)}</td>
                      <td>{num(g.log2_fold_change)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {sum ? (
              <>
                <KV rows={[
                  ["Test on ΔCq", sum.name],
                  ["Statistic", sum.statistic || "n/a"],
                  ["P value", pValue(sum.p)],
                ]} />
                {(st.comparisons ?? []).length > 0 && (
                  <div className="results-scroll">
                    <table className="results-table">
                      <thead><tr><th scope="col">Comparison</th><th scope="col">ΔΔCq</th>
                        <th scope="col">Fold change</th><th scope="col">{level} CI</th>
                        <th scope="col">P{(st.comparisons.length > 1) ? " (adjusted)" : ""}</th></tr></thead>
                      <tbody>
                        {st.comparisons.map((c: any) => (
                          <tr key={c.pair}><th scope="row">{c.pair}</th><td>{num(c.difference_dcq)}</td>
                            <td><strong>{num(c.fold_change)}</strong></td><td>{interval(c.fold_change_ci)}</td>
                            <td>{pValue(c.p_adjusted)}</td></tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            ) : <p className="hint-block">No test: {pt.statistics_note ?? "statistics turned off"}.</p>}
          </div>
        );
      })}

      <h4>Efficiencies</h4>
      <table className="results-table">
        <thead><tr><th scope="col">Target</th><th scope="col">E</th><th scope="col">%</th><th scope="col">Source</th>
          <th scope="col">Slope</th><th scope="col">R²</th></tr></thead>
        <tbody>
          {Object.entries(r.efficiencies ?? {}).map(([t, e]: [string, any]) => (
            <tr key={t}><th scope="row">{t}</th><td>{num(e.efficiency, 4)}</td><td>{num(e.efficiency_pct, 3)}</td>
              <td>{e.source}</td><td>{num(e.slope, 4)}</td><td>{num(e.r_squared, 4)}</td></tr>
          ))}
        </tbody>
      </table>
      <Lod95 lod={r.lod95} level={level} />

      <h4>Technical replicates ({r.n_flagged_replicate_sets ?? 0} of {reps.length} sets flagged)</h4>
      <label className="check-row">
        <input type="checkbox" checked={allReps} onChange={(e) => setAllReps(e.target.checked)} /> Show every set
      </label>
      {shown.length > 0 && (
        <div className="results-scroll">
          <table className="results-table">
            <thead><tr><th scope="col">Sample</th><th scope="col">Target</th><th scope="col">Cq values</th>
              <th scope="col">Mean</th><th scope="col">SD</th><th scope="col">Spread</th><th scope="col">Flags</th></tr></thead>
            <tbody>
              {shown.map((x) => (
                <tr key={`${x.sample}-${x.target}`} className={x.flags?.length ? "qc-row-fail" : ""}>
                  <th scope="row">{x.sample}</th><td>{x.target}</td>
                  <td>{(x.cq_values ?? []).map((v: number | null) => (v === null ? "und." : num(v))).join(", ")}</td>
                  <td>{num(x.mean_cq)}</td><td>{num(x.sd_cq)}</td><td>{num(x.spread)}</td>
                  <td className="flags">{x.flags?.length ? x.flags.map((f: string) => <Chip key={f} tone="warn">{FLAG_TEXT[f] ?? f}</Chip>) : <Chip tone="pass">ok</Chip>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h4>Per sample</h4>
      <div className="results-scroll">
        <table className="results-table">
          <thead><tr><th scope="col">Sample</th><th scope="col">Group</th><th scope="col">Target</th>
            <th scope="col">Mean Cq</th><th scope="col">ΔCq</th><th scope="col">ΔΔCq</th>
            <th scope="col">Relative quantity</th></tr></thead>
          <tbody>
            {(r.results ?? []).map((x: any) => (
              <tr key={`${x.sample}-${x.target}`}><th scope="row">{x.sample}</th><td>{x.group}</td><td>{x.target}</td>
                <td>{num(x.mean_cq)}</td><td>{num(x.dcq)}</td><td>{num(x.ddcq)}</td><td>{num(x.relative_quantity)}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      <Warnings items={r.warnings} />
      <h4>ΔCq table</h4>
      <LinkedOutputs outputs={a.outputs}
        onMake={a.outputs.length || sheet.frozen ? undefined : () => { void a.commit(o, null, specsFor(a.tableName)); }}
        makeLabel="Make the linked ΔCq table" />
    </div>
  );
}

// ------------------------------------------------------------ methods

/** The control sentence of the methods ("" without NTC or no-RT wells). */
function controlMethods(c: any): string {
  if (!c) return "";
  const flags: any[] = c.flags ?? [];
  const found = flags.length
    ? flags.map((f) => `${controlChip(f)}: ${f.n_affected} of ${(f.samples ?? []).length} ${f.target} samples within `
      + `${c.min_delta} cycles`).join("; ")
    : "no control amplified";
  return `No-template and no-RT controls (${c.n_wells} wells) were checked as MIQE asks (Bustin et al. 2009): a `
    + `control well with a Cq${c.max_cq != null ? ` below ${c.max_cq}` : ""} counted as amplified, and a sample less `
    + `than ${c.min_delta} cycles before it as affected (${found}). `;
}

export function QpcrMethods({ options: o, result: r }: ResultsProps<QpcrOptions, QpcrResult>) {
  if (!r || r.error) return null;
  const effs = Object.entries(r.efficiencies ?? {}) as [string, any][];
  const assumed = effs.every(([, e]) => String(e.source).startsWith("assumed"));
  const st = r.per_target?.[0]?.statistics;
  const test = testSummary(st)?.name;
  const text = `Technical replicate Cq values were averaged per sample and target (replicates more than `
    + `${o.maxSpread} cycles apart and Cq above ${o.maxCq} were flagged). Expression was normalised to `
    + `${(r.reference_genes ?? []).length > 1 ? `the geometric mean of ${r.reference_genes.join(" and ")}`
      : r.reference_genes?.[0]} and expressed relative to the ${r.calibrator} group `
    + (assumed
      ? "by the 2^−ΔΔCq method (Livak & Schmittgen 2001), assuming 100% amplification efficiency. "
      : `with efficiency correction (Pfaffl 2001; Hellemans et al. 2007; efficiencies ${effs
        .map(([t, e]) => `${t} ${Number((100 * (e.efficiency - 1)).toPrecision(3))}%`).join(", ")}). `)
    + `Statistics were computed on ΔCq values${test ? ` (${test.toLowerCase()}`
      + `${st?.multiple_comparisons ? `, ${o.comparisons === "dunnett" ? "Dunnett's" : o.comparisons} post test` : ""})` : ""}; `
    + `fold changes are shown with ${Math.round(o.ciLevel * 100)}% confidence intervals back-transformed `
    + `from the ΔCq scale (asymmetric), following MIQE 2.0 (Bustin et al. 2025). `
    + `${referenceMethods(r.reference_stability, r.reference_genes ?? [])} ${controlMethods(r.controls)}${lodMethods(r.lod95, `${Math.round(o.ciLevel * 100)}%`)}Analysed in OpenDose.`
      .replace(/^ /, "");
  return <CopyableMethods text={text} />;
}
