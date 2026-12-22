"""Mixed models, the proportional-odds model and the 4PL curve against
numbers R computed for the same data (reference/r_models.py and .R: lme4,
lmerTest, ordinal and nls; r_models.json records the versions). R is not
needed to run this.

Tolerances: differences are in the last digits either program's optimiser
settles; estimates are compared on the scale of their standard error."""

import json
import pathlib

import pytest

from opendose import api, glmm, lmm, ordinal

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
