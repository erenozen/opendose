"""Differential (Y' = ...) and implicit (Y on both sides) user-defined
equations: opendose.userequation parses them, opendose.usersolve solves
them (FEATURE-PLAN P-132).

Pinned references (reference/user_ode.py, closed-form solutions fitted
with scipy.optimize.least_squares; R's deSolve is not installed):
- one-phase association written as Y' = K*(Plateau - Y) reproduces the
  library's explicit one-phase association fit to 1e-6 (the plan's
  acceptance test) and the closed-form reference;
- theophylline subject 1 (R datasets::Theoph; Boeckmann, Sheiner and
  Beal 1994), one-compartment first-order absorption as an ODE,
  reproduces the closed-form fit;
- total binding with ligand depletion written implicitly reproduces the
  fit of its explicit inverse (a quadratic root).
"""

import json
import math
import random
from pathlib import Path

import numpy as np
import pytest

from opendose import api, formulas, nlfit, usersolve, userequation as ue

REF = json.loads((Path(__file__).parent / "reference" / "user_ode.json")
                 .read_text())

ASSOC = "Y' = K*(Plateau - Y)"
ASSOC_RULES = {"Y0": "1*YATXMIN", "Plateau": "1*YMAX", "K": "1/XMID"}
THEOPH = "Y' = Dose*ka/V*exp(-ka*X) - ke*Y\nY(0) = 0"
THEOPH_OPTS = {"rules": {"ka": 1.5, "ke": 0.1, "V": 0.5},
               "constraints": {"Dose": REF["theoph"]["dose"]}}
DEPLETION = "Y = Bmax*(X-Y)/(Kd + (X-Y))"


def _values(fit, names):
    return {k: fit["params"][k]["value"] for k in names}


def _close(got, want, rel):
    for k, v in want.items():
        assert got[k] == pytest.approx(v, rel=rel), k


def _fit(text, x, y, **kw):
    return ue.fit_user_equation(x, y, ue.UserEquation(text, **kw))


# ------------------------------------------------------------ references

class TestReferences:
    def test_association_ode_equals_library_fit(self):
        ref = REF["association"]
        ode = _fit(ASSOC, ref["x"], ref["y"], rules=ASSOC_RULES)
        lib = nlfit.fit_model(ref["x"], ref["y"], "one_phase_association")
        names = ["Y0", "Plateau", "K"]
        _close(_values(ode, names), _values(lib, names), 1e-6)
        _close(_values(ode, names), ref["params"], 1e-6)
        _close({k: ode["params"][k]["se"] for k in names}, ref["se"], 1e-5)
        # the integration error (rtol 1e-10) moves the SS in its 7th digit
        assert ode["goodness"]["ss_res"] == pytest.approx(ref["ss"], rel=1e-6)

    # the reference's start values, and the editor's default rules
    # (lib/userEquation.ts suggestRule: ka from XMID, the others 1)
    @pytest.mark.parametrize("rules", [THEOPH_OPTS["rules"],
                                       {"ka": "1*XMID", "ke": 1, "V": 1}])
    def test_theophylline_subject_1(self, rules):
        ref = REF["theoph"]
        fit = _fit(THEOPH, ref["t"], ref["conc"], rules=rules,
                   constraints=THEOPH_OPTS["constraints"])
        names = ["ka", "ke", "V"]
        _close(_values(fit, names), ref["params"], 1e-6)
        _close({k: fit["params"][k]["se"] for k in names}, ref["se"], 1e-5)
        assert fit["goodness"]["ss_res"] == pytest.approx(ref["ss"], rel=1e-9)
        assert fit["goodness"]["df"] == ref["df"]

    @pytest.mark.parametrize("bracket", ["", "Y between 0 and X\n"])
    def test_depletion_implicit_equals_explicit_inverse(self, bracket):
        ref = REF["depletion"]
        fit = _fit(bracket + DEPLETION, ref["x"], ref["y"],
                   rules={"Bmax": "1*YMAX", "Kd": "1*XMID"})
        _close(_values(fit, ["Bmax", "Kd"]), ref["params"], 1e-6)
        _close({k: fit["params"][k]["se"] for k in ["Bmax", "Kd"]},
               ref["se"], 1e-5)

    def test_implicit_curve_is_the_inverse(self):
        eq = ue.UserEquation(DEPLETION)
        x = np.array([0, 0.1, 1, 3, 10, 100, 1e4])
        b, k = 5.0, 2.0
        s = x + k + b
        want = (s - np.sqrt(s * s - 4 * b * x)) / 2
        got = eq.evaluate(x, {"Bmax": b, "Kd": k})
        np.testing.assert_allclose(got, want, rtol=1e-12, atol=1e-13)

    def test_ode_curve_is_the_closed_form(self):
        eq = ue.UserEquation(ASSOC)
        x = np.linspace(0, 30, 61)
        p = {"Y0": 2.0, "Plateau": 50.0, "K": 0.3}
        want = 2 + 48 * (1 - np.exp(-0.3 * x))
        np.testing.assert_allclose(eq.evaluate(x, p), want, rtol=1e-9)


# ------------------------------------------------------------ parsing

def _err(text):
    res = ue.validate_equation(text)
    assert res["ok"] is False, res
    return res["errors"][0]


class TestParsing:
    def test_kinds_and_parameters(self):
        res = ue.validate_equation(ASSOC)
        assert res["ok"] and res["kind"] == "differential"
        assert res["parameters"] == ["K", "Plateau", "Y0"]
        assert res["solver"]["method"] == "DOP853"
        assert res["solver"]["rtol"] == 1e-10
        res = ue.validate_equation(DEPLETION)
        assert res["ok"] and res["kind"] == "implicit"
        assert res["parameters"] == ["Bmax", "Kd"]
        assert ue.validate_equation("Y = A*X")["kind"] == "explicit"

    def test_named_start_and_x0(self):
        eq = ue.UserEquation("Y(2.5) = Start\nY' = -K*Y")
        assert eq.params == ["Start", "K"]
        x = np.array([0.0, 2.5, 4.0])
        got = eq.evaluate(x, {"Start": 3.0, "K": 0.4})
        np.testing.assert_allclose(got, 3 * np.exp(-0.4 * (x - 2.5)),
                                   rtol=1e-9)

    def test_prism_bracket_notation_for_the_start(self):
        eq = ue.UserEquation("Y' = -K*Y\nY[0] = Y0")
        assert eq.params == ["K", "Y0"]

    def test_intermediates_may_use_y(self):
        eq = ue.UserEquation("Free = Plateau - Y\nY' = K*Free")
        assert eq.parsed.intermediates == ["Free"]
        p = {"Plateau": 10.0, "K": 1.0, "Y0": 0.0}
        assert eq.evaluate([1.0], p)[0] == pytest.approx(10 * (1 - math.exp(-1)),
                                                        rel=1e-9)

    def test_implicit_multiline(self):
        text = ("Free = X - Y\nSpecific = Bmax*Free/(Kd + Free)\n"
                "Y = Specific + NS*Free")
        eq = ue.UserEquation(text)
        assert eq.kind == "implicit" and eq.params == ["Bmax", "Kd", "NS"]
        y = eq.evaluate([4.0], {"Bmax": 5, "Kd": 2, "NS": 0.1})[0]
        free = 4 - y
        assert y == pytest.approx(5 * free / (2 + free) + 0.1 * free, rel=1e-13)

    @pytest.mark.parametrize("text, words", [
        ("dY/dX = -K*Y", "Y' = ..."),
        ("Y' = -K*Y\nY = 2*X", "cannot also assign Y"),
        ("Y(0) = 1\nY = A*X", "starting value of a differential"),
        ("Y' = K*(Y0 - Y)", "Y0 names the starting value"),
        ("A' = -K*A", "only Y can have a derivative"),
        ("Y(0) = A*X\nY' = -K*Y", "not X"),
        ("Y between 0 and 10\nY = A*X", "not implicit"),
        ("Y between 0 and Y\nY = A*(X-Y)", "not Y"),
        ("Y between 0, 10\nY = A*(X-Y)", "'Y between lo and hi'"),
    ])
    def test_errors(self, text, words):
        assert words in _err(text)["message"]

    def test_error_is_anchored(self):
        e = _err("Y(0) = A*X\nY' = -K*Y")
        assert (e["line"], e["column"]) == (1, 10)

    def test_dataset_lines(self):
        eq = ue.UserEquation("<A>Y' = -K*Y\n<B>Y' = -2*K*Y")
        assert eq.parsed.dataset_specific
        p = {"K": 0.5, "Y0": 4.0}
        assert eq.evaluate([1.0], p, 0)[0] == pytest.approx(4 * math.exp(-0.5))
        assert eq.evaluate([1.0], p, 1)[0] == pytest.approx(4 * math.exp(-1))
        with pytest.raises(ValueError, match="for data set C"):
            eq.evaluate([1.0], p, 2)


# ------------------------------------------------------------ edge cases

class TestEdgeCases:
    def test_backward_unsorted_duplicates_and_blanks(self):
        eq = ue.UserEquation("Y(5) = A\nY' = -K*Y")
        x = np.array([7.0, np.nan, 0.0, 5.0, 7.0, 2.0])
        got = eq.evaluate(x, {"A": 1.0, "K": 0.2})
        want = np.exp(-0.2 * (x - 5))
        assert math.isnan(got[1])
        np.testing.assert_allclose(np.delete(got, 1), np.delete(want, 1),
                                   rtol=1e-9)

    def test_blow_up_is_reported_not_dropped(self):
        eq = ue.UserEquation("Y' = Y^2")         # Y = 1/(1 - X) for Y0 = 1
        p = {"Y0": 1.0}
        got = eq.evaluate([0.5, 2.0], p)
        assert got[0] == pytest.approx(2.0, rel=1e-8)
        assert math.isnan(got[1])
        why = eq.solve_problem([0.5, 2.0], p)
        assert "could not be solved beyond X = 1 (DOP853" in why

    def test_start_that_is_not_a_number(self):
        eq = ue.UserEquation("Y(0) = ln(A)\nY' = -Y")
        assert "starting value Y(0) is not a finite" in eq.solve_problem(
            [1.0], {"A": -1.0})

    def test_stiff_equation_switches_to_lsoda(self):
        eq = ue.UserEquation("Y' = -L*(Y - cos(X))")
        x = np.array([1.0, 5.0, 10.0])
        got = eq.evaluate(x, {"L": 1e6, "Y0": 1.0})
        # quasi-steady state Y = cos(X) + sin(X)/L
        np.testing.assert_allclose(got, np.cos(x) + np.sin(x) / 1e6,
                                   atol=1e-7)
        assert eq.solver()["methods_used"] == ["LSODA"]

    def test_time_limit_stops_the_fit_with_a_message(self, monkeypatch):
        monkeypatch.setattr(usersolve, "TIME_LIMIT_SECONDS", 0.0)
        ref = REF["theoph"]
        res = api.analyze({"analysis": "dose_response", "data": {
            "x": ref["t"], "datasets": [{"name": "1", "ys": [[v] for v in
                                                            ref["conc"]]}]},
            "options": {"user_equation": {"text": THEOPH, **THEOPH_OPTS}}})
        assert "stopped after 0 s" in res["datasets"][0]["error"]

    def test_no_root_fails_the_fit_and_says_where(self):
        ref = REF["depletion"]
        res = api.analyze({"analysis": "dose_response", "data": {
            "x": ref["x"], "datasets": [{"name": "A", "ys": [[v] for v in
                                                            ref["y"]]}]},
            "options": {"user_equation": {
                "text": "Y between 0 and 3\n" + DEPLETION,
                "rules": {"Bmax": 5, "Kd": 2}}}})
        err = res["datasets"][0]["error"]
        assert "no root of the implicit equation between the limits" in err
        assert "16, 32, 64; widen them" in err

    def test_no_root_without_bracket(self):
        eq = ue.UserEquation("Y = A + Y^2 + 0*X")   # no real root for A > 1/4
        y = eq.evaluate([1.0], {"A": 1.0})
        assert math.isnan(y[0])
        assert "no root of the implicit equation at X = 1;" in \
            eq.solve_problem([1.0], {"A": 1.0})

    def test_too_few_points(self):
        res = api.analyze({"analysis": "dose_response", "data": {
            "x": [0, 1], "datasets": [{"name": "A", "ys": [[1], [2]]}]},
            "options": {"user_equation": {"text": ASSOC}}})
        assert res["datasets"][0]["error"]

    @pytest.mark.parametrize("scale", [1e-12, 1e12])
    def test_y_units_scale_the_plateau_only(self, scale):
        ref = REF["association"]
        fit = _fit(ASSOC, ref["x"], np.asarray(ref["y"]) * scale,
                   rules=ASSOC_RULES)
        assert fit["params"]["K"]["value"] == pytest.approx(
            ref["params"]["K"], rel=1e-6)
        assert fit["params"]["Plateau"]["value"] == pytest.approx(
            ref["params"]["Plateau"] * scale, rel=1e-6)

    def test_x_units_scale_the_rate(self):
        ref = REF["association"]
        fit = _fit(ASSOC, np.asarray(ref["x"]) * 60, ref["y"],
                   rules=ASSOC_RULES)
        assert fit["params"]["K"]["value"] == pytest.approx(
            ref["params"]["K"] / 60, rel=1e-6)

    def test_global_fit_equals_the_explicit_global_fit(self):
        ref = REF["association"]
        x = ref["x"]
        y2 = list(np.asarray(ref["y"]) * 0.5 + 1)
        data = {"x": x, "datasets": [
            {"name": "A", "ys": [[v] for v in ref["y"]]},
            {"name": "B", "ys": [[v] for v in y2]}]}

        def run(text):
            return api.analyze({"analysis": "global_model_fit", "data": data,
                                "options": {"user_equation": {
                                    "text": text, "rules": ASSOC_RULES,
                                    "constraints": {"K": "shared"}}}})
        ode = run(ASSOC)
        exp = run("Y = Y0 + (Plateau - Y0)*(1 - exp(-K*X))")
        for a, b in zip(ode["datasets"], exp["datasets"]):
            for k in ("Y0", "Plateau", "K"):
                assert a["params"][k]["value"] == pytest.approx(
                    b["params"][k]["value"], rel=1e-6)


# ------------------------------------------------------------ compiler

_EXPRS = [
    "A + B*X", "A - B/X", "A^B", "(-A)^B", "X^(1/3)", "-A*X",
    "exp(A*X)", "ln(X)", "log(X)", "log10(X)", "log2(X)", "sqrt(X)",
    "sqr(A)", "abs(X - A)", "sin(X)", "cos(X)", "tan(X)", "arctan(X)",
    "erf(X)", "gamma(X)", "max(A, X)", "min(A, X, B)", "int(X)",
    "IF(X > A, X, A)", "IF(X <= A AND B > 0, 1, 2)", "X = A", "X <> A",
    "NOT(X < A)", "A OR X", "zdist(X)", "normdist(X, A, 2)", "ceil(X)",
    "round(X, 1)", "sgn(X)", "pi*X", "X MOD 3", "1/(X - X)",
    "exp(1000*X)", "arcsin(X)", "logit(X)",
]


def test_compiled_expressions_agree_with_formulas():
    """usersolve.compile_scalar gives formulas.evaluate's value, NaN where
    it gives a blank, on edge inputs (0, negatives, NaN, overflow)."""
    rng = random.Random(3)
    slots = {"X": 0, "A": 1, "B": 2}
    xs = [0.0, -0.0, 1.0, -2.5, 0.5, 3.0, 1e300, -1e-300, math.nan]
    for text in _EXPRS:
        node = formulas.parse(text)
        fn = usersolve.compile_scalar(node, slots)
        for _ in range(40):
            x = rng.choice(xs + [rng.uniform(-5, 5)])
            a = rng.choice([0.0, -1.0, 2.0, 0.5, math.nan, rng.uniform(-3, 3)])
            b = rng.choice([0.0, 3.0, -0.5, rng.uniform(-3, 3)])
            want = float(formulas.evaluate(node, {"X": x, "A": a, "B": b}))
            with np.errstate(all="ignore"):
                got = fn([x, a, b])
            if math.isnan(want):
                assert math.isnan(got), (text, x, a, b, got)
            else:
                # the two paths compute powers with different library calls,
                # which may round apart in the last digit on some machines
                assert got == want or math.isclose(
                    got, want, rel_tol=4 * math.ulp(1.0)), (text, x, a, b, got, want)
