"""P-130 factorial ANOVA with four or more factors (opendose.nway) against
statsmodels ols + anova_lm(typ = 3) with sum-to-zero coding, the cell-
means model's t_test for contrasts and marginal means, and scipy's
studentized range for Tukey (engine/tests/reference/nway_anova.py), plus
edge cases and invariances."""

import json
import pathlib

import numpy as np
import pytest

from opendose import api, nway

HERE = pathlib.Path(__file__).parent
REF = json.loads((HERE / "reference" / "nway_anova.json").read_text())
FACTORS = ["Sex", "Genotype", "Diet", "Dose"]


def variables(rows, names=("Weight", *FACTORS)):
    return [{"name": k, "values": [r[k] for r in rows]} for k in names]


def run(rows, **opt):
    return nway.nway_long(variables(rows), "Weight", FACTORS, {"levels": REF["levels"], **opt})


def specs(case):
    return [{"coefficients": c["coefficients"], "planned": c["planned"]}
            for c in REF[case]["contrasts"]]


@pytest.mark.parametrize("case", ["balanced", "unbalanced"])
def test_type3_table_matches_statsmodels(case):
    ref = REF[case]
    r = run(ref["rows"])
    assert len(r["anova"]) == 15 == len(ref["anova"])
    for row in r["anova"]:
        want = ref["anova"][row["term"]]
        assert row["df"] == want["df"]
        assert row["ss"] == pytest.approx(want["ss"], rel=1e-9, abs=1e-10)
        assert row["F"] == pytest.approx(want["F"], rel=1e-9, abs=1e-10)
        assert row["p"] == pytest.approx(want["p"], rel=1e-7, abs=1e-15)
    assert r["residual"]["df"] == ref["residual"]["df"]
    assert r["residual"]["ss"] == pytest.approx(ref["residual"]["ss"], rel=1e-10)
    assert r["r_squared"] == pytest.approx(ref["r_squared"], rel=1e-10)
    assert r["balanced"] is (case == "balanced")


def test_published_numbers_of_the_acceptance_dataset():
    # the 2 x 2 x 2 x 3 acceptance test at display precision (the e2e
    # step reads the same numbers off the results sheet)
    r = run(REF["balanced"]["rows"])
    rows = {x["term"]: x for x in r["anova"]}
    assert r["design"] == "2 × 2 × 2 × 3" and r["n"] == 72 and r["n_cells"] == 24
    assert rows["Genotype"]["F"] == pytest.approx(REF["balanced"]["anova"]["Genotype"]["F"], rel=1e-9)
    assert round(rows["Genotype"]["F"], 2) == 115.39
    assert rows["Dose"]["df"] == 2
    assert rows["Sex × Genotype × Diet × Dose"]["df"] == 2
    assert r["residual"]["df"] == 48


@pytest.mark.parametrize("case", ["balanced", "unbalanced"])
def test_contrasts_and_marginal_means_match_the_cell_means_model(case):
    ref = REF[case]
    r = run(ref["rows"], custom_contrasts=specs(case), comparisons="tukey",
            comparison_factors=["Dose"])
    cc = r["custom_contrasts"]
    assert cc["names"] == ref["cell_labels"]
    for got, want in zip(cc["contrasts"], ref["contrasts"]):
        assert got["estimate"] == pytest.approx(want["estimate"], rel=1e-10, abs=1e-12)
        assert got["se"] == pytest.approx(want["se"], rel=1e-10)
        assert got["t"] == pytest.approx(want["t"], rel=1e-9)
        assert got["p"] == pytest.approx(want["p"], rel=1e-7, abs=1e-15)
    assert cc["contrasts"][0]["kind"] == "planned"
    assert cc["contrasts"][1]["kind"] == "post hoc"
    assert cc["contrasts"][1]["adjustment"].startswith("Scheffe (23,")
    for f in FACTORS:
        for got, want in zip(r["marginal_means"][f], ref["marginal_means"][f]):
            assert got["level"] == want["level"]
            assert got["mean"] == pytest.approx(want["mean"], rel=1e-12)
            assert got["se"] == pytest.approx(want["se"], rel=1e-10)
    fam = r["comparisons"][0]
    assert fam["factor"] == "Dose" and fam["method"] == "tukey"
    for got, want in zip(fam["comparisons"], ref["tukey_dose"]):
        assert got["pair"] == want["pair"]
        assert got["difference"] == pytest.approx(want["difference"], rel=1e-10)
        assert got["se"] == pytest.approx(want["se"], rel=1e-10)
        assert got["p_adjusted"] == pytest.approx(want["p_adjusted"], rel=1e-5, abs=1e-12)


def test_api_handler_round_trip():
    rows = REF["balanced"]["rows"]
    out = api.analyze({"analysis": "nway_anova", "data": {"variables": variables(rows)},
                       "options": {"outcome": "Weight", "factors": FACTORS,
                                   "levels": REF["levels"], "comparisons": "bonferroni"}})
    assert out["analysis"] == "nway_anova", out.get("error")
    assert {x["term"] for x in out["anova"]} == set(REF["balanced"]["anova"])
    assert [fam["factor"] for fam in out["comparisons"]] == FACTORS
    assert api.analyze({"analysis": "nway_anova", "data": {"variables": variables(rows)},
                        "options": {"outcome": "Weight"}})["error"].startswith("nway_anova needs")


# ------------------------------------------------------------ edge cases

def test_empty_cell_is_refused_with_its_name():
    rows = [r for r in REF["balanced"]["rows"]
            if not (r["Sex"] == "M" and r["Genotype"] == "KO" and r["Diet"] == "HFD" and r["Dose"] == "10")]
    with pytest.raises(ValueError) as e:
        run(rows)
    msg = str(e.value)
    assert "1 of 24 combinations" in msg
    assert "Sex M / Genotype KO / Diet HFD / Dose 10" in msg


def test_one_value_per_cell_has_no_residual():
    seen, rows = set(), []
    for r in REF["balanced"]["rows"]:
        key = tuple(r[f] for f in FACTORS)
        if key not in seen:
            seen.add(key)
            rows.append(r)
    with pytest.raises(ValueError, match="no residual"):
        run(rows)


def test_single_level_and_factor_counts():
    rows = [r for r in REF["balanced"]["rows"] if r["Sex"] == "F"]
    with pytest.raises(ValueError, match="Sex has a single level"):
        run(rows)
    with pytest.raises(ValueError, match="2 to 6 factors"):
        nway.nway_long(variables(REF["balanced"]["rows"]), "Weight", ["Sex"])
    with pytest.raises(ValueError, match="different variables"):
        nway.nway_long(variables(REF["balanced"]["rows"]), "Weight", ["Sex", "Sex"])
    with pytest.raises(ValueError, match="at least 3 complete rows"):
        nway.nway_long(variables(REF["balanced"]["rows"][:2]), "Weight", FACTORS)


def test_missing_values_are_left_out_and_counted():
    rows = [dict(r) for r in REF["balanced"]["rows"]]
    rows[0]["Weight"] = ""
    rows[5]["Diet"] = None
    rows[9]["Weight"] = "n/a"
    r = run(rows)
    assert r["n"] == 69
    assert r["warnings"][0].startswith("3 rows with a blank or non-numeric value")


def test_all_values_equal_gives_zero_sums_of_squares_without_crashing():
    rows = [dict(r, Weight=5.0) for r in REF["balanced"]["rows"]]
    r = run(rows)
    assert r["residual"]["ss"] == pytest.approx(0.0, abs=1e-20)
    assert all(x["ss"] == pytest.approx(0.0, abs=1e-18) for x in r["anova"])
    assert r["r_squared"] is None
    assert all(x["F"] is None and x["p"] is None for x in r["anova"])
    assert r["no_residual_scatter"] and "no residual variation" in r["warnings"][0]


def test_too_many_cells_refused():
    n = 600
    vars_ = [{"name": "y", "values": list(range(n))},
             {"name": "A", "values": [i % 30 for i in range(n)]},
             {"name": "B", "values": [i % 29 for i in range(n)]}]
    with pytest.raises(ValueError, match="at most 512"):
        nway.nway_long(vars_, "y", ["A", "B"])


# ------------------------------------------------------------ invariances

def test_units_scale_and_order_invariance():
    rows = REF["unbalanced"]["rows"]
    base = run(rows)
    scaled = run([dict(r, Weight=r["Weight"] * 1e6) for r in rows])
    tiny = run([dict(r, Weight=r["Weight"] * 1e-12) for r in rows])
    for a, b, c in zip(base["anova"], scaled["anova"], tiny["anova"]):
        assert b["F"] == pytest.approx(a["F"], rel=1e-8)
        assert c["F"] == pytest.approx(a["F"], rel=1e-8)
        assert b["ss"] == pytest.approx(a["ss"] * 1e12, rel=1e-8)
    rng = np.random.default_rng(3)
    shuffled = [rows[i] for i in rng.permutation(len(rows))]
    perm = run(shuffled)
    for a, b in zip(base["anova"], perm["anova"]):
        assert b["F"] == pytest.approx(a["F"], rel=1e-10)
    # reordering the factors (and levels) permutes the terms only
    other = nway.nway_long(variables(rows), "Weight", ["Dose", "Diet", "Genotype", "Sex"],
                           {"levels": {"Dose": ["10", "1", "0"]}})
    key = lambda t: frozenset(t.split(" × "))  # noqa: E731
    want = {key(x["term"]): x["F"] for x in base["anova"]}
    for x in other["anova"]:
        assert x["F"] == pytest.approx(want[key(x["term"])], rel=1e-9)
