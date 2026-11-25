"""Constraints between parameters in user equations (Kfast > Kslow),
fitted by reparameterization (userequation._setup_relations)."""

import numpy as np
import pytest

from opendose import userequation as ue
from opendose.userequation import EquationError

X = np.array([0, 0.5, 1, 2, 3, 4, 6, 8, 10, 15, 20, 30.0])
Y = 60 * np.exp(-1.2 * X) + 40 * np.exp(-0.1 * X) + np.array(
    [0.8, -1.1, 0.6, -0.4, 0.9, -0.7, 0.3, -0.5, 0.4, -0.2, 0.3, -0.1])
EQ = "Y = Ffast*exp(-Kfast*X) + Fslow*exp(-Kslow*X)"
RULES = {"Ffast": 50, "Fslow": 50, "Kfast": 1, "Kslow": 0.2}


def fit(constraints=None, rules=RULES):
    return ue.fit_user_equation(X, Y, ue.compile_equation(EQ, rules=rules, constraints=constraints))


def test_not_binding_same_fit_and_exact_se():
    free, rel = fit(), fit({"Kfast": "> Kslow"})
    for k in ("Ffast", "Fslow", "Kslow", "Kfast"):
        assert rel["params"][k]["value"] == pytest.approx(free["params"][k]["value"], rel=1e-7)
        assert rel["params"][k]["se"] == pytest.approx(free["params"][k]["se"], rel=1e-5)
    assert rel["params"]["Kfast-Kslow"]["value"] == pytest.approx(
        free["params"]["Kfast"]["value"] - free["params"]["Kslow"]["value"], rel=1e-7)


def test_the_constraint_keeps_the_names_in_order():
    swapped = {"Ffast": 40, "Fslow": 60, "Kfast": 0.05, "Kslow": 1.0}
    free = fit(rules=swapped)
    assert free["params"]["Kfast"]["value"] < free["params"]["Kslow"]["value"]   # labels swapped
    rel = fit({"Kfast": "> Kslow"}, rules=swapped)
    assert rel["params"]["Kfast"]["value"] > rel["params"]["Kslow"]["value"]
    assert rel["params"]["Kfast"]["value"] == pytest.approx(1.24197176, rel=1e-5)
    assert rel["params"]["Ffast"]["value"] == pytest.approx(60.02861652, rel=1e-5)


def test_forms_and_errors():
    e = ue.compile_equation(EQ, rules=RULES, constraints={"Kslow": {"type": "less_than", "less_than": "kfast"}})
    assert e.relations == {"Kslow": ("<", "Kfast")} and e.fit_params[3] == "Kfast-Kslow"
    with pytest.raises(EquationError, match="itself"):
        ue.compile_equation(EQ, constraints={"Kfast": "> Kfast"})
    with pytest.raises(EquationError, match="circle"):
        ue.compile_equation(EQ, constraints={"Kfast": "> Kslow", "Kslow": "> Kfast"})
    with pytest.raises(EquationError, match="constant"):
        ue.compile_equation(EQ, constraints={"Kfast": "> Kslow", "Kslow": 0.1})
    with pytest.raises(EquationError, match="not a parameter"):
        ue.compile_equation(EQ, constraints={"Kfast": "> Kmid"})


def test_api_marks_the_rebuilt_parameter():
    from opendose import api
    out = api.analyze({"analysis": "dose_response",
                       "data": {"x": X.tolist(), "datasets": [{"name": "A", "ys": [[v] for v in Y]}]},
                       "options": {"x_is_log": False, "user_equation": {
                           "text": EQ, "rules": RULES, "constraints": {"Kfast": ">Kslow"}}}})
    kf = out["datasets"][0]["fit"]["params"]["Kfast"]
    assert kf["relation"] == "Kfast > Kslow" and kf["se"] == pytest.approx(0.0503663, rel=1e-4)


def test_relation_in_a_differential_equation():
    # theophylline subject 1 as an ODE (test_user_ode.py): the fit has
    # ka > ke, so the constraint does not bind and the fit is unchanged
    import json
    from pathlib import Path
    ref = json.loads((Path(__file__).parent / "reference" / "user_ode.json").read_text())["theoph"]
    text = "Y' = Dose*ka/V*exp(-ka*X) - ke*Y\nY(0) = 0"
    rules = {"ka": 1.5, "ke": 0.1, "V": 0.5}
    free = ue.fit_user_equation(ref["t"], ref["conc"], ue.UserEquation(
        text, rules=rules, constraints={"Dose": ref["dose"]}))
    rel = ue.fit_user_equation(ref["t"], ref["conc"], ue.UserEquation(
        text, rules=rules, constraints={"Dose": ref["dose"], "ka": "> ke"}))
    for k in ("ka", "ke", "V"):
        assert rel["params"][k]["value"] == pytest.approx(free["params"][k]["value"], rel=1e-5)
        assert rel["params"][k]["value"] == pytest.approx(ref["params"][k], rel=1e-5)
    assert rel["params"]["ka"]["relation"] == "ka > ke"
    assert rel["params"]["ka-ke"]["value"] > 0
