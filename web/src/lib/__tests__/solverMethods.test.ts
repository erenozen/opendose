// The methods sentence of how Y was computed for a differential or
// implicit user-defined equation (P-132). The solver objects are the
// engine's own output (opendose.api dose_response with a user_equation):
// theophylline subject 1 as an ODE (engine/tests/reference/user_ode.json,
// fitted without a stiff step), ligand depletion written implicitly with
// and without a Y range, and a stiff equation (test_user_ode.py
// test_stiff_equation_switches_to_lsoda: methods_used ["LSODA"]).
// Run: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { solverMethodsSentence } from "../userEquation.ts";

const ODE = { kind: "differential", solver: { method: "DOP853", stiff_method: "LSODA", rtol: 1e-10,
  methods_used: ["DOP853"], time_limit_s: 120.0 } };
const IMPLICIT = { kind: "implicit", solver: { method: "brentq", bracket: false, time_limit_s: 120.0 } };

test("a differential equation: numerical integration, the method and its tolerance", () => {
  assert.equal(solverMethodsSentence(ODE), "Y was obtained by numerical integration of the differential "
    + "equation (DOP853, relative tolerance 1e-10; SciPy solve_ivp).");
  const stiff = { ...ODE, solver: { ...ODE.solver, methods_used: ["LSODA"] } };
  assert.equal(solverMethodsSentence(stiff), "Y was obtained by numerical integration of the differential "
    + "equation (LSODA, as the equation was stiff; relative tolerance 1e-10; SciPy solve_ivp).");
  const both = { ...ODE, solver: { ...ODE.solver, methods_used: ["DOP853", "LSODA"] } };
  assert.match(solverMethodsSentence(both), /\(DOP853, and LSODA where the equation was stiff; relative tolerance 1e-10;/);
});

test("an implicit equation: root finding by Brent's method, in the user's Y range when given", () => {
  assert.equal(solverMethodsSentence(IMPLICIT),
    "Y was obtained at each X by root finding (Brent's method; SciPy brentq).");
  assert.equal(solverMethodsSentence({ ...IMPLICIT, solver: { ...IMPLICIT.solver, bracket: true } }),
    "Y was obtained at each X by root finding (Brent's method, in the Y range given with the equation; SciPy brentq).");
});

test("an explicit equation (no solver) or no equation adds nothing, so its methods text is unchanged", () => {
  assert.equal(solverMethodsSentence({ kind: "explicit", name: "Y = Bmax*X/(Kd + X)" }), "");
  assert.equal(solverMethodsSentence(undefined), "");
  assert.equal(solverMethodsSentence(null), "");
});
