// Clonogenic, enzyme inhibition and radioligand binding: the app-side
// models (columns, payloads, the rate equation). Run: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { clonoConditions, clonoPayload, DEFAULT_CLONO } from "../clonogenic/model.ts";
import { clonoSample } from "../clonogenic/sample.ts";
import { concentrationOf, modelRate } from "../inhibition/model.ts";
import { bindingPayload, DEFAULT_BINDING } from "../binding/model.ts";
import { bindingSample } from "../binding/sample.ts";

test("clonogenic: columns found by name, rows grouped by condition, control picked", () => {
  const t = clonoSample();
  const { idx, conditions } = clonoConditions(t, DEFAULT_CLONO);
  assert.deepEqual([idx.condition, idx.dose, idx.seeded, idx.colonies], [0, 1, 2, 3]);
  assert.deepEqual(conditions.map((c) => [c.name, c.rows.length]), [["Control", 15], ["+ Drug", 15]]);
  assert.deepEqual(conditions[0].rows[0], { dose: 0, seeded: 200, colonies: 131 });
  assert.equal(clonoPayload(t, { ...DEFAULT_CLONO, control: "+ Drug" }).options.control_index, 1);
});

test("inhibition: concentration from the title; competitive rate", () => {
  assert.equal(concentrationOf("5 µM"), 5);
  assert.equal(concentrationOf("1e-3 mM"), 0.001);
  assert.equal(concentrationOf("control"), null);
  const p = { Vmax: 100, Km: 8, Ki: 6, Alpha: 1e9 };
  assert.equal(modelRate("competitive_inhibition", p, 8, 0), 50);
  assert.ok(Math.abs(modelRate("mixed_model_inhibition", p, 8, 6) - modelRate("competitive_inhibition", p, 8, 6)) < 1e-6);
});

test("binding payload: saturation picks total / nonspecific; competition sends [L] and Kd", () => {
  const t = bindingSample();
  const s = bindingPayload(t, DEFAULT_BINDING);
  assert.deepEqual(s.options, { kind: "saturation", total: 0, nonspecific: 1 });
  assert.equal(s.data.datasets.length, 2);
  const c = bindingPayload(t, { ...DEFAULT_BINDING, kind: "competition", hotConc: "1", hotKd: "2" });
  assert.deepEqual(c.options, { kind: "competition", hot_nm: 1, hot_kd_nm: 2 });
});
