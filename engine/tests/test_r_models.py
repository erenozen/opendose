"""Mixed models and the comparisons after them, the proportional-odds model,
the 4PL and 36 less common curves, cumulative incidence and Gray's test,
against numbers R computed for the same data (reference/r_models.py and .R:
lme4, lmerTest, emmeans, ordinal, nls and cmprsk; r_models.json records the
versions). R is not needed to run this.

Tolerances: differences are in the last digits either program's optimiser
settles; estimates are compared on the scale of their standard error."""

import json
import math
import pathlib

import pytest

from opendose import api, competing_risks, glmm, lmm, ordinal

REF = json.loads((pathlib.Path(__file__).parent / "reference" / "r_models.json").read_text())
CASES = REF["cases"]


def names(kind):
    return [k for k, c in CASES.items() if c["kind"] == kind]


def table(case, kinds=None):
    return [{"name": k, "values": list(v), **({"kind": kinds[k]} if kinds else {})}
            for k, v in case["data"].items()]


def r_name(term, factors):
    """OpenDose's "treat: Veh × time: d7" as R writes it, "treatVeh:timed7"."""
    parts = [p.replace(": ", "", 1) if p.split(": ")[0] in factors else p
             for p in term.split(" × ")]
    return ":".join(parts)


def same_coefficients(ours, theirs, factors, with_df):
    assert {r_name(f["term"], factors) for f in ours} == set(theirs)
    for f in ours:
        r = theirs[r_name(f["term"], factors)]
        assert f["estimate"] == pytest.approx(r["estimate"], abs=1e-4 * r["se"]), f["term"]
        assert f["se"] == pytest.approx(r["se"], rel=2e-5), f["term"]
        assert f["p"] == pytest.approx(r["p"], rel=1e-3, abs=1e-12), f["term"]
        if with_df:
            assert f["df"] == pytest.approx(r["df"], rel=1e-4), f["term"]


def same_variances(ours, theirs, group):
    r = {(v["group"], v["coefficient"]): v["variance"] for v in theirs}
    assert len(ours) == len(r)
    for x in ours:
        key = ("nested" if x["group"] != group else group, x["coefficient"])
        # a variance on its boundary is 0 in one program and 1e-10 in the other
        assert x["variance"] == pytest.approx(r[key], rel=1e-4, abs=1e-6), key


@pytest.mark.parametrize("ddf", ["satterthwaite", "kenward_roger"])
@pytest.mark.parametrize("name", names("lmm"))
def test_linear_mixed_model(name, ddf):
    case = CASES[name]
    r, call = case["r"], case["call"]
    outcome = case["formula"].split(" ~ ")[0]
    ours = lmm.lmm_long(table(case), outcome, options={"ddf": ddf}, **call)
    same_coefficients(ours["fixed_effects"], r[ddf]["fixed"], call.get("factors", []), True)
    same_variances(ours["random_effects"], r["variances"], call["group"])
    assert ours["residual"]["variance"] == pytest.approx(r["residual"], rel=1e-5)
    assert ours["goodness_of_fit"]["reml_criterion"] == pytest.approx(r["reml"], abs=1e-6)

    anova = r[ddf]["anova"] or {}
    assert {a["term"].replace(" × ", ":") for a in ours["anova"]} == set(anova)
    for a in ours["anova"]:
        x = anova[a["term"].replace(" × ", ":")]
        assert a["dfn"] == x["dfn"]
        assert a["f"] == pytest.approx(x["f"], rel=1e-4), a["term"]
        # Satterthwaite's df of a term with several df depends on the
        # contrasts the term is written with: for "treatment x time 8" R
        # itself gives 29.35 to 29.40 as the coding of the factor changes
        several = ddf == "satterthwaite" and x["dfn"] > 1
        assert a["dfd"] == pytest.approx(x["dfd"], rel=3e-3 if several else 1e-4), a["term"]
        assert a["p"] == pytest.approx(x["p"], rel=3e-3 if several else 1e-3, abs=1e-12), a["term"]


@pytest.mark.parametrize("ddf", ["satterthwaite", "kenward_roger"])
@pytest.mark.parametrize("name", [k for k in names("lmm") if CASES[k].get("compare")])
def test_comparisons_after_a_mixed_model(name, ddf):
    """Every pair of model-estimated means, as emmeans gives them: Tukey
    within each family of means, the others over all families together."""
    case = CASES[name]
    outcome = case["formula"].split(" ~ ")[0]
    for scope, r in case["r"][ddf]["comparisons"].items():
        for method, p in r["p"].items():
            ours = lmm.lmm_long(table(case), outcome, **case["call"], options={
                "ddf": ddf, "comparisons": method, "comparison_scope": scope})["comparisons"]["comparisons"]
            assert len(ours) == len(p)
            for i, c in enumerate(ours):
                at = f"{scope}, {method}: {c['pair']}"
                assert c["difference"] == pytest.approx(r["estimate"][i], abs=1e-4 * r["se"][i]), at
                assert c["se"] == pytest.approx(r["se"][i], rel=2e-5), at
                assert c["df"] == pytest.approx(r["df"][i], rel=1e-4), at
                assert c["p_adjusted"] == pytest.approx(p[i], rel=1e-3, abs=1e-9), at
                if method in r["ci"]:
                    assert c["ci"] == pytest.approx(r["ci"][method][i], abs=1e-4 * r["se"][i]), at


@pytest.mark.parametrize("name, points", [(k, p) for k in names("glmm") for p in CASES[k]["points"]])
def test_generalized_linear_mixed_model(name, points):
    """Laplace (one point) and adaptive Gauss-Hermite quadrature."""
    case = CASES[name]
    r, call = case["r"][str(points)], case["call"]
    outcome = "count" if case["family"] == "poisson" else case["formula"].split("(")[1].split(",")[0]
    ours = glmm.glmm_long(table(case), outcome, family=case["family"], options={"n_agq": points}, **call)
    same_coefficients(ours["fixed_effects"], r["fixed"], call["factors"], False)
    same_variances(ours["random_effects"], r["variances"], call["group"])
    assert ours["goodness_of_fit"]["log_likelihood"] == pytest.approx(r["log_likelihood"], abs=1e-6)


@pytest.mark.parametrize("name", names("ordinal"))
def test_proportional_odds_model(name):
    case = CASES[name]
    r, outcome = case["r"], next(iter(case["data"]))
    kinds = {k: "continuous" if k in (outcome, "age") else "categorical" for k in case["data"]}
    ours = ordinal.ordinal_regression(table(case, kinds), outcome, case["predictors"])
    assert len(ours["coefficients"]) + len(ours["thresholds"]) == len(r["coefficients"])
    for c in ours["coefficients"]:
        key = c["name"].replace("[", "").replace("]", "")
        x, ci = r["coefficients"][key], r["profile_ci"][key]
        assert c["estimate"] == pytest.approx(x["estimate"], abs=1e-6 * x["se"])
        assert c["se"] == pytest.approx(x["se"], rel=1e-6)
        assert c["p"] == pytest.approx(x["p"], rel=1e-5)
        # confint interpolates the profile, OpenDose solves for its ends
        assert c["ci"] == pytest.approx([ci["lower"], ci["upper"]], abs=1e-3 * x["se"])
    for t in ours["thresholds"]:
        x = r["coefficients"][t["name"]]
        assert t["estimate"] == pytest.approx(x["estimate"], abs=1e-6 * x["se"])
        assert t["se"] == pytest.approx(x["se"], rel=1e-6)


@pytest.mark.parametrize("name", names("curve"))
def test_four_parameter_curve(name):
    case = CASES[name]
    r = case["r"]
    doses = sorted(set(case["data"]["x"]))
    wells = [[y for x, y in zip(case["data"]["x"], case["data"]["y"]) if x == d] for d in doses]
    width = max(map(len, wells))
    out = api.analyze({"analysis": "dose_response",
                       "data": {"x": doses, "datasets": [{"name": "Response", "ys": [
                           w + [None] * (width - len(w)) for w in wells]}]},
                       "options": {"model": "inhibitor_vs_response_variable"}})
    fit = out["datasets"][0]["fit"]
    for ours, theirs, sign in (("Bottom", "bottom", 1), ("Top", "top", 1), ("IC50", "ic50", 1),
                               ("HillSlope", "slope", -1)):
        x = r["parameters"][theirs]
        assert sign * fit["params"][ours]["value"] == pytest.approx(x["estimate"], abs=1e-4 * x["se"]), ours
        assert fit["params"][ours]["se"] == pytest.approx(x["se"], rel=1e-5), ours
    assert fit["goodness"]["ss_res"] == pytest.approx(r["ss"], rel=1e-9)


@pytest.mark.parametrize("name", names("equation"))
def test_less_common_curves(name):
    case = CASES[name]
    x, y, r = case["data"]["x"], case["data"]["y"], case["r"]
    doses = sorted(set(x))
    wells = [[v for u, v in zip(x, y) if u == d] for d in doses]
    fit = api.analyze({"analysis": "dose_response",
                       "data": {"x": doses, "datasets": [{"name": "Response", "ys": wells}]},
                       "options": {"model": case["model"]}})["datasets"][0]["fit"]
    assert fit["goodness"]["ss_res"] == pytest.approx(r["ss"], rel=1e-8)
    for parameter, theirs in r["parameters"].items():
        ours = fit["params"][parameter]
        assert ours["value"] == pytest.approx(theirs["estimate"], abs=1e-4 * theirs["se"]), parameter
        assert ours["se"] == pytest.approx(theirs["se"], rel=1e-4), parameter


@pytest.mark.parametrize("name", names("competing"))
def test_cumulative_incidence_and_grays_test(name):
    case = CASES[name]
    data, r = case["data"], case["r"]
    groups = list(dict.fromkeys(data["group"]))
    subjects = [[(t, e) for t, e, g in zip(data["time"], data["event"], data["group"]) if g == k]
                for k in groups]
    ours = competing_risks.competing_risks([tuple(zip(*s)) for s in subjects], groups, times=case["times"])
    assert {str(c["code"]) for c in ours["causes"]} == set(r["gray"])
    for cause in ours["causes"]:
        gray, theirs = cause["gray"], r["gray"][str(cause["code"])]
        assert gray["df"] == theirs["df"]
        assert gray["chi2"] == pytest.approx(theirs["chi2"], rel=1e-9)
        assert gray["p"] == pytest.approx(theirs["p"], rel=1e-9)
        for group in cause["groups"]:
            key = f"{group['name']} {cause['code']}"
            for at in group["at_times"]:
                t = f"t{at['time']:g}"
                cif, variance = r["cif"][key][t], r["variance"][key][t]
                if cif is None:  # after the group's last follow-up
                    assert at["cif"] is None
                    continue
                assert at["cif"] == pytest.approx(cif, abs=1e-12), (key, t)
                assert at["se"] == pytest.approx(math.sqrt(variance), abs=1e-12), (key, t)
