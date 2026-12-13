"""Generalized linear mixed model for counts and proportions with one
random intercept: binomial (logit link; positives out of counted, or a
0/1 outcome) or Poisson (log link, an optional exposure as offset), with
the grouping column (experiment, animal, litter, herd) as a random
intercept.

Model (lme4 notation; Bates, Maechler, Bolker & Walker 2015, J Stat
Softw 67(1); Ly, Christensen, Bates, Maechler & Bolker, "Fitting
generalized linear mixed-effects models using lme4", lme4 vignette,
sections 2 and 3):

    cbind(y, m - y) ~ A * B + x + (1 | g)        (binomial)
    y ~ A * B + x + offset(log(t)) + (1 | g)     (Poisson)

with eta_i = X_i beta + o_i + theta u_g, u_g ~ N(0, 1), so the random
intercept b_g = theta u_g has variance sigma^2 = theta^2. The groups are
independent, so the likelihood is a product of one-dimensional integrals
(the vignette's eq. 20 to 22):

    L_g = integral prod_i f(y_i | u) phi(u) du = integral exp(-h_g(u)) du
          / sqrt(2 pi),
    h_g(u) = -sum_i log f(y_i | u) + u^2 / 2.

The conditional mode u~_g minimises h_g (Newton steps, the scalar case of
lme4's PIRLS); with the canonical links h_g''(u) = theta^2 sum_i w_i + 1,
w_i = m_i p_i (1 - p_i) (binomial) or mu_i (Poisson). The Laplace
approximation (lme4's default, nAGQ = 1) is

    log L_g ~ -h_g(u~) - log h_g''(u~) / 2,

and adaptive Gauss-Hermite quadrature with k nodes (nAGQ = k, the
vignette's section 3, eq. 23 and 24; Pinheiro & Bates 1995, J Comput
Graph Stat 4:12) centres and scales the Gauss-Hermite rule on the
conditional mode and curvature, s = h_g''(u~)^(-1/2):

    L_g ~ sqrt(2) s sum_k w_k exp(x_k^2 - h_g(u~ + sqrt(2) s x_k))
          / sqrt(2 pi).

With k = 1 the rule is the Laplace approximation. The deviance -2 log L
is minimised over (beta, theta) jointly with theta >= 0 (as glmer's
second stage), so the fixed effects are the maximum-likelihood ones
under the chosen approximation. log f includes the binomial coefficient
and log y!, so the log-likelihood, AIC and BIC are those lme4 prints.

Standard errors: as lme4 (glmerControl(calc.derivs = TRUE),
use.hessian = TRUE), from the finite-difference Hessian H of the
deviance in (theta, beta): Var(beta) = the beta block of 2 H^-1. A
variance estimated at zero (theta below 1e-4, lme4's isSingular
tolerance) is a boundary ("singular") fit; the SEs are then those of the
model without the random intercept (the beta block of the Hessian with
theta held at zero), and the result says so. Convergence is lme4's
relative-gradient check (H^-1 g, tolerance 0.002) at the optimum.

Tests and intervals: Wald z for each coefficient and Wald confidence
intervals (lme4's confint(method = "Wald")); odds or rate ratios are
their exponentials. Each term is tested by a Wald chi-square on the cell
means of the factors on the link scale (a main effect: equal marginal
means averaged over the other factor; the interaction: every 2 x 2
difference of differences; a covariate: its slope), which does not
depend on the coding (car::Anova(type = 3) with sum-to-zero contrasts
gives the same chi-square). The random intercept is tested against the
model without it by the likelihood ratio with the halved chi-square(1)
P value, as the variance 0 lies on the boundary (Self & Liang 1987,
JASA 82:605). Fixed effects use treatment coding (the first level is
the reference), so the coefficient table is the one glmer prints.

Means: the predicted proportion (or rate) of each factor level and cell
at a typical group (random intercept 0) with its Wald interval, back-
transformed from the link scale. These are conditional on the group,
not population-averaged.

Dispersion: Pearson chi-square of the conditional residuals over the
residual df (n - p - 1), the usual rough check of a GLMM for extra-
binomial or extra-Poisson variation (Bolker et al. 2009, Trends Ecol
Evol 24:127, box 3); it is approximate and stated as such.

Covariates are scaled to unit SD before fitting and the estimates scaled
back, so the fit does not depend on their units.

Only numpy and scipy are used, so the module runs under Pyodide.
"""

from __future__ import annotations

import math
from itertools import product

import numpy as np
from scipy import optimize, special, stats

from .mixed_nested import _label, _missing, _num, _order

SINGULAR_TOL = 1e-4
GRAD_TOL = 2e-3
MAX_AGQ = 25
_LOG_SQRT_2PI = 0.5 * math.log(2.0 * math.pi)

SOURCES = ("Bates et al. 2015, J Stat Softw 67(1) (lme4); Ly, Christensen, "
           "Bates, Maechler & Bolker, 'Fitting generalized linear mixed-"
           "effects models using lme4' (lme4 vignette); Pinheiro & Bates "
           "1995, J Comput Graph Stat 4:12 (adaptive Gauss-Hermite); Self "
           "& Liang 1987, JASA 82:605 (boundary test)")


# ------------------------------------------------------------- the fit

class _Problem:
    """The data of one GLMM: y, m (binomial trials; None for Poisson),
    X, offset, group codes; deviance under Laplace / AGQ."""

    def __init__(self, family, y, m, X, offset, groups, n_agq):
        self.family = family
        self.y = np.asarray(y, float)
        self.m = None if m is None else np.asarray(m, float)
        self.X = np.asarray(X, float)
        self.off = np.zeros(self.y.size) if offset is None else np.asarray(offset, float)
        self.g = np.asarray(groups, int)
        self.G = int(self.g.max()) + 1
        self.n, self.p = self.X.shape
        self.n_agq = int(n_agq)
        x, w = np.polynomial.hermite.hermgauss(self.n_agq)
        self.gh_x, self.gh_logw = x, np.log(w)
        if family == "binomial":
            self.const = float(np.sum(special.gammaln(self.m + 1)
                                      - special.gammaln(self.y + 1)
                                      - special.gammaln(self.m - self.y + 1)))
        else:
            self.const = float(-np.sum(special.gammaln(self.y + 1)))
        self._u = np.zeros(self.G)

    def _sum(self, v):
        return np.bincount(self.g, weights=v, minlength=self.G)

    def loglik_rows(self, eta):
        """log f(y_i | eta_i) without the constant."""
        if self.family == "binomial":
            return self.y * eta - self.m * np.logaddexp(0.0, eta)
        return self.y * eta - np.exp(np.minimum(eta, 700.0))

    def mean_weight(self, eta):
        if self.family == "binomial":
            p = special.expit(eta)
            return self.m * p, self.m * p * (1.0 - p)
        mu = np.exp(np.minimum(eta, 700.0))
        return mu, mu

    def h(self, u, lin, theta):
        """h_g(u) for every group (without the constant)."""
        eta = lin + theta * u[self.g]
        return -self._sum(self.loglik_rows(eta)) + 0.5 * u * u

    def modes(self, lin, theta):
        """Conditional modes u~ and curvatures h''(u~) of every group."""
        u = self._u.copy() if theta > 0 else np.zeros(self.G)
        if theta == 0:
            return u, np.ones(self.G)
        hu = self.h(u, lin, theta)
        for _ in range(100):
            mu, w = self.mean_weight(lin + theta * u[self.g])
            grad = -theta * self._sum(self.y - mu) + u
            curv = theta * theta * self._sum(w) + 1.0
            step = grad / curv
            t = np.ones(self.G)
            for _ in range(30):
                un = u - t * step
                hn = self.h(un, lin, theta)
                bad = hn > hu + 1e-12 * (1.0 + np.abs(hu))
                if not bad.any():
                    break
                t = np.where(bad, t / 2.0, t)
            u, hu = un, hn
            if np.max(np.abs(t * step)) < 1e-10:
                break
        self._u = u
        _, w = self.mean_weight(lin + theta * u[self.g])
        return u, theta * theta * self._sum(w) + 1.0

    def loglik(self, beta, theta):
        """Log-likelihood (Laplace or adaptive Gauss-Hermite)."""
        lin = self.X @ beta + self.off
        theta = abs(float(theta))
        u, curv = self.modes(lin, theta)
        if theta == 0:
            return float(self.loglik_rows(lin).sum()) + self.const
        s = 1.0 / np.sqrt(curv)
        if self.n_agq == 1:
            per = -self.h(u, lin, theta) + np.log(s)
        else:
            terms = []
            for xk, lwk in zip(self.gh_x, self.gh_logw):
                uk = u + math.sqrt(2.0) * s * xk
                terms.append(lwk + xk * xk - self.h(uk, lin, theta))
            per = (special.logsumexp(np.array(terms), axis=0)
                   + np.log(math.sqrt(2.0) * s) - _LOG_SQRT_2PI)
        return float(per.sum()) + self.const

    def deviance(self, par):
        return -2.0 * self.loglik(par[:-1], par[-1])


def _glm_start(prob):
    """Fixed effects without the random intercept (IRLS), the start."""
    X, y = prob.X, prob.y
    if prob.family == "binomial":
        p0 = (y + 0.5) / (prob.m + 1.0)
        eta = np.log(p0 / (1 - p0)) - prob.off
    else:
        eta = np.log(y + 0.5) - prob.off
    beta = np.linalg.lstsq(X, eta, rcond=None)[0]
    for _ in range(50):
        e = X @ beta + prob.off
        mu, w = prob.mean_weight(e)
        w = np.maximum(w, 1e-10)
        z = e - prob.off + (y - mu) / w
        new = np.linalg.lstsq(X * np.sqrt(w)[:, None], z * np.sqrt(w), rcond=None)[0]
        if np.max(np.abs(new - beta)) < 1e-10:
            beta = new
            break
        beta = new
    return beta


def _hessian(f, x, steps):
    """Central-difference Hessian of f at x."""
    k = x.size
    H = np.zeros((k, k))
    f0 = f(x)
    for i in range(k):
        ei = np.zeros(k)
        ei[i] = steps[i]
        H[i, i] = (f(x + ei) - 2 * f0 + f(x - ei)) / steps[i] ** 2
        for j in range(i):
            ej = np.zeros(k)
            ej[j] = steps[j]
            H[i, j] = H[j, i] = (f(x + ei + ej) - f(x + ei - ej)
                                 - f(x - ei + ej) + f(x - ei - ej)) / (
                                     4 * steps[i] * steps[j])
    return H


def _gradient(f, x, steps):
    g = np.zeros(x.size)
    for i in range(x.size):
        e = np.zeros(x.size)
        e[i] = steps[i]
        g[i] = (f(x + e) - f(x - e)) / (2 * steps[i])
    return g


def _optimise(prob, beta0, thetas=(1.0, 0.3)):
    """Minimise the deviance over (beta, theta >= 0)."""
    best = None
    for th0 in thetas:
        prob._u = np.zeros(prob.G)
        x0 = np.concatenate([beta0, [th0]])
        bounds = [(None, None)] * prob.p + [(0.0, None)]
        try:
            res = optimize.minimize(prob.deviance, x0, method="L-BFGS-B",
                                    bounds=bounds,
                                    options={"maxiter": 2000, "ftol": 1e-14,
                                             "gtol": 1e-9, "maxfun": 20000})
        except (FloatingPointError, ValueError):
            continue
        if not np.isfinite(res.fun):
            continue
        if best is None or res.fun < best.fun:
            best = res
    if best is None:
        raise ValueError("the mixed model could not be fitted (the "
                         "likelihood is not finite at any start)")
    # polish: Nelder-Mead in the interior from the L-BFGS-B optimum
    x = best.x.copy()
    if x[-1] > SINGULAR_TOL:
        nm = optimize.minimize(prob.deviance, x, method="Nelder-Mead",
                               options={"xatol": 1e-9, "fatol": 1e-12,
                                        "maxiter": 20000, "maxfev": 40000,
                                        "adaptive": True})
        if nm.fun < best.fun:
            x = nm.x.copy()
            x[-1] = abs(x[-1])
    return x


# ------------------------------------------------------------ the model

def fit_glmm(family, y, m, factors, covariates, group_codes, *,
             offset=None, n_agq=1, ci_level=0.95, interaction=True,
             group_word="group", group_labels=None) -> dict:
    """family: "binomial" | "poisson"; y: positives (binomial) or counts;
    m: number counted per row (binomial; ones for a 0/1 outcome);
    factors: [(name, codes, levels)] (0 to 2); covariates: [(name,
    values)]; group_codes: the random-intercept groups; offset: log
    exposure per row (Poisson) or None; n_agq: 1 (Laplace) or the number
    of adaptive Gauss-Hermite nodes."""
    if family not in ("binomial", "poisson"):
        raise ValueError("family must be 'binomial' or 'poisson'")
    n_agq = int(n_agq)
    if not 1 <= n_agq <= MAX_AGQ:
        raise ValueError(f"nAGQ must be 1 (Laplace) to {MAX_AGQ}")
    y = np.asarray(y, float)
    n = y.size
    warnings = []
    g = np.unique(np.asarray(group_codes), return_inverse=True)[1]
    G = int(g.max()) + 1 if n else 0
    if G < 2:
        raise ValueError(f"need at least 2 levels of {group_word} (the "
                         "grouping column)")
    if family == "binomial":
        m = np.asarray(m, float)
        if np.any(y < 0) or np.any(m <= 0) or np.any(y > m):
            raise ValueError("each row needs 0 or more positives out of 1 "
                             "or more counted, never more positives than "
                             "counted")
        if np.any(y != np.round(y)) or np.any(m != np.round(m)):
            raise ValueError("the positives and the number counted must be "
                             "whole numbers (counts, not percentages)")
        if y.sum() == 0:
            raise ValueError("no row has a positive: there is no proportion "
                             "to model")
        if y.sum() == m.sum():
            raise ValueError("every one counted is positive: there is no "
                             "proportion to model")
    else:
        m = None
        if np.any(y < 0) or np.any(y != np.round(y)):
            raise ValueError("Poisson counts must be whole numbers of 0 or "
                             "more")
        if y.sum() == 0:
            raise ValueError("every count is 0: there is no rate to model")

    active = [(nm, np.asarray(c, int), lv) for nm, c, lv in factors
              if len(lv) >= 2]
    for nm, _, lv in factors:
        if len(lv) < 2:
            warnings.append(f"{nm} has a single level and is left out of "
                            "the model.")
    if len(active) > 2:
        raise ValueError("at most two factors")
    covs = []
    for nm, vals in covariates:
        v = np.asarray(vals, float)
        sd = float(v.std())
        if not sd > 0:
            raise ValueError(f"covariate {nm} has the same value in every "
                             "row, so its slope cannot be estimated")
        covs.append((nm, v, sd))

    levels = [lv for _, _, lv in active]
    cells = list(product(*[range(len(lv)) for lv in levels])) if active else []
    codes_all = [c for _, c, _ in active]
    # every cell needs data, and some positives and some negatives
    # (otherwise its log odds or log rate is infinite: separation)
    for cell in cells:
        sel = np.all([codes_all[f] == i for f, i in enumerate(cell)], axis=0)
        name = " / ".join(f"{active[f][0]} {levels[f][i]}" for f, i in enumerate(cell))
        if not sel.any():
            raise ValueError(f"every combination of the factors needs data; "
                             f"empty: {name}")
        if y[sel].sum() == 0:
            what = "positives" if family == "binomial" else "counts"
            raise ValueError(f"{name}: every row has 0 {what}, so its "
                             f"{'odds are' if family == 'binomial' else 'rate is'} "
                             "0 and its ratio cannot be estimated "
                             "(separation). Pool or drop that level.")
        if family == "binomial" and y[sel].sum() == m[sel].sum():
            raise ValueError(f"{name}: every one counted is positive, so its "
                             "odds are infinite (separation). Pool or drop "
                             "that level.")

    names, cols, scale = ["(Intercept)"], [np.ones(n)], [1.0]
    term_cols, dummies = [], []
    for nm, c, lv in active:
        D = np.column_stack([(c == i).astype(float) for i in range(1, len(lv))])
        dummies.append(D)
        k0 = len(cols)
        for i in range(1, len(lv)):
            cols.append(D[:, i - 1])
            names.append(f"{nm}: {lv[i]}")
            scale.append(1.0)
        term_cols.append(list(range(k0, len(cols))))
    inter_cols = []
    if len(active) == 2 and interaction:
        (na, _, la), (nb, _, lb) = active
        for i in range(1, len(la)):
            for j in range(1, len(lb)):
                cols.append(dummies[0][:, i - 1] * dummies[1][:, j - 1])
                names.append(f"{na}: {la[i]} × {nb}: {lb[j]}")
                scale.append(1.0)
                inter_cols.append(len(cols) - 1)
    cov_cols = {}
    for nm, v, sd in covs:
        cols.append(v / sd)
        names.append(nm)
        scale.append(sd)
        cov_cols[nm] = len(cols) - 1
    X = np.column_stack(cols)
    p = X.shape[1]
    if np.linalg.matrix_rank(X) < p:
        raise ValueError("the fixed effects are confounded (a covariate is "
                         "a combination of the factors or of another "
                         "covariate): remove one")
    if n - p - 1 < 1:
        raise ValueError(f"too few rows ({n}) for {p} fixed effects and the "
                         "random intercept")

    prob = _Problem(family, y, m, X, offset, g, n_agq)
    beta0 = _glm_start(prob)
    x = _optimise(prob, beta0)
    boundary = bool(x[-1] <= SINGULAR_TOL)
    if boundary:
        x[-1] = 0.0
    dev = prob.deviance(x)

    # Hessian of the deviance in (beta, theta), lme4's vcov
    steps = 1e-4 * np.maximum(np.abs(x), 1.0)
    f = prob.deviance
    if boundary:
        Hb = _hessian(lambda b: f(np.concatenate([b, [0.0]])), x[:-1], steps[:-1])
        grad = _gradient(lambda b: f(np.concatenate([b, [0.0]])), x[:-1], steps[:-1])
        H = Hb
    else:
        H = _hessian(f, x, steps)
        grad = _gradient(f, x, steps)
    H = (H + H.T) / 2.0
    try:
        evals = np.linalg.eigvalsh(H)
        pd_ok = bool(evals.min() > 0)
        Hinv = np.linalg.inv(H)
    except np.linalg.LinAlgError:
        pd_ok, Hinv = False, None
    if Hinv is not None and pd_ok:
        rel = Hinv @ grad
        converged = bool(np.max(np.abs(rel)) < GRAD_TOL)
        conv_msg = (f"relative gradient {np.max(np.abs(rel)):.2g}"
                    + ("" if converged else f" above {GRAD_TOL:g}"))
    else:
        converged, conv_msg = False, "the Hessian is not positive definite"
    if Hinv is None or not pd_ok:
        # fall back to the beta block alone (conditional on theta)
        Hb = _hessian(lambda b: f(np.concatenate([b, [x[-1]]])), x[:-1], steps[:-1])
        Vs = 2.0 * np.linalg.pinv((Hb + Hb.T) / 2.0)
    else:
        Vs = 2.0 * Hinv[:p, :p]
    Vs = (Vs + Vs.T) / 2.0
    Mb = 1.0 / np.asarray(scale)
    beta = Mb * x[:p]
    V = Vs * np.outer(Mb, Mb)
    theta = float(x[-1])
    loglik = -dev / 2.0

    # the model without the random intercept (the boundary test)
    beta_glm = _glm_start(prob)
    ll_glm = float(prob.loglik(beta_glm, 0.0))
    # theta = 0 is inside the fitted parameter space, so the difference is
    # 0 or more up to the optimiser's tolerance
    lr = max(2.0 * (loglik - ll_glm), 0.0)

    zq = float(stats.norm.ppf(0.5 + ci_level / 2))
    ratio_key = "odds_ratio" if family == "binomial" else "rate_ratio"
    fixed = []
    for k, nm in enumerate(names):
        se = math.sqrt(max(V[k, k], 0.0))
        est = float(beta[k])
        z = est / se if se > 0 else math.nan
        lo, hi = est - zq * se, est + zq * se
        row = {"term": nm, "estimate": est, "se": se, "z": float(z),
               "p": float(2 * stats.norm.sf(abs(z))) if se > 0 else None,
               "ci": [lo, hi]}
        if k > 0:
            row[ratio_key] = math.exp(est)
            row[f"{ratio_key}_ci"] = [math.exp(lo), math.exp(hi)]
        fixed.append(row)
        if abs(est) > 15 and k > 0:
            warnings.append(f"{nm}: the estimate ({est:.3g} on the "
                            f"{'log odds' if family == 'binomial' else 'log rate'}"
                            " scale) is very large, as with separation; "
                            "treat its ratio and P value with care.")

    # Wald chi-square tests of each term on the cell means (link scale)
    cov_means = {nm: float(v.mean()) for nm, v, _ in covs}

    def cell_row(cell):
        """A cell's mean on the link scale (original beta), at the
        covariate means (emmeans' reference grid)."""
        row = np.zeros(p)
        row[0] = 1.0
        for f_, i in enumerate(cell):
            if i > 0:
                row[term_cols[f_][i - 1]] = 1.0
        if inter_cols and cell[0] > 0 and cell[1] > 0:
            row[inter_cols[(cell[0] - 1) * (len(levels[1]) - 1)
                           + cell[1] - 1]] = 1.0
        for nm_, _, _ in covs:
            row[cov_cols[nm_]] = cov_means[nm_]
        return row

    Lcell = np.array([cell_row(c) for c in cells]) if cells else np.zeros((0, p))

    def marginal_rows(f_):
        rows = []
        for i in range(len(levels[f_])):
            idx = [k for k, c in enumerate(cells) if c[f_] == i]
            rows.append(Lcell[idx].mean(axis=0))
        return np.array(rows)

    def wald(L):
        L = np.atleast_2d(L)
        est = L @ beta
        C = L @ V @ L.T
        r = int(np.linalg.matrix_rank(C))
        chi2 = float(est @ np.linalg.pinv(C) @ est)
        return {"chi2": chi2, "df": r, "p": float(stats.chi2.sf(chi2, r))}

    term_tests = []
    for f_, (nm, _, lv) in enumerate(active):
        Lm = marginal_rows(f_)
        term_tests.append({"term": nm, **wald(Lm[:-1] - Lm[-1])})
    if len(active) == 2 and interaction:
        a_, b_ = len(levels[0]), len(levels[1])
        idx = {c: k for k, c in enumerate(cells)}
        rows = [Lcell[idx[(i, j)]] - Lcell[idx[(i, b_ - 1)]]
                - Lcell[idx[(a_ - 1, j)]] + Lcell[idx[(a_ - 1, b_ - 1)]]
                for i in range(a_ - 1) for j in range(b_ - 1)]
        term_tests.append({"term": f"{active[0][0]} × {active[1][0]}",
                           **wald(np.array(rows))})
    for nm, _, _ in covs:
        l = np.zeros(p)
        l[cov_cols[nm]] = 1.0
        term_tests.append({"term": nm, **wald(l)})

    inv = special.expit if family == "binomial" else np.exp

    def means_of(L, labels):
        out = []
        for k, lab in enumerate(labels):
            est = float(L[k] @ beta)
            se = math.sqrt(max(float(L[k] @ V @ L[k]), 0.0))
            lo, hi = est - zq * se, est + zq * se
            out.append({"level": lab, "link": est, "se": se,
                        "link_ci": [lo, hi], "response": float(inv(est)),
                        "response_ci": [float(inv(lo)), float(inv(hi))]})
        return out

    emm = {}
    if cells:
        for f_, (nm, _, lv) in enumerate(active):
            emm[nm] = means_of(marginal_rows(f_), list(lv))
        if len(active) == 2:
            emm["cells"] = means_of(Lcell, [" / ".join(levels[f_][i] for f_, i
                                                       in enumerate(c))
                                            for c in cells])

    # observed totals per cell (what the model is fitted to)
    observed = []
    for cell in cells:
        sel = np.all([codes_all[f_] == i for f_, i in enumerate(cell)], axis=0)
        row = {"cell": " / ".join(levels[f_][i] for f_, i in enumerate(cell)),
               "rows": int(sel.sum()), "groups": int(np.unique(g[sel]).size),
               "total": float(y[sel].sum())}
        if family == "binomial":
            row["counted"] = float(m[sel].sum())
        observed.append(row)

    # conditional Pearson dispersion (approximate)
    lin = X @ x[:p] + prob.off
    prob._u = np.zeros(G)
    u_hat, _ = prob.modes(lin, theta)
    mu, w = prob.mean_weight(lin + theta * u_hat[g])
    df_res = n - p - 1
    pearson = float(np.sum((y - mu) ** 2 / np.maximum(w, 1e-300)))
    dispersion = {"pearson_chi2": pearson, "df": int(df_res),
                  "ratio": pearson / df_res,
                  "p": float(stats.chi2.sf(pearson, df_res))}
    binary = family == "binomial" and bool(np.all(m == 1))

    npar = p + 1
    out = {
        "family": family,
        "link": "logit" if family == "binomial" else "log",
        "binary": binary,
        "n_agq": n_agq,
        "approximation": ("Laplace" if n_agq == 1
                          else f"adaptive Gauss-Hermite quadrature, {n_agq} points"),
        "fixed_effects": fixed,
        "ratio_key": ratio_key,
        "term_tests": term_tests,
        "random_effects": [{
            "group": group_word, "coefficient": "(Intercept)",
            "variance": theta * theta, "sd": theta, "n_levels": int(G),
            "at_boundary": boundary}],
        "random_intercept_test": {
            "lr": lr, "df": 1, "p": 0.5 * float(stats.chi2.sf(lr, 1)) if lr > 0 else 1.0,
            "log_likelihood_without": ll_glm},
        "boundary": boundary,
        "singular": boundary,
        "converged": converged,
        "convergence": conv_msg,
        "emmeans": emm,
        "observed": observed,
        "conditional_modes": {
            (group_labels[k] if group_labels else str(k + 1)): float(theta * u_hat[k])
            for k in range(G)},
        "dispersion": dispersion,
        "covariate_means": cov_means,
        "n_values": int(n),
        "n_groups": int(G),
        "n_fixed": int(p),
        "total": float(y.sum()),
        "total_counted": float(m.sum()) if m is not None else None,
        "goodness_of_fit": {
            "log_likelihood": float(loglik),
            "deviance": float(dev),
            "aic": float(dev + 2 * npar),
            "bic": float(dev + npar * math.log(n)),
            "df_residual": int(n - npar),
            "n_parameters": int(npar)},
        "factor_names": [nm for nm, _, _ in active],
        "levels": {nm: list(lv) for nm, _, lv in active},
        "covariates": [nm for nm, _, _ in covs],
        "ci_level": ci_level,
    }
    if boundary:
        warnings.append(
            f"Boundary (singular) fit: the {group_word} variance is "
            "estimated at zero. The data show no variation between "
            f"{group_word} groups beyond the counting error, so the model is "
            "the one without the random intercept (an ordinary "
            f"{'binomial' if family == 'binomial' else 'Poisson'} regression); "
            "its standard errors are that model's.")
    if not converged:
        warnings.append(f"The fit did not converge ({conv_msg}). The "
                        "estimates may be wrong: simplify the model (fewer "
                        "terms) or check the data for a level with almost "
                        "no positives.")
    out["warnings"] = warnings
    return out


# ------------------------------------------------------------ handler

def _fmt_formula(family, outcome, totals, exposure, factors, covariates,
                 group, interaction=True):
    lhs = (f"cbind({outcome}, {totals} - {outcome})" if family == "binomial"
           and totals else outcome)
    rhs = (" * " if interaction else " + ").join(factors) if factors else ""
    parts = [x for x in [rhs, *covariates] if x] or ["1"]
    off = f" + offset(log({exposure}))" if exposure else ""
    return f"{lhs} ~ {' + '.join(parts)}{off} + (1 | {group})"


def glmm_long(variables, outcome, *, family, group, totals=None,
              exposure=None, factors=(), covariates=(), options=None) -> dict:
    """Long (multiple-variables) table: variables [{"name", "values"}],
    rows aligned. family "binomial": outcome is the number positive and
    totals the number counted (None: the outcome is 0 or 1 per row);
    family "poisson": outcome is a count, exposure an optional column
    (time, area) whose log is an offset. factors are read as labels,
    covariates as numbers, group as labels."""
    options = options or {}
    factors, covariates = list(factors), list(covariates)
    if family not in ("binomial", "poisson"):
        raise ValueError("family must be 'binomial' or 'poisson'")
    if family == "poisson":
        totals = None
    else:
        exposure = None
    cols = {v.get("name"): v.get("values") or [] for v in variables}
    used = [outcome, group, *factors, *covariates] + [x for x in (totals, exposure) if x]
    for nm in used:
        if nm not in cols:
            raise ValueError(f"no variable named {nm!r}")
    if len(set(used)) != len(used):
        raise ValueError("the outcome, totals, exposure, factors, covariates "
                         "and grouping column must be different variables")
    if not 0 <= len(factors) <= 2:
        raise ValueError("zero, one or two factors")
    if not factors and not covariates:
        raise ValueError("choose a factor (the groups you compare) or a "
                         "covariate")
    n = max(len(c) for c in cols.values())

    def at(nm, i):
        c = cols[nm]
        return c[i] if i < len(c) else None

    ys, ms, offs, fl, cl, gl = [], [], [], [[] for _ in factors], [[] for _ in covariates], []
    dropped, bad_exposure = 0, 0
    for i in range(n):
        v = _num(at(outcome, i))
        mt = _num(at(totals, i)) if totals else 1.0
        ex = _num(at(exposure, i)) if exposure else 1.0
        cv = [_num(at(c, i)) for c in covariates]
        fv = [at(f, i) for f in factors]
        gv = at(group, i)
        if (v is None or mt is None or ex is None or any(x is None for x in cv)
                or _missing(gv) or any(_missing(x) for x in fv)):
            if not all(_missing(at(nm, i)) for nm in used):
                dropped += 1
            continue
        if exposure and not ex > 0:
            bad_exposure += 1
            continue
        if family == "binomial" and totals and mt == 0 and v == 0:
            # nothing counted: the row carries no information
            dropped += 1
            continue
        ys.append(v)
        ms.append(mt)
        offs.append(math.log(ex))
        for k, x in enumerate(fv):
            fl[k].append(_label(x))
        for k, x in enumerate(cv):
            cl[k].append(x)
        gl.append(_label(gv))
    warnings = []
    if dropped:
        warnings.append(f"{dropped} row{'s' if dropped > 1 else ''} with a "
                        "blank or non-numeric value in a column the model "
                        "uses (or nothing counted) left out.")
    if bad_exposure:
        raise ValueError(f"{bad_exposure} row{'s' if bad_exposure > 1 else ''} "
                         f"with an exposure ({exposure}) of 0 or less: the "
                         "exposure is the time, area or volume counted over "
                         "and must be above 0")
    if len(ys) < 3:
        raise ValueError("need at least 3 complete rows")
    if family == "binomial" and not totals:
        bad = [v for v in ys if v not in (0.0, 1.0)]
        if bad:
            raise ValueError("without a column of totals the outcome must be "
                             f"0 or 1 in every row (found {bad[0]:g}); choose "
                             "the column of the number counted")
    level_opts = options.get("levels") or {}
    fac = []
    for k, nm in enumerate(factors):
        lv = _order(fl[k], level_opts.get(nm))
        fac.append((nm, np.array([lv.index(x) for x in fl[k]]), lv))
    groups = _order(gl)
    gcodes = np.array([groups.index(x) for x in gl])
    word = options.get("group_word") or group
    res = fit_glmm(
        family, np.array(ys), np.array(ms) if family == "binomial" else None,
        fac, [(nm, np.array(cl[k])) for k, nm in enumerate(covariates)],
        gcodes, offset=np.array(offs) if exposure else None,
        n_agq=int(options.get("n_agq", 1)),
        ci_level=float(options.get("ci_level", 0.95)),
        interaction=options.get("interaction", True),
        group_word=word, group_labels=groups)
    model = ("Binomial (logit)" if family == "binomial" else "Poisson (log)")
    out = {"analysis": "glmm",
           "method": (f"{model} generalized linear mixed model, maximum "
                      f"likelihood ({res['approximation']}); Wald z tests"),
           "formula": _fmt_formula(family, outcome, totals, exposure,
                                   res["factor_names"], covariates, group,
                                   options.get("interaction", True)),
           "outcome": outcome, "totals": totals, "exposure": exposure,
           "group": group, "sources": SOURCES, **res}
    out["warnings"] = warnings + out["warnings"]
    return out
