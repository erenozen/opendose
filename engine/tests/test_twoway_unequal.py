"""Two-way ANOVA without assuming equal variances (opendose.twoway_robust).

R references (base R, by hand; the same numbers as car::Anova(lm(y ~ A *
B, contrasts = contr.sum), type = 3, white.adjust = "hc3")):
    X <- model.matrix(~ A * B, contrasts.arg = list(A = "contr.sum", B = "contr.sum"))
    V <- XtXi %*% crossprod(X * (e / (1 - h))) %*% XtXi; F = b' V^-1 b / q
Games-Howell: ptukey(|d| / se * sqrt(2), k, Welch df, lower.tail = FALSE).
"""

import pytest

from opendose import api, twoway_robust

CELLS = [[[10.1, 11.9, 9.4, 12.8], [14.2, 19.5, 11.1], [13.0, 13.4, 12.7, 13.9, 12.2]],
         [[11.5, 12.0, 11.2], [20.4, 26.1, 15.3, 22.8], [16.0, 17.2, 15.1]]]


def test_hc3_wald_tests_match_r():
    r = twoway_robust.hc3_two_way(CELLS)["sources"]
    assert r["interaction"]["F"] == pytest.approx(2.61470532668, rel=1e-10)
    assert r["interaction"]["p"] == pytest.approx(0.104101349076, rel=1e-9)
    assert r["Rows"]["F"] == pytest.approx(5.48761751276, rel=1e-10)
    assert r["Rows"]["p"] == pytest.approx(0.0324086533022, rel=1e-9)
    assert r["Columns"]["F"] == pytest.approx(16.4740445681, rel=1e-10)
    assert r["Columns"]["p"] == pytest.approx(0.000130338861576, rel=1e-8)
    assert (r["Columns"]["df_num"], r["Columns"]["df_den"]) == (2, 16)


def test_games_howell_within_rows_match_r():
    c = twoway_robust.games_howell_two_way(CELLS)["comparisons"]
    first = c[0]
    assert first["family"] == "Row 1" and first["pair"] == "Column 1 vs. Column 2"
    assert first["difference"] == pytest.approx(-3.88333333333, rel=1e-10)
    assert first["df"] == pytest.approx(2.41479047003, rel=1e-10)
    assert first["p_adjusted"] == pytest.approx(0.424327013831, rel=1e-5)
    assert c[2]["p_adjusted"] == pytest.approx(0.754854849834, rel=1e-5)
    assert len(c) == 6


def test_needs_two_values_per_cell_and_cell_families():
    with pytest.raises(ValueError, match="at least 2 values"):
        twoway_robust.hc3_two_way([[[1.0, 2.0], [3.0]], [[1.0, 2.0], [4.0, 5.0]]])
    with pytest.raises(ValueError, match="within rows or within columns"):
        twoway_robust.games_howell_two_way(CELLS, direction="row_means")


def test_api_option():
    data = {"datasets": [{"name": f"C{j + 1}", "ys": [CELLS[i][j] for i in range(2)]} for j in range(3)]}
    out = api.analyze({"analysis": "two_way_anova", "data": data,
                       "options": {"variances": "unequal", "comparisons": "tukey"}})
    assert out["unequal_variances"]["sources"]["Rows"]["p"] == pytest.approx(0.0324086533022, rel=1e-9)
    assert out["multiple_comparisons"]["method"] == "games_howell"
    plain = api.analyze({"analysis": "two_way_anova", "data": data, "options": {"comparisons": "tukey"}})
    assert "unequal_variances" not in plain and plain["multiple_comparisons"]["method"] == "tukey"
