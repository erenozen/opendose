// User-equation constraints to the engine (lib/userEquation.ts).
// Run: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { constraintsPayload, type UserEquationDef } from "../userEquation.ts";

test("constraints between parameters go to the engine as '>Other' / '<Other'", () => {
  const def = { id: "", name: "", text: "Y=A*exp(-Kfast*X)+B*exp(-Kslow*X)", xIsLog: false, rules: {},
    transforms: [], constraints: {
      Kfast: { kind: "aboveParam", value: "Kslow", min: "", max: "" },
      Kslow: { kind: "belowParam", value: "Kfast", min: "", max: "" },
      B: { kind: "belowParam", value: "", min: "", max: "" } } } as UserEquationDef;
  assert.deepEqual(constraintsPayload(def), { Kfast: ">Kslow", Kslow: "<Kfast" });
});
