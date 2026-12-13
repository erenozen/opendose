// Unit tests for the generalized linear mixed model's words and tables
// (P-129). Run: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  approximationPhrase, glmmDesignNote, glmmFixedMatrix, glmmMethodsText, modelTitle, ratioName,
} from "../glmmModel.ts";

// The shape of engine/opendose/glmm.py's result: lme4's cbpp, Laplace
// (values from engine/tests/test_glmm.py's fit, rounded).
const cbpp = {
  analysis: "glmm", family: "binomial", outcome: "incidence", totals: "size", exposure: null, group: "herd",
  formula: "cbind(incidence, size - incidence) ~ period + (1 | herd)", n_agq: 1,
  n_values: 56, n_groups: 15, total: 99, total_counted: 842, ratio_key: "odds_ratio",
  factor_names: ["period"], covariates: [],
  fixed_effects: [
    { term: "(Intercept)", estimate: -1.39853, se: 0.23247, z: -6.016, p: 1.79e-9, ci: [-1.854, -0.943] },
    { term: "period: 2", estimate: -0.99233, se: 0.30664, z: -3.236, p: 0.00121, ci: [-1.593, -0.391],
      odds_ratio: 0.37069, odds_ratio_ci: [0.2032, 0.6763] },
  ],
  term_tests: [{ term: "period", chi2: 24.9486, df: 3, p: 1.58e-5 }],
  random_effects: [{ group: "herd", coefficient: "(Intercept)", variance: 0.4125, sd: 0.64226, n_levels: 15 }],
  boundary: false, converged: true,
};

test("titles and phrases follow the family and the approximation", () => {
  assert.equal(modelTitle(cbpp), "Binomial mixed model of incidence out of size");
  assert.equal(modelTitle({ ...cbpp, totals: null }), "Binomial (logistic) mixed model of incidence (0 or 1)");
  assert.equal(modelTitle({ family: "poisson", outcome: "cells", exposure: "area" }),
    "Poisson mixed model of cells per unit of area");
  assert.equal(ratioName(cbpp), "Odds ratio");
  assert.equal(ratioName({ family: "poisson" }), "Rate ratio");
  assert.equal(approximationPhrase(cbpp), "the Laplace approximation");
  assert.equal(approximationPhrase({ n_agq: 25 }), "adaptive Gauss-Hermite quadrature with 25 points");
});

test("design note counts rows, what was counted and the groups", () => {
  assert.match(glmmDesignNote(cbpp), /^56 rows \(99 positive of 842 counted\) from 15 herd groups: /);
  assert.match(glmmDesignNote({ ...cbpp, family: "poisson", totals: null, total: 1200, n_groups: 1 }),
    /\(1200 counted in all\) from 1 herd group: .* a rate that differs/);
});

test("methods text names the model, approximation, tests and variance", () => {
  const t = glmmMethodsText(cbpp);
  assert.match(t, /^The number positive \(incidence\) out of the number counted \(size\) was analysed with a binomial/);
  assert.match(t, /period as a fixed effect and a random intercept for each herd/);
  assert.match(t, /maximum likelihood with the Laplace approximation on 56 rows from 15 herd groups/);
  assert.match(t, /period: χ²\(3\) = 24\.95, P < 0\.0001/);
  assert.match(t, /herd variance 0\.4125 \(SD 0\.6423\) on the log-odds scale/);
  assert.doesNotMatch(t, /singular/);
  const b = glmmMethodsText({ ...cbpp, boundary: true, converged: false });
  assert.match(b, /The fit was singular \(the herd variance at zero\)\. The optimisation did not converge\./);
});

test("fixed-effects matrix carries the ratio and its CI, blank for the intercept", () => {
  const m = glmmFixedMatrix(cbpp);
  assert.deepEqual(m[0], ["Term", "Estimate", "SE", "z", "P", "CI lower", "CI upper", "Odds ratio",
    "Odds ratio CI lower", "Odds ratio CI upper"]);
  assert.deepEqual(m[1].slice(7), ["", "", ""]);
  assert.deepEqual(m[2], ["period: 2", "-0.99233", "0.30664", "-3.236", "0.00121", "-1.593", "-0.391", "0.37069",
    "0.2032", "0.6763"]);
});
