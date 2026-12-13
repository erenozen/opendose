"""Reference values for P-129 (generalized linear mixed model with one
random intercept): engine/tests/test_glmm.py, the e2e step and the
ui-stage fixture.

R is not installed, so lme4::glmer and GLMMadaptive cannot be run. The
oracles are:

1. The fit lme4 prints in its GLMM vignette: Ly, Christensen, Bates,
   Maechler & Bolker, "Fitting generalized linear mixed-effects models
   using lme4" (lme4 vignette "glmer", PDF built 2026-07-15 from the CRAN
   lme4 sources, section 2, page 9), model m1:

     glmer(cbind(incidence, size - incidence) ~ period + (1 | herd),
           cbpp, binomial)
          AIC      BIC    logLik -2*log(L) df.resid
      194.053  204.180   -92.027   184.053       51
     herd (Intercept) Std.Dev. 0.642; 56 obs, 15 herds
     (Intercept) -1.398  period2 -0.992  period3 -1.128  period4 -1.580

   The vignette prints no standard errors for this model, so none are
   pinned from it. These printed values are copied into PRINTED below
   (they are typed in, not computed).

2. An independent implementation in this file, written apart from
   opendose/glmm.py: the marginal likelihood of each herd computed by
   adaptive numerical integration (scipy.integrate.quad over the random
   effect b ~ N(0, sigma^2), no Gauss-Hermite rule), maximised with
   Nelder-Mead over (beta, log sigma): the exact maximum-likelihood fit,
   which glmer approaches as nAGQ grows (the engine's nAGQ = 25 is
   checked against it). And a Laplace approximation written here from
   the conditional mode found by scipy.optimize.minimize_scalar and the
   analytic curvature, maximised the same way (the engine's nAGQ = 1 is
   checked against it). Standard errors: the beta block of 2 H^-1, H the
   Hessian of the deviance in (beta, sigma) by Richardson-extrapolated
   central differences, as lme4's vcov (use.hessian = TRUE).

   statsmodels' BinomialBayesMixedGLM / PoissonBayesMixedGLM are
   variational Bayes fits (posterior means), not glmer's maximum
   likelihood, so they are NOT used as an oracle.

3. statsmodels GLM (Binomial / Poisson) for the model without the random
   intercept: the log-likelihood the boundary test compares with.

Data:
- cbpp: contagious bovine pleuropneumonia, 15 herds x up to 4 periods
  (Lesnoff et al. 2004; lme4::cbpp), engine/tests/fixtures/lme4_cbpp.csv
  from the Rdatasets copy of lme4 (vincentarelbundock.github.io/Rdatasets,
  csv/lme4/cbpp.csv).
- counts: a Poisson GLMM made up here (seeded): 8 animals x 2 treatments
  x 3 fields, cells counted per field, with an exposure (area counted)
  per field.

Run from the repository root:
  /home/eren/opendose/.venv/bin/python engine/tests/reference/glmm_cbpp.py
"""
import csv
import json
import math
import os

import numpy as np
import statsmodels.api as sm
from scipy import integrate, optimize, special, stats

HERE = os.path.dirname(__file__)
FIX = os.path.join(HERE, "..", "fixtures", "lme4_cbpp.csv")

PRINTED = {
    "source": "lme4 vignette 'Fitting generalized linear mixed-effects "
              "models using lme4' (Ly, Christensen, Bates, Maechler, "
              "Bolker), section 2, p. 9, model m1",
    "aic": 194.053, "bic": 204.180, "log_likelihood": -92.027,
    "deviance": 184.053, "df_residual": 51, "herd_sd": 0.642,
    "n_obs": 56, "n_herds": 15,
    "fixed": {"(Intercept)": -1.398, "period: 2": -0.992,
              "period: 3": -1.128, "period: 4": -1.580},
}


def load_cbpp():
    rows = list(csv.DictReader(open(FIX)))
    return {
        "herd": [int(r["herd"]) for r in rows],
        "incidence": [int(r["incidence"]) for r in rows],
        "size": [int(r["size"]) for r in rows],
        "period": [int(r["period"]) for r in rows],
    }


def make_counts():
    rng = np.random.default_rng(20261124)
    animal, treat, area, count = [], [], [], []
    b = rng.normal(0, 0.45, 8)
    for a in range(8):
        tr = "Drug" if a % 2 else "Vehicle"
        for _ in range(3):
            ar = float(np.round(rng.uniform(0.5, 2.0), 2))
            mu = ar * math.exp(2.3 + (-0.6 if tr == "Drug" else 0.0) + b[a])
            animal.append(f"M{a + 1}")
            treat.append(tr)
            area.append(ar)
            count.append(int(rng.poisson(mu)))
    return {"animal": animal, "treatment": treat, "area": area, "cells": count}


# ------------------------------------------------- independent likelihoods

class Data:
    def __init__(self, family, y, m, X, off, g):
        self.family, self.y, self.X = family, np.asarray(y, float), np.asarray(X, float)
        self.m = None if m is None else np.asarray(m, float)
        self.off = np.zeros(len(self.y)) if off is None else np.asarray(off, float)
        self.g = np.asarray(g)
        self.groups = [np.flatnonzero(self.g == k) for k in np.unique(self.g)]
        if family == "binomial":
            self.logc = special.gammaln(self.m + 1) - special.gammaln(self.y + 1) \
                - special.gammaln(self.m - self.y + 1)
        else:
            self.logc = -special.gammaln(self.y + 1)

    def logf(self, idx, eta):
        y = self.y[idx]
        if self.family == "binomial":
            return float(np.sum(self.logc[idx] + y * eta - self.m[idx] * np.logaddexp(0.0, eta)))
        return float(np.sum(self.logc[idx] + y * eta - np.exp(eta)))

    def curvature(self, idx, eta):
        if self.family == "binomial":
            p = 1 / (1 + np.exp(-eta))
            return float(np.sum(self.m[idx] * p * (1 - p)))
        return float(np.sum(np.exp(eta)))

    def score(self, idx, eta):
        """d log f / d b: sum of y - mean."""
        mu = self.m[idx] / (1 + np.exp(-eta)) if self.family == "binomial" else np.exp(eta)
        return float(np.sum(self.y[idx] - mu))

    def mode(self, idx, lin, sigma):
        """The conditional mode of b: Brent's method (scipy), then Newton
        steps on the analytic score to full precision (Brent stops near
        sqrt(machine epsilon), which is too coarse for the Laplace
        curvature term's finite differences)."""
        def nlp(b):
            return -(self.logf(idx, lin + b) - 0.5 * b * b / sigma ** 2)
        b = optimize.minimize_scalar(nlp, bracket=(-1.0, 1.0), tol=1e-12).x
        for _ in range(4):
            b += (self.score(idx, lin + b) - b / sigma ** 2) / (
                self.curvature(idx, lin + b) + 1 / sigma ** 2)
        return b


def exact_loglik(d, beta, sigma):
    """Sum over groups of log integral f(y | b) N(b; 0, sigma^2) db by
    scipy.integrate.quad, centred on the group's conditional mode."""
    lin = d.X @ beta + d.off
    total = 0.0
    for idx in d.groups:
        def nlp(b):
            return -(d.logf(idx, lin[idx] + b) - 0.5 * b * b / sigma ** 2)
        mode = d.mode(idx, lin[idx], sigma)
        c = -nlp(mode)
        # the integrand is log-concave around its mode with curvature
        # >= 1 / sigma^2, so +- 40 sigma holds all of its mass
        half = 40.0 * sigma
        val, _ = integrate.quad(lambda b: math.exp(-nlp(b) - c), mode - half, mode + half,
                                points=[mode], epsabs=1e-13, epsrel=1e-11, limit=200)
        total += c + math.log(val) - 0.5 * math.log(2 * math.pi * sigma ** 2)
    return total


def laplace_loglik(d, beta, sigma):
    """Laplace on the b scale: log f(y | b~) - b~^2 / (2 sigma^2) - log
    sigma - log(sum w + 1 / sigma^2) / 2."""
    lin = d.X @ beta + d.off
    total = 0.0
    for idx in d.groups:
        def nlp(b):
            return -(d.logf(idx, lin[idx] + b) - 0.5 * b * b / sigma ** 2)
        mode = d.mode(idx, lin[idx], sigma)
        curv = d.curvature(idx, lin[idx] + mode) + 1 / sigma ** 2
        total += -nlp(mode) - math.log(sigma) - 0.5 * math.log(curv)
    return total


def fit(d, ll, start, xatol=1e-9):
    def dev(par):
        return -2 * ll(d, par[:-1], math.exp(par[-1]))
    res = optimize.minimize(dev, start, method="Nelder-Mead",
                            options={"xatol": xatol, "fatol": 1e-11, "maxiter": 40000,
                                     "maxfev": 80000, "adaptive": True})
    x = res.x
    p = x.size - 1
    # Hessian in (beta, sigma) by Richardson-extrapolated central differences
    par = np.concatenate([x[:-1], [math.exp(x[-1])]])

    def dev2(q):
        return -2 * ll(d, q[:-1], q[-1])

    def hess(h):
        k = par.size
        H = np.zeros((k, k))
        f0 = dev2(par)
        for i in range(k):
            ei = np.zeros(k); ei[i] = h
            H[i, i] = (dev2(par + ei) - 2 * f0 + dev2(par - ei)) / h ** 2
            for j in range(i):
                ej = np.zeros(k); ej[j] = h
                H[i, j] = H[j, i] = (dev2(par + ei + ej) - dev2(par + ei - ej)
                                     - dev2(par - ei + ej) + dev2(par - ei - ej)) / (4 * h * h)
        return H
    H = (4 * hess(1e-3) - hess(2e-3)) / 3
    V = 2 * np.linalg.inv(H)[:p, :p]
    return {"beta": x[:-1].tolist(), "sd": math.exp(x[-1]), "deviance": float(res.fun),
            "se": np.sqrt(np.diag(V)).tolist(), "vcov": V.tolist(), "evaluations": int(res.nfev)}


def main():
    out = {"printed": PRINTED}

    # ---------------- cbpp (binomial)
    c = load_cbpp()
    per = np.array(c["period"]) - 1
    X = np.column_stack([np.ones(len(per))] + [(per == k).astype(float) for k in (1, 2, 3)])
    d = Data("binomial", c["incidence"], c["size"], X, None, c["herd"])
    glm = sm.GLM(np.column_stack([c["incidence"], np.subtract(c["size"], c["incidence"])]),
                 X, family=sm.families.Binomial()).fit()
    start = np.concatenate([glm.params, [math.log(0.5)]])
    lap = fit(d, laplace_loglik, start)
    ex = fit(d, exact_loglik, np.concatenate([lap["beta"], [math.log(lap["sd"])]]), xatol=1e-7)
    names = ["(Intercept)", "period: 2", "period: 3", "period: 4"]
    # Wald chi-square of period (3 df) from the Laplace fit's covariance:
    # the period coefficients against 0 (treatment coding, one factor)
    b = np.array(lap["beta"])[1:]
    V = np.array(lap["vcov"])[1:, 1:]
    chi2 = float(b @ np.linalg.solve(V, b))
    lap["period_wald"] = {"chi2": chi2, "df": 3, "p": float(stats.chi2.sf(chi2, 3))}
    for f in (lap, ex):
        f["names"] = names
        f["log_likelihood"] = -f["deviance"] / 2
        f["aic"] = f["deviance"] + 10
        f["bic"] = f["deviance"] + 5 * math.log(56)
    out["cbpp"] = {"laplace": lap, "exact_ml": ex,
                   "glm_log_likelihood": float(glm.llf),
                   "glm_params": glm.params.tolist()}

    # ---------------- counts (Poisson with exposure)
    k = make_counts()
    tr = np.array([1.0 if t == "Drug" else 0.0 for t in k["treatment"]])
    X = np.column_stack([np.ones(tr.size), tr])
    off = np.log(np.array(k["area"]))
    d = Data("poisson", k["cells"], None, X, off, k["animal"])
    glm = sm.GLM(np.array(k["cells"], float), X, family=sm.families.Poisson(), offset=off).fit()
    start = np.concatenate([glm.params, [math.log(0.5)]])
    lap = fit(d, laplace_loglik, start)
    ex = fit(d, exact_loglik, np.concatenate([lap["beta"], [math.log(lap["sd"])]]), xatol=1e-7)
    for f in (lap, ex):
        f["names"] = ["(Intercept)", "treatment: Drug"]
        f["log_likelihood"] = -f["deviance"] / 2
    out["counts"] = {"data": k, "laplace": lap, "exact_ml": ex,
                     "glm_log_likelihood": float(glm.llf),
                     "glm_params": glm.params.tolist(), "glm_se": glm.bse.tolist()}

    path = os.path.join(HERE, "glmm_cbpp.json")
    with open(path, "w") as fh:
        json.dump(out, fh, indent=1)
    print(json.dumps({kk: {m: (v["beta"], v["sd"], v["se"], v["deviance"]) for m, v in out[kk].items()
                           if isinstance(v, dict) and "beta" in v} for kk in ("cbpp", "counts")}, indent=1))


if __name__ == "__main__":
    main()
