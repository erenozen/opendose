"""Split into families (FEATURE-PLAN P-77) runs the engine's ordinary
dose-response fit on each compound's rows of a long table; no engine code
is new. This pins the IC50 the engine gives each of the six compounds of
the e2e table (reference/split_ic50.json) against an independent scipy
curve_fit of the same rows (reference/split_ic50.py), and checks the
identity the plan asks for: a compound's rows as the split's family holds
them (one X per row, the replicate in its first subcolumn) fit exactly as
the same subset entered by hand in the wide layout (nine X values, three
replicates side by side, the excluded value left blank).
"""

import json
import pathlib

import pytest

from opendose.api import analyze

REF = json.loads((pathlib.Path(__file__).resolve().parent / "reference" / "split_ic50.json").read_text())
X = ["1e-9", "3.162e-9", "1e-8", "3.162e-8", "1e-7", "3.162e-7", "1e-6", "3.162e-6", "1e-5"]
OPTIONS = {"model": "log_inhibitor_vs_response_4pl", "x_is_log": False, "error_bars": "sd"}


def rows_of(name: str) -> list[dict]:
    return [r for r in REF["rows"] if r["Compound"] == name]


def fit(x: list[float], ys: list[list[float | None]]) -> dict:
    res = analyze({"analysis": "dose_response",
                   "data": {"x": x, "datasets": [{"name": "Response", "ys": ys}]},
                   "options": OPTIONS})
    return res["datasets"][0]["fit"]["params"]


def long_fit(name: str) -> dict:
    kept = [r for r in rows_of(name) if not r["excluded"]]
    # as the family's XY table holds them: three subcolumns, the value in the first
    return fit([float(r["Concentration (M)"]) for r in kept],
               [[float(r["Response"]), None, None] for r in kept])


@pytest.mark.parametrize("name", sorted(REF["fits"]))
def test_engine_ic50_matches_scipy(name):
    p = long_fit(name)
    ref = REF["fits"][name]
    assert p["LogIC50"]["value"] == pytest.approx(ref["LogIC50"], abs=1e-5)
    assert f"{p['IC50']['value']:.4g}" == ref["IC50_4sig"]
    assert p["HillSlope"]["value"] == pytest.approx(ref["HillSlope"], rel=1e-3)


@pytest.mark.parametrize("name", sorted(REF["fits"]))
def test_long_rows_fit_as_the_hand_entered_wide_subset(name):
    wide: list[list[float | None]] = [[None, None, None] for _ in X]
    for r in rows_of(name):
        if r["excluded"]:
            continue
        i = X.index(r["Concentration (M)"])
        rep = int(r["Well"].split("-")[1]) - 1
        wide[i][rep] = float(r["Response"])
    hand = fit([float(v) for v in X], wide)
    long = long_fit(name)
    for k in ("LogIC50", "HillSlope", "Top", "Bottom"):
        assert long[k]["value"] == pytest.approx(hand[k]["value"], rel=1e-9, abs=1e-12)


def test_the_table_is_the_one_described():
    rows = REF["rows"]
    assert len(rows) == 6 * 9 * 3 + 1
    assert [r for r in rows if not r["Compound"]] == [rows[40]]
    assert sum(r["excluded"] for r in rows) == 1
    assert REF["fits"]["Cpd C"]["n"] == 26
