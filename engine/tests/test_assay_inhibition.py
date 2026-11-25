"""Enzyme inhibition (opendose.assay_inhibition) against R.

R: nls(v ~ Vmax*S/(Km*(1 + I/Ki) + S), start = list(Vmax=100, Km=8, Ki=6),
control = nls.control(scaleOffset = 1)) and the mixed model; AICc =
n log(SS/n) + 2k + 2k(k+1)/(n-k-1), k = parameters + 1. Rates: competitive
inhibition (Vmax 100, Km 8, Ki 6) with 3% noise, numpy seed 3.
"""

import pytest

from opendose import api, assay_inhibition

DATA = {"S": [1.0, 2.0, 5.0, 10.0, 20.0, 50.0], "sets": [[0, [11.791417484906171, 18.466600981211492, 38.94396020776052, 54.609272878675675, 70.45860865976333, 85.6493176816644]], [5, [5.996172868886696, 11.916504344048093, 24.763820535044538, 44.582026439162696, 58.08309221520216, 76.50162960075403]], [10, [4.4398270632334, 8.39964522528627, 18.386306648047714, 31.540722468605114, 49.08669491880017, 69.59182652823357]], [20, [2.8842974609966148, 5.4218505606981955, 12.614215801919745, 23.426297586635467, 37.183652402949846, 58.16002783060508]]]}


def payload():
    return {"x": DATA["S"], "datasets": [{"name": f"{i:g} uM", "ys": [[v] for v in y]} for i, y in DATA["sets"]]}


def test_matches_r_and_prefers_competitive():
    r = api.analyze({"analysis": "enzyme_inhibition", "data": payload(), "options": {}})
    assert r["preferred"] == "competitive_inhibition"
    comp = next(m for m in r["models"] if m["model"] == "competitive_inhibition")
    p = comp["params"]
    assert (p["Vmax"]["value"], p["Km"]["value"], p["Ki"]["value"]) == pytest.approx(
        (98.53594018, 7.830691443, 6.184008261), rel=1e-6)
    assert (p["Vmax"]["se"], p["Km"]["se"], p["Ki"]["se"]) == pytest.approx(
        (1.132680312, 0.2871193217, 0.2706980819), rel=1e-5)
    assert comp["ss"] == pytest.approx(23.42978965, rel=1e-8)
    assert comp["aicc"] == pytest.approx(9.528169819, rel=1e-7)
    mix = next(m for m in r["models"] if m["model"] == "mixed_model_inhibition")
    assert mix["params"]["Alpha"]["value"] == pytest.approx(66.14286249, rel=1e-4)
    assert mix["aicc"] == pytest.approx(11.32188445, rel=1e-7)
    assert sum(m["weight"] for m in r["models"] if "weight" in m) == pytest.approx(1)


def test_concentration_from_the_title_and_errors():
    bad = {"x": [1, 2], "datasets": [{"name": "control", "ys": [[1], [2]]}, {"name": "drug", "ys": [[1], [2]]}]}
    assert "concentration" in api.analyze({"analysis": "enzyme_inhibition", "data": bad, "options": {}})["error"]
    with pytest.raises(ValueError, match="two or more"):
        assay_inhibition.compare_inhibition([{"name": "0", "x": [1], "y": [1], "constants": {"I": 0}}])
