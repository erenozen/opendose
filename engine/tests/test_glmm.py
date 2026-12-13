"""P-129 generalized linear mixed model with one random intercept
(opendose.glmm): the lme4 cbpp fit as lme4's GLMM vignette prints it
(Ly, Christensen, Bates, Maechler & Bolker, "Fitting generalized linear
mixed-effects models using lme4", section 2, p. 9), an independent
Laplace and exact (numerical-integration) maximum-likelihood fit in
engine/tests/reference/glmm_cbpp.py, statsmodels GLM for the model
without the random intercept, plus edge cases and invariances.

R is not installed, so glmer itself is not run; statsmodels'
BinomialBayesMixedGLM is variational Bayes and not an oracle for it."""

import csv
import json
import math
import pathlib

import numpy as np
import pytest
import statsmodels.api as sm

from opendose import api, glmm

HERE = pathlib.Path(__file__).parent
REF = json.loads((HERE / "reference" / "glmm_cbpp.json").read_text())
ROWS = list(csv.DictReader(open(HERE / "fixtures" / "lme4_cbpp.csv")))


def cbpp_vars(rows=ROWS):
    return [{"name": k, "values": [r[k] for r in rows]} for k in ("herd", "incidence", "size", "period")]


def cbpp(n_agq=1, rows=ROWS, **kw):
    return glmm.glmm_long(cbpp_vars(rows), "incidence", family="binomial", group="herd",
                          totals="size", factors=["period"], options={"n_agq": n_agq, **kw})


def counts_vars(data=None):
    d = data or REF["counts"]["data"]
    return [{"name": k, "values": list(d[k])} for k in ("animal", "treatment", "area", "cells")]


def counts(n_agq=1, data=None, exposure="area"):
    return glmm.glmm_long(counts_vars(data), "cells", family="poisson", group="animal",
                          exposure=exposure, factors=["treatment"],
                          options={"n_agq": n_agq, "levels": {"treatment": ["Vehicle", "Drug"]}})


@pytest.fixture(scope="module")
def lap():
    return cbpp(1)


@pytest.fixture(scope="module")
def agq():
    return cbpp(25)


# ------------------------------------------------------------ cbpp vs lme4

def test_cbpp_matches_the_fit_lme4_prints(lap):
    # the vignette prints 3 decimals; lme4's optimiser stops within about
    # 1e-3 of the Laplace maximum (its printed logLik -92.027 sits 0.0007
    # below the maximum found here and by the reference script), so the
    # tolerance is one unit in the printed last place
    pr = REF["printed"]
    assert lap["n_values"] == pr["n_obs"] and lap["n_groups"] == pr["n_herds"]
    for x in lap["fixed_effects"]:
        assert x["estimate"] == pytest.approx(pr["fixed"][x["term"]], abs=1e-3), x["term"]
    re = lap["random_effects"][0]
    assert re["sd"] == pytest.approx(pr["herd_sd"], abs=1e-3)
    assert re["variance"] == pytest.approx(pr["herd_sd"] ** 2, abs=2e-3)
    g = lap["goodness_of_fit"]
    assert g["aic"] == pytest.approx(pr["aic"], abs=1e-3)
    assert g["bic"] == pytest.approx(pr["bic"], abs=1e-3)
    assert g["log_likelihood"] == pytest.approx(pr["log_likelihood"], abs=1e-3)
    assert g["deviance"] == pytest.approx(pr["deviance"], abs=1e-3)
    assert g["df_residual"] == pr["df_residual"]
    assert lap["converged"] and not lap["boundary"] and lap["warnings"] == []
    assert lap["formula"] == "cbind(incidence, size - incidence) ~ period + (1 | herd)"


def test_cbpp_laplace_matches_the_independent_laplace_fit(lap):
    ref = REF["cbpp"]["laplace"]
    assert [x["term"] for x in lap["fixed_effects"]] == ref["names"]
    for x, b, se in zip(lap["fixed_effects"], ref["beta"], ref["se"]):
        assert x["estimate"] == pytest.approx(b, abs=5e-5)
        assert x["se"] == pytest.approx(se, rel=5e-4)
        if x["term"] != "(Intercept)":
            assert x["odds_ratio"] == pytest.approx(math.exp(x["estimate"]), rel=1e-12)
    assert lap["random_effects"][0]["sd"] == pytest.approx(ref["sd"], abs=5e-5)
    assert lap["goodness_of_fit"]["deviance"] == pytest.approx(ref["deviance"], abs=1e-6)
    wald = lap["term_tests"][0]
    assert wald["term"] == "period" and wald["df"] == 3
    assert wald["chi2"] == pytest.approx(ref["period_wald"]["chi2"], rel=1e-3)
    assert wald["p"] == pytest.approx(ref["period_wald"]["p"], rel=5e-3)
    # display precision the e2e step reads
    pe = {x["term"]: x for x in lap["fixed_effects"]}
    assert round(pe["period: 2"]["estimate"], 3) == -0.992
    assert round(pe["period: 2"]["odds_ratio"], 3) == round(math.exp(pe["period: 2"]["estimate"]), 3)


def test_cbpp_agq25_matches_exact_maximum_likelihood(agq):
    ref = REF["cbpp"]["exact_ml"]
    for x, b, se in zip(agq["fixed_effects"], ref["beta"], ref["se"]):
        assert x["estimate"] == pytest.approx(b, abs=1e-4)
        assert x["se"] == pytest.approx(se, rel=5e-4)
    assert agq["random_effects"][0]["sd"] == pytest.approx(ref["sd"], abs=1e-4)
    assert agq["goodness_of_fit"]["deviance"] == pytest.approx(ref["deviance"], abs=1e-4)
    assert agq["approximation"] == "adaptive Gauss-Hermite quadrature, 25 points"
    assert "25 points" in agq["method"]


def test_boundary_test_uses_the_glm_log_likelihood(lap):
    rit = lap["random_intercept_test"]
    assert rit["log_likelihood_without"] == pytest.approx(REF["cbpp"]["glm_log_likelihood"], rel=1e-9)
    lr = 2 * (lap["goodness_of_fit"]["log_likelihood"] - REF["cbpp"]["glm_log_likelihood"])
    assert rit["lr"] == pytest.approx(lr, rel=1e-9)
    assert rit["p"] == pytest.approx(0.5 * float(__import__("scipy").stats.chi2.sf(lr, 1)), rel=1e-9)


def test_binary_rows_give_the_same_estimates_as_counted_totals(lap):
    # m trials as m rows of 0 / 1: the same likelihood up to the binomial
    # coefficient, so the same estimates and SEs
    rows = []
    for r in ROWS:
        for k in range(int(r["size"])):
            rows.append({"herd": r["herd"], "period": r["period"],
                         "sick": 1 if k < int(r["incidence"]) else 0})
    vars_ = [{"name": k, "values": [r[k] for r in rows]} for k in ("herd", "period", "sick")]
    b = glmm.glmm_long(vars_, "sick", family="binomial", group="herd", factors=["period"])
    assert b["binary"] and b["n_values"] == sum(int(r["size"]) for r in ROWS)
    for x, y in zip(b["fixed_effects"], lap["fixed_effects"]):
        assert x["estimate"] == pytest.approx(y["estimate"], abs=2e-5)
        assert x["se"] == pytest.approx(y["se"], rel=2e-4)
    const = sum(math.lgamma(int(r["size"]) + 1) - math.lgamma(int(r["incidence"]) + 1)
                - math.lgamma(int(r["size"]) - int(r["incidence"]) + 1) for r in ROWS)
    assert b["goodness_of_fit"]["log_likelihood"] == pytest.approx(
        lap["goodness_of_fit"]["log_likelihood"] - const, abs=1e-5)
    assert b["formula"] == "sick ~ period + (1 | herd)"


# ------------------------------------------------------------ Poisson

def test_poisson_matches_the_independent_fits():
    lapl, ex = REF["counts"]["laplace"], REF["counts"]["exact_ml"]
    r = counts(1)
    for x, b, se in zip(r["fixed_effects"], lapl["beta"], lapl["se"]):
        assert x["estimate"] == pytest.approx(b, abs=5e-5)
        assert x["se"] == pytest.approx(se, rel=5e-4)
    assert r["random_effects"][0]["sd"] == pytest.approx(lapl["sd"], abs=5e-5)
    assert r["goodness_of_fit"]["log_likelihood"] == pytest.approx(lapl["log_likelihood"], abs=1e-5)
    assert r["fixed_effects"][1]["rate_ratio"] == pytest.approx(math.exp(lapl["beta"][1]), rel=3e-4)
    assert r["random_intercept_test"]["log_likelihood_without"] == pytest.approx(
        REF["counts"]["glm_log_likelihood"], rel=1e-9)
    assert r["formula"] == "cells ~ treatment + offset(log(area)) + (1 | animal)"
    q = counts(25)
    for x, b in zip(q["fixed_effects"], ex["beta"]):
        assert x["estimate"] == pytest.approx(b, abs=3e-4)
    assert q["random_effects"][0]["sd"] == pytest.approx(ex["sd"], abs=3e-4)


def test_exposure_units_shift_the_intercept_only():
    base = counts(1)
    data = dict(REF["counts"]["data"])
    data["area"] = [a * 100.0 for a in data["area"]]   # cm2 -> mm2
    other = counts(1, data)
    assert other["fixed_effects"][0]["estimate"] == pytest.approx(
        base["fixed_effects"][0]["estimate"] - math.log(100.0), abs=2e-5)
    assert other["fixed_effects"][1]["rate_ratio"] == pytest.approx(base["fixed_effects"][1]["rate_ratio"], rel=2e-5)
    assert other["fixed_effects"][1]["se"] == pytest.approx(base["fixed_effects"][1]["se"], rel=1e-4)


# ------------------------------------------------------------ boundary, convergence

def test_no_variation_between_groups_is_a_boundary_fit_with_glm_ses():
    # every herd holds the same counts: the herd variance is 0
    rows = []
    for h in range(6):
        for p_, (y, m) in enumerate([(3, 20), (1, 18), (2, 21), (1, 15)]):
            rows.append({"herd": f"H{h}", "period": str(p_ + 1), "incidence": y, "size": m})
    r = cbpp(1, rows=rows)
    assert r["boundary"] and r["random_effects"][0]["variance"] == 0.0
    assert r["random_effects"][0]["at_boundary"]
    assert any(w.startswith("Boundary (singular) fit: the herd variance is estimated at zero") for w in r["warnings"])
    y = np.array([x["incidence"] for x in rows], float)
    m = np.array([x["size"] for x in rows], float)
    per = np.array([int(x["period"]) - 1 for x in rows])
    X = np.column_stack([np.ones(len(rows))] + [(per == k).astype(float) for k in (1, 2, 3)])
    glm = sm.GLM(np.column_stack([y, m - y]), X, family=sm.families.Binomial()).fit()
    for x, b, se in zip(r["fixed_effects"], glm.params, glm.bse):
        assert x["estimate"] == pytest.approx(b, abs=1e-5)
        assert x["se"] == pytest.approx(se, rel=1e-4)
    assert r["random_intercept_test"]["lr"] == pytest.approx(0.0, abs=1e-6)
    assert r["random_intercept_test"]["p"] == pytest.approx(1.0)


def test_non_convergence_is_reported(monkeypatch):
    real = glmm._optimise

    def stop_early(prob, beta0, thetas=(1.0, 0.3)):
        x = real(prob, beta0, thetas)
        x[0] += 0.05   # a point that is not the optimum
        return x
    monkeypatch.setattr(glmm, "_optimise", stop_early)
    r = cbpp(1)
    assert r["converged"] is False
    assert any(w.startswith("The fit did not converge") for w in r["warnings"])


# ------------------------------------------------------------ edge cases

def test_refusals_name_the_problem():
    rows = [dict(r) for r in ROWS]
    with pytest.raises(ValueError, match="at least 2 levels of herd"):
        cbpp(1, rows=[r for r in rows if r["herd"] == "1"])
    with pytest.raises(ValueError, match="no row has a positive"):
        cbpp(1, rows=[dict(r, incidence="0") for r in rows])
    with pytest.raises(ValueError, match="every one counted is positive"):
        cbpp(1, rows=[dict(r, incidence=r["size"]) for r in rows])
    with pytest.raises(ValueError, match="never more positives than counted"):
        cbpp(1, rows=[dict(r, incidence="30") if i == 0 else r for i, r in enumerate(rows)])
    with pytest.raises(ValueError, match="whole numbers"):
        cbpp(1, rows=[dict(r, incidence="2.5") if i == 0 else r for i, r in enumerate(rows)])
    with pytest.raises(ValueError, match="period 4: every row has 0 positives"):
        cbpp(1, rows=[dict(r, incidence="0") if r["period"] == "4" else r for r in rows])
    with pytest.raises(ValueError, match="at least 3 complete rows"):
        cbpp(1, rows=rows[:2])
    with pytest.raises(ValueError, match="nAGQ must be 1"):
        cbpp(26)
    with pytest.raises(ValueError, match="0 or 1 in every row"):
        glmm.glmm_long(cbpp_vars(), "incidence", family="binomial", group="herd", factors=["period"])
    with pytest.raises(ValueError, match="every count is 0"):
        data = dict(REF["counts"]["data"], cells=[0] * len(REF["counts"]["data"]["cells"]))
        counts(1, data)
    with pytest.raises(ValueError, match="exposure .* of 0 or less"):
        data = dict(REF["counts"]["data"], area=[0.0] + REF["counts"]["data"]["area"][1:])
        counts(1, data)
    with pytest.raises(ValueError, match="choose a factor"):
        glmm.glmm_long(cbpp_vars(), "incidence", family="binomial", group="herd", totals="size")


def test_missing_values_are_left_out_and_counted(lap):
    rows = [dict(r) for r in ROWS] + [{"herd": "3", "incidence": "", "size": "10", "period": "2"},
                                      {"herd": "", "incidence": "1", "size": "10", "period": "2"}]
    r = cbpp(1, rows=rows)
    assert r["n_values"] == 56
    assert r["warnings"][0].startswith("2 rows with a blank or non-numeric value")
    assert r["fixed_effects"][1]["estimate"] == pytest.approx(lap["fixed_effects"][1]["estimate"], abs=1e-9)


def test_invariant_to_row_order_and_group_labels(lap):
    rng = np.random.default_rng(7)
    rows = [dict(ROWS[i], herd=f"herd-{int(ROWS[i]['herd']) * 7}") for i in rng.permutation(len(ROWS))]
    r = cbpp(1, rows=rows, levels={"period": ["1", "2", "3", "4"]})
    for x, y in zip(r["fixed_effects"], lap["fixed_effects"]):
        assert x["estimate"] == pytest.approx(y["estimate"], abs=2e-6)
        assert x["se"] == pytest.approx(y["se"], rel=1e-4)


def test_covariate_units_scale_its_slope():
    data = REF["counts"]["data"]
    rng = np.random.default_rng(11)
    age = [float(x) for x in rng.uniform(8, 16, len(data["cells"])).round(1)]
    vars_ = counts_vars() + [{"name": "age", "values": age}]

    def fit(scale):
        v = [dict(x) for x in vars_]
        v[-1] = {"name": "age", "values": [a * scale for a in age]}
        return glmm.glmm_long(v, "cells", family="poisson", group="animal", exposure="area",
                              factors=["treatment"], covariates=["age"],
                              options={"levels": {"treatment": ["Vehicle", "Drug"]}})
    a, b = fit(1.0), fit(1e6)
    assert b["fixed_effects"][2]["estimate"] == pytest.approx(a["fixed_effects"][2]["estimate"] / 1e6, rel=1e-4)
    assert b["fixed_effects"][2]["z"] == pytest.approx(a["fixed_effects"][2]["z"], rel=1e-4)
    assert b["fixed_effects"][1]["estimate"] == pytest.approx(a["fixed_effects"][1]["estimate"], abs=1e-5)
    assert [t["term"] for t in a["term_tests"]] == ["treatment", "age"]


def test_api_handler_round_trip(lap):
    out = api.analyze({"analysis": "glmm", "data": {"variables": cbpp_vars()},
                       "options": {"family": "binomial", "outcome": "incidence", "totals": "size",
                                   "group": "herd", "factors": ["period"]}})
    assert out["analysis"] == "glmm", out.get("error")
    assert out["fixed_effects"][1]["estimate"] == pytest.approx(lap["fixed_effects"][1]["estimate"], abs=1e-9)
    assert out["emmeans"]["period"][0]["response"] == pytest.approx(
        1 / (1 + math.exp(-lap["fixed_effects"][0]["estimate"])), rel=1e-9)
    bad = api.analyze({"analysis": "glmm", "data": {"variables": cbpp_vars()},
                       "options": {"outcome": "incidence", "group": "herd"}})
    assert bad["error"] == "glmm needs options.family"
