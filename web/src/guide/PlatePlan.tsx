// "Plan an experiment…": a randomised plate layout for the planned
// groups (P-125). The engine lays the units out in randomised blocks, one
// block per plate (engine/opendose/plate_layout.py); this shows the plates,
// the balance and the seed, offers each plate's layout file (the plate map
// editor opens it), and hands the result up so the plan records the method
// and seed in the study design (guide/plateLayout.ts withLayout).
import { useState } from "react";
import { Button, NumberField, SwapLabel, useLabelSwap } from "../components/ui";
import { saveBlob } from "../export/download";
import { analyzeAsync } from "../lib/engine";
import { dims, ROW_LETTERS } from "../sheets/assays/plate/model";
import {
  balanceLine, codes, plateCsv, plateOptions, type PlateForm, type PlateLayoutResult,
} from "./plateLayout";
import { SRC } from "./sources";

export default function PlatePlan({ form, setForm, groups, perGroup, result, stale, onResult }: {
  form: PlateForm;
  setForm: (f: PlateForm) => void;
  groups: string[];
  perGroup: number | null;
  /** The layout made for the current inputs, or null. */
  result: PlateLayoutResult | null;
  /** A layout was made, but the groups, n or settings changed since. */
  stale: boolean;
  onResult: (r: PlateLayoutResult | null, key: string) => void;
}) {
  const set = (p: Partial<PlateForm>) => setForm({ ...form, ...p });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const opts = plateOptions(form, groups, perGroup);
  const make = async () => {
    if ("error" in opts) { setError(opts.error); return; }
    setBusy(true);
    try {
      const r = await analyzeAsync({ analysis: "randomize", data: {}, options: opts.options },
        { priority: "user" }) as PlateLayoutResult;
      if (r.error) {
        setError(`Could not make the layout: ${String(r.error).replace(/\.$/, "")}.`);
        onResult(null, "");
        return;
      }
      setError(null);
      if (!form.seed.trim()) setForm({ ...form, seed: String(r.seed) });
      onResult(r, JSON.stringify({ ...opts.options, seed: r.seed }));
    } catch (e) {
      setError(`Could not make the layout: ${String(e instanceof Error ? e.message : e).replace(/\.$/, "")}.`);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="plate-plan">
      <p className="wt-hint">
        Lay the units out on plates as randomised blocks: every group on every plate in equal
        numbers, wells drawn at random within each plate, so a plate, row or edge effect is not
        read as a group effect.
      </p>
      <div className="dose-plan-fields">
        <NumberField label="Plates" integer min={1} max={50} value={form.plates}
          onValueChange={(plates) => set({ plates })} />
        <NumberField label="Vehicle wells per plate" integer min={0} value={form.controls}
          onValueChange={(controls) => set({ controls })} />
        <NumberField label="Seed" integer min={0} value={form.seed} placeholder="new" autoComplete="off"
          onValueChange={(seed) => set({ seed })} />
      </div>
      <fieldset className="field-radios">
        <legend>Plate format</legend>
        {([96, 384] as const).map((f) => (
          <label key={f}><input type="radio" name="plate-plan-format" checked={form.format === f}
            onChange={() => set({ format: f })} /> {f} wells</label>
        ))}
      </fieldset>
      <label className="check-row">
        <input type="checkbox" checked={form.avoidEdges} onChange={(e) => set({ avoidEdges: e.target.checked })} />
        <span>Leave the outer wells empty (edge effects)</span>
      </label>
      <div className="inline-actions">
        <Button busy={busy} busyLabel="Making the layout…" onClick={() => void make()}>Make the layout</Button>
      </div>
      <p className="field-note" role="status">
        {error ?? (result ? `${balanceLine(result)} Seed ${result.seed}: the same seed gives the same layout, `
          + "and it goes into the study design with the plan."
          : stale ? "The groups, units or plate settings changed: make the layout again." : "")}
      </p>
      {result && <PlateGrids r={result} />}
      <p className="wt-sources">
        Sources: <a href={SRC.festing2014.url} target="_blank" rel="noreferrer">{SRC.festing2014.label}</a>;
        {" "}<a href={SRC.bailey1987.url} target="_blank" rel="noreferrer">{SRC.bailey1987.label}</a>;
        {" "}<a href={SRC.lundholt2003.url} target="_blank" rel="noreferrer">{SRC.lundholt2003.label}</a>
      </p>
    </div>
  );
}

function PlateGrids({ r }: { r: PlateLayoutResult }) {
  const [nr, nc] = dims(r.format);
  const code = codes(r);
  return (
    <div className="plate-plan-plates">
      <p className="field-note">
        Key: {r.groups.map((g, i) => `${i + 1} ${g}`).join(", ")}{r.controls ? `, V ${r.control_name}` : ""}.
      </p>
      {r.layout.map((p, k) => {
        const at = new Map(p.wells.map((w) => [w.well, w.group]));
        return (
          <div key={p.plate} className="plate-plan-plate">
            <table className="mini-grid plate-plan-grid">
              <caption>Plate {p.plate}</caption>
              <thead>
                <tr><td />{Array.from({ length: nc }, (_, c) => <th key={c} scope="col">{c + 1}</th>)}</tr>
              </thead>
              <tbody>
                {Array.from({ length: nr }, (_, rr) => (
                  <tr key={rr}>
                    <th scope="row">{ROW_LETTERS[rr]}</th>
                    {Array.from({ length: nc }, (_, c) => {
                      const g = at.get(`${ROW_LETTERS[rr]}${c + 1}`);
                      return (
                        <td key={c} title={g}>
                          {g && <><span aria-hidden="true">{code.get(g)}</span><span className="sr-only">{g}</span></>}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
            <PlateDownload r={r} k={k} />
          </div>
        );
      })}
    </div>
  );
}

function PlateDownload({ r, k }: { r: PlateLayoutResult; k: number }) {
  const done = useLabelSwap();
  return (
    <Button size="sm" variant="ghost" onClick={() => {
      saveBlob(new Blob([plateCsv(r, k)], { type: "text/csv" }), `plate-${k + 1}-layout-seed-${r.seed}.csv`);
      done.flash(`Plate ${k + 1} layout downloaded`);
    }}>
      <SwapLabel swapped={done.swapped} done="Downloaded">Download the plate {k + 1} layout</SwapLabel>
    </Button>
  );
}
