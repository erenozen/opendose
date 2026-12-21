"""Two-way ANOVA without assuming equal variances.

Tests: each term of the full (interaction) model by a Wald F test with
heteroscedasticity-consistent standard errors, HC3 (MacKinnon & White
1985; Long & Ervin 2000 recommend HC3 for small samples): with effect
(sum-to-zero) coding, beta = (X'X)^-1 X'y, residuals e, leverages h,

    V = (X'X)^-1 X' diag(e^2 / (1 - h)^2) X (X'X)^-1,
    F = b_T' V_TT^-1 b_T / q,   P from F(q, n - p),

b_T the q coefficients of the term (Type III). This is what R's
car::Anova(lm(y ~ A * B, contrasts = contr.sum), type = 3,
white.adjust = "hc3") reports. Every cell needs two or more values (a
cell of one has leverage 1, where HC3 is undefined).

Follow-up comparisons: Games-Howell within each family (the cells of a
row, or of a column): each pair's own variances, Welch-Satterthwaite df,
studentized range for the family's number of means (as after Welch's
one-way ANOVA). Main-effect (marginal mean) comparisons are not offered:
they would pool cells whose variances differ.
"""

from __future__ import annotations

import numpy as np
from scipy import stats

from .moretests import comparison_family, unequal_variance_comparisons
from .twoway import _design, _effect_columns


def hc3_two_way(cells, *, row_factor: str = "Rows", col_factor: str = "Columns") -> dict:
    y, ri, ci = _design(cells)
    a, b = int(ri.max()) + 1, int(ci.max()) + 1
    if a < 2 or b < 2:
        raise ValueError("two-way ANOVA needs >= 2 rows and >= 2 dataset columns")
    counts = np.zeros((a, b), int)
    for i, j in zip(ri, ci):
        counts[i, j] += 1
    if (counts < 2).any():
        raise ValueError("without assuming equal variances, every cell needs at least 2 values")
    A = _effect_columns(ri, a)
    B = _effect_columns(ci, b)
    AB = np.column_stack([A[:, i] * B[:, j] for i in range(a - 1) for j in range(b - 1)])
    X = np.column_stack([np.ones(y.size), A, B, AB])
    n, p = X.shape
    XtX_inv = np.linalg.inv(X.T @ X)
    beta = XtX_inv @ X.T @ y
    e = y - X @ beta
    h = np.einsum("ij,jk,ik->i", X, XtX_inv, X)
    meat = X.T @ (X * (e ** 2 / (1 - h) ** 2)[:, None])
    V = XtX_inv @ meat @ XtX_inv
    df_den = n - p
    blocks = {"interaction": list(range(a + b - 1, p)),
              row_factor: list(range(1, a)),
              col_factor: list(range(a, a + b - 1))}
    sources = {}
    for label, idx in blocks.items():
        bt = beta[idx]
        q = len(idx)
        f = float(bt @ np.linalg.solve(V[np.ix_(idx, idx)], bt) / q)
        sources[label] = {"F": f, "df_num": q, "df_den": int(df_den),
                          "p": float(stats.f.sf(f, q, df_den))}
    return {"method": "hc3", "sources": sources, "n": int(n),
            "label": "Wald F tests with HC3 heteroscedasticity-consistent standard errors"}


def games_howell_two_way(cells, *, direction: str = "columns_within_rows",
                         row_names=None, col_names=None, ci_level: float = 0.95) -> dict:
    a, b = len(cells), len(cells[0]) if cells else 0
    row_names = row_names or [f"Row {i + 1}" for i in range(a)]
    col_names = col_names or [f"Column {j + 1}" for j in range(b)]
    clean = [[[float(v) for v in cell if v is not None] for cell in row] for row in cells]
    if direction == "columns_within_rows":
        fams = [(row_names[i], [(col_names[j], clean[i][j]) for j in range(b)]) for i in range(a)]
    elif direction == "rows_within_columns":
        fams = [(col_names[j], [(row_names[i], clean[i][j]) for i in range(a)]) for j in range(b)]
    else:
        raise ValueError("without assuming equal variances, compare cell means within rows or "
                         "within columns (main-effect means would pool cells whose variances differ)")
    comparisons, family_blocks = [], []
    for fam_label, fam in fams:
        groups = [(nm, v) for nm, v in fam if len(v) >= 2]
        k = len(groups)
        if k < 2:
            continue
        res = unequal_variance_comparisons([v for _, v in groups], "games_howell",
                                           names=[nm for nm, _ in groups], ci_level=ci_level)
        m = res["n_comparisons"]
        family_blocks.append({"name": fam_label, "n_means": k, "n_comparisons": m,
                              **comparison_family(m, "games_howell",
                                                  f"{fam_label}: all pairs of {k} means")})
        for c in res["comparisons"]:
            comparisons.append({
                "family": fam_label, "pair": c["pair"], "difference": c["difference"],
                "se": c["se"], "ci95": c["ci"], "statistic": c["statistic"], "df": c["df"],
                "p_adjusted": c["p_adjusted"], "significant_05": c["significant_05"],
                "p_unadjusted": c["p_unadjusted"], "family_size": m, "method": "games_howell",
            })
    what = "row" if direction == "columns_within_rows" else "column"
    sizes = sorted({blk["size"] for blk in family_blocks}) or [0]
    size_txt = f"{sizes[0]}" if len(sizes) == 1 else f"{sizes[0]}-{sizes[-1]}"
    return {"method": "games_howell", "direction": direction, "comparisons": comparisons,
            "families": family_blocks,
            "family": {"size": sizes[-1], "method": "games_howell",
                       "label": (f"Games-Howell, {size_txt} comparisons within each {what} "
                                 f"({len(family_blocks)} separate families)"),
                       "n_families": len(family_blocks), "per_family": True}}
