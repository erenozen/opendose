"""Factorial ANOVA with two to six factors from a long table (one row per
value, one column per factor), Type III sums of squares, marginal-means
comparisons and contrasts over the cell means.

Model: the full factorial y ~ A * B * C * ... fitted by least squares
with sum-to-zero (effect) coding, so each term's Type III sum of squares
is the rise in residual SS when only its columns are dropped (Searle
1987, Linear Models for Unbalanced Data, ch. 4; R's car::Anova(type =
3) and statsmodels' anova_lm(typ = 3) with C(x, Sum) contrasts). With
the full model the drop is computed in one fit:

    SS_T = b_T' [(X'X)^-1]_TT^-1 b_T,

b_T the coefficients of term T. Each F is MS_T / MS_residual on (df_T,
N - number of cells).

Every combination of the factor levels needs at least one value: with an
empty cell the full-factorial Type III hypotheses are not estimable (the
interaction contrasts through that cell have no data), so the analysis
refuses and names the empty cells instead of testing a different
hypothesis (Searle 1987, ch. 9; Maxwell & Delaney 2004, ch. 7).

Means are least-squares (estimated marginal) means: the cell means of
the full model are the observed cell means; a factor's marginal mean is
the unweighted average of the cell means at that level, Var = MS_res *
sum w^2 / n_cell (emmeans' reference grid with equal weights). Each
factor's marginal means are compared pairwise as one family (Tukey,
Bonferroni, Sidak, Holm-Sidak, Fisher's LSD, FDR, or Dunnett against the
first level) with the pooled residual (opendose.threeway.compare_means).

Contrasts over the cell means (P-83's custom_contrasts: coefficients
that add up to 0, planned with its own t test or post hoc with
Scheffe's adjustment over all the cell means; emmeans::contrast on the
cell-means grid gives the same estimate, SE and t).

Only numpy and scipy are used, so the module runs under Pyodide.
"""

from __future__ import annotations

import math
from itertools import combinations, product

import numpy as np
from scipy import stats

from . import effectsize
from .mixed_nested import _label, _missing, _num, _order
from .threeway import compare_means
from .twoway_contrasts import custom_contrasts

MAX_FACTORS = 6
MAX_CELLS = 512
SOURCE = ("Searle 1987, Linear Models for Unbalanced Data, ch. 4 (Type "
          "III sums of squares); Maxwell & Delaney 2004, Designing "
          "Experiments and Analyzing Data, ch. 7-8")


def _effect(codes, k):
    """Sum-to-zero coding: k - 1 columns, the last level -1."""
    cols = np.zeros((codes.size, k - 1))
    for lv in range(k - 1):
        cols[codes == lv, lv] = 1.0
    cols[codes == k - 1, :] = -1.0
    return cols


def _product(blocks):
    cols = [np.ones(blocks[0].shape[0])]
    for blk in blocks:
        cols = [c * blk[:, j] for c in cols for j in range(blk.shape[1])]
    return np.column_stack(cols)


def nway_anova(y, factors, *, ci_level=0.95, comparisons=None,
               comparison_factors=None, contrasts=None, alpha=0.05,
               q=0.05) -> dict:
    """y: values; factors: [(name, codes, levels)] with 2 to 6 factors;
    comparisons: a method of threeway.compare_means or None;
    comparison_factors: names of the factors whose marginal means are
    compared (default all); contrasts: custom contrast specs over the
    cell means in row-major order (the first factor varies slowest)."""
    y = np.asarray(y, float)
    n = y.size
    k = len(factors)
    if not 2 <= k <= MAX_FACTORS:
        raise ValueError(f"choose 2 to {MAX_FACTORS} factors")
    for nm, _, lv in factors:
        if len(lv) < 2:
            raise ValueError(f"{nm} has a single level ({lv[0] if lv else 'none'}): "
                             "a factor needs two or more levels")
    sizes = [len(lv) for _, _, lv in factors]
    n_cells = int(np.prod(sizes))
    if n_cells > MAX_CELLS:
        raise ValueError(f"{' x '.join(map(str, sizes))} = {n_cells} cells; at "
                         f"most {MAX_CELLS} are analysed")
    names = [nm for nm, _, _ in factors]
    codes = [np.asarray(c, int) for _, c, _ in factors]
    levels = [list(lv) for _, _, lv in factors]
    cells = list(product(*[range(s) for s in sizes]))
    cell_index = {c: i for i, c in enumerate(cells)}
    which = np.array([cell_index[tuple(int(cc[r]) for cc in codes)]
                      for r in range(n)], int) if n else np.zeros(0, int)
    counts = np.bincount(which, minlength=n_cells)

    def cell_name(c):
        return " / ".join(f"{names[f]} {levels[f][i]}" for f, i in enumerate(c))

    empty = [cells[i] for i in range(n_cells) if counts[i] == 0]
    if empty:
        listed = "; ".join(cell_name(c) for c in empty[:4])
        more = f" and {len(empty) - 4} more" if len(empty) > 4 else ""
        raise ValueError(
            f"{len(empty)} of {n_cells} combinations of the factors have no "
            f"value: {listed}{more}. A full-factorial ANOVA needs data in "
            "every combination; enter the missing values, or leave a factor "
            "out")
    df_res = n - n_cells
    if df_res < 1:
        raise ValueError("every combination holds a single value, so there is "
                         "no residual to test against: enter two or more "
                         "values in at least one combination")

    # design: intercept + every term (subsets of factors, lowest order first)
    E = [_effect(codes[f], sizes[f]) for f in range(k)]
    terms = [s for r in range(1, k + 1) for s in combinations(range(k), r)]
    blocks, spans = [np.ones((n, 1))], {}
    col = 1
    for t in terms:
        B = _product([E[f] for f in t])
        spans[t] = list(range(col, col + B.shape[1]))
        blocks.append(B)
        col += B.shape[1]
    X = np.column_stack(blocks)
    XtX = X.T @ X
    C = np.linalg.inv(XtX)
    beta = C @ (X.T @ y)
    resid = y - X @ beta
    ss_res = float(resid @ resid)
    ms_res = ss_res / df_res
    ss_total = float(((y - y.mean()) ** 2).sum())
    # no scatter within any cell (rounding aside): F is undefined
    flat = ss_res <= 1e-20 * max(float(y @ y), 1e-300)
    if flat:
        ss_res, ms_res = 0.0, 0.0

    def label(t):
        return " × ".join(names[f] for f in t)

    sources = {}
    table = []
    for t in terms:
        idx = spans[t]
        bt = beta[idx]
        ss = float(bt @ np.linalg.solve(C[np.ix_(idx, idx)], bt))
        df = len(idx)
        ms = ss / df
        f = ms / ms_res if not flat else None
        p = float(stats.f.sf(f, df, df_res)) if not flat else None
        row = {"term": label(t), "order": len(t), "ss": ss, "df": df,
               "ms": ms, "F": f, "p": p}
        table.append(row)
        sources[label(t)] = {"ss": ss, "df": df, "F": f}
    sources["residual"] = {"ss": ss_res, "df": df_res}
    eff = effectsize.safe(effectsize.factorial_terms, sources,
                          n_total=int(n), ss_total=ss_total)
    for row in table:
        e = (eff or {}).get(row["term"]) or {}
        row["partial_eta_squared"] = e.get("partial_eta_squared")

    # cell means (the full model reproduces them)
    sums = np.bincount(which, weights=y, minlength=n_cells)
    means = sums / counts
    sq = np.bincount(which, weights=(y - means[which]) ** 2, minlength=n_cells)
    tq = float(stats.t.ppf(0.5 + ci_level / 2, df_res))
    cell_rows = []
    for i, c in enumerate(cells):
        se = math.sqrt(ms_res / counts[i])
        cell_rows.append({
            "cell": [levels[f][j] for f, j in enumerate(c)],
            "label": " / ".join(levels[f][j] for f, j in enumerate(c)),
            "n": int(counts[i]), "mean": float(means[i]),
            "sd": math.sqrt(sq[i] / (counts[i] - 1)) if counts[i] > 1 else None,
            "se": se, "ci": [float(means[i] - tq * se), float(means[i] + tq * se)]})

    marginal = {}
    entries_of = {}
    for f in range(k):
        rows, ents = [], []
        for lv in range(sizes[f]):
            sel = [i for i, c in enumerate(cells) if c[f] == lv]
            w = 1.0 / len(sel)
            mean = float(np.sum(means[sel]) * w)
            vf = float(np.sum(w * w / counts[sel]))
            se = math.sqrt(ms_res * vf)
            rows.append({"level": levels[f][lv], "mean": mean, "se": se,
                         "ci": [mean - tq * se, mean + tq * se],
                         "n": int(counts[sel].sum())})
            ents.append({"label": levels[f][lv], "mean": mean, "vf": vf})
        marginal[names[f]] = rows
        entries_of[names[f]] = ents

    out = {
        "factor_names": names,
        "levels": {names[f]: levels[f] for f in range(k)},
        "n": int(n), "n_cells": n_cells,
        "design": " × ".join(map(str, sizes)),
        "balanced": bool(np.all(counts == counts[0])),
        "type": "III (sum-to-zero coding)",
        "anova": table,
        "residual": {"ss": ss_res, "df": int(df_res), "ms": ms_res},
        "ss_total": ss_total,
        "r_squared": 1.0 - ss_res / ss_total if ss_total > 0 else None,
        "cell_means": cell_rows,
        "marginal_means": marginal,
        "ci_level": ci_level,
        "comparisons": None,
        "custom_contrasts": None,
        "no_residual_scatter": bool(flat),
        "source": SOURCE,
    }

    if comparisons and not flat:
        fams = []
        chosen = comparison_factors or names
        for nm in chosen:
            if nm not in entries_of:
                raise ValueError(f"no factor named {nm!r} to compare")
            ents = entries_of[nm]
            if comparisons == "dunnett":
                pairs = [(i, 0) for i in range(1, len(ents))]
                ctrl = 0
            else:
                pairs = list(combinations(range(len(ents)), 2))
                ctrl = None
            res = compare_means(ents, pairs, ms_res, df_res, comparisons,
                                alpha=alpha, q=q, control=ctrl)
            res["factor"] = nm
            res["means"] = [{kk: v for kk, v in e.items() if kk != "vf"}
                            for e in ents]
            for row in res["comparisons"]:
                row["df"] = int(df_res)
            fams.append(res)
        out["comparisons"] = fams

    if contrasts:
        out["custom_contrasts"] = custom_contrasts(
            [float(m) for m in means], [int(c) for c in counts], ms_res, df_res,
            contrasts, names=[r["label"] for r in cell_rows],
            ci_level=ci_level)
    return out


def nway_long(variables, outcome, factors, options=None) -> dict:
    """Long (multiple-variables) table: variables [{"name", "values"}],
    rows aligned; the outcome read as numbers, the factors as labels.
    Rows with a blank or non-numeric outcome or a blank factor are left
    out (counted in a warning)."""
    options = options or {}
    factors = list(factors)
    cols = {v.get("name"): v.get("values") or [] for v in variables}
    used = [outcome, *factors]
    for nm in used:
        if nm not in cols:
            raise ValueError(f"no variable named {nm!r}")
    if len(set(used)) != len(used):
        raise ValueError("the outcome and the factors must be different "
                         "variables")
    n = max((len(c) for c in cols.values()), default=0)

    def at(nm, i):
        c = cols[nm]
        return c[i] if i < len(c) else None

    ys, labs = [], [[] for _ in factors]
    dropped = 0
    for i in range(n):
        v = _num(at(outcome, i))
        fv = [at(f, i) for f in factors]
        if v is None or any(_missing(x) for x in fv):
            if not all(_missing(at(nm, i)) for nm in used):
                dropped += 1
            continue
        ys.append(v)
        for kk, x in enumerate(fv):
            labs[kk].append(_label(x))
    if len(ys) < 3:
        raise ValueError("need at least 3 complete rows")
    level_opts = options.get("levels") or {}
    fac = []
    for kk, nm in enumerate(factors):
        lv = _order(labs[kk], level_opts.get(nm))
        fac.append((nm, np.array([lv.index(x) for x in labs[kk]]), lv))
    res = nway_anova(np.array(ys), fac,
                     ci_level=float(options.get("ci_level", 0.95)),
                     comparisons=options.get("comparisons") or None,
                     comparison_factors=options.get("comparison_factors") or None,
                     contrasts=options.get("custom_contrasts") or None,
                     alpha=float(options.get("alpha", 0.05)),
                     q=float(options.get("q", 0.05)))
    warnings = []
    if dropped:
        warnings.append(f"{dropped} row{'s' if dropped > 1 else ''} with a "
                        "blank or non-numeric value in the outcome or a "
                        "blank factor left out.")
    if res["no_residual_scatter"]:
        warnings.append("Every value within each combination is the same, so there is "
                        "no residual variation: F, P and the comparisons are undefined.")
    if not res["balanced"]:
        warnings.append("The cells hold different numbers of values "
                        "(unbalanced): the sums of squares are Type III and "
                        "the marginal means weight every cell equally.")
    return {"analysis": "nway_anova", "outcome": outcome,
            "formula": f"{outcome} ~ {' * '.join(factors)}",
            "method": ("Factorial ANOVA (least squares, sum-to-zero coding, "
                       "Type III sums of squares)"),
            **res, "warnings": warnings}
