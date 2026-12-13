"""Reference values for P-130 (factorial ANOVA with four or more factors
from a long table): engine/tests/test_nway.py, the e2e step and the
ui-stage fixture.

R is not installed (car::Anova(type = 3) and emmeans::contrast cannot be
run). The oracles, all statsmodels 0.15 / scipy:

- Type III table: statsmodels ols("y ~ C(A, Sum) * C(B, Sum) * C(C, Sum)
  * C(D, Sum)") with anova_lm(typ = 3), the same sum-to-zero coding and
  Type III sums of squares as car::Anova(type = 3) with contr.sum.
- Cell-mean contrasts: the cell-means model ols("y ~ C(cell) - 1") and
  its t_test(L) for the contrast row L: estimate, SE, t and P, as
  emmeans::contrast on the cell-means grid. Scheffe's P (post hoc) from
  F = t^2 / (k - 1) on (k - 1, df_res) with scipy.stats.f.
- Marginal means of a factor: the unweighted average of its cell means
  (emmeans); their SE from the cell-means model's covariance
  (t_test of the averaging row). Tukey's adjusted P of each pair:
  scipy.stats.studentized_range.sf(|t| sqrt(2), levels, df_res).

Data (made up here, seeded): a 2 x 2 x 2 x 3 design (Sex x Genotype x
Diet x Dose), three values per cell (balanced, 72 rows), and the same
data with nine rows removed so the cells hold 1 to 3 values (unbalanced).

Run from the repository root:
  /home/eren/opendose/.venv/bin/python engine/tests/reference/nway_anova.py
"""
import json
import math
import os
from itertools import combinations, product

import numpy as np
import pandas as pd
import statsmodels.formula.api as smf
from scipy import stats
from statsmodels.stats.anova import anova_lm

HERE = os.path.dirname(__file__)
LEVELS = {"Sex": ["F", "M"], "Genotype": ["WT", "KO"], "Diet": ["Chow", "HFD"],
          "Dose": ["0", "1", "10"]}
FACTORS = list(LEVELS)
DROP = [2, 7, 13, 20, 31, 44, 50, 59, 70]


def make_data():
    rng = np.random.default_rng(130)
    rows = []
    for s, g, d, dose in product(*LEVELS.values()):
        mu = (10 + (1.5 if s == "M" else 0) + (2.0 if g == "KO" else 0)
              + (1.0 if d == "HFD" else 0) + {"0": 0, "1": 0.8, "10": 2.2}[dose]
              + (1.4 if g == "KO" and d == "HFD" else 0)
              + (0.9 if g == "KO" and dose == "10" else 0))
        for _ in range(3):
            rows.append({"Sex": s, "Genotype": g, "Diet": d, "Dose": dose,
                         "Weight": round(float(mu + rng.normal(0, 1.2)), 2)})
    return rows


def reference(rows):
    d = pd.DataFrame(rows)
    for f in FACTORS:
        d[f] = pd.Categorical(d[f], categories=LEVELS[f])
    formula = "Weight ~ " + " * ".join(f"C({f}, Sum)" for f in FACTORS)
    fit = smf.ols(formula, d).fit()
    tab = anova_lm(fit, typ=3)
    terms = {}
    for idx, row in tab.iterrows():
        if idx in ("Intercept", "Residual"):
            continue
        name = " × ".join(part.split(",")[0].replace("C(", "") for part in idx.split(":"))
        terms[name] = {"ss": float(row["sum_sq"]), "df": int(row["df"]),
                       "F": float(row["F"]), "p": float(row["PR(>F)"])}
    res = tab.loc["Residual"]
    out = {"anova": terms, "residual": {"ss": float(res["sum_sq"]), "df": int(res["df"])}}

    # cell-means model (cells in row-major order, the first factor slowest)
    cells = list(product(*LEVELS.values()))
    labels = [" / ".join(c) for c in cells]
    d["cell"] = pd.Categorical([" / ".join(str(r[f]) for f in FACTORS) for _, r in d.iterrows()],
                               categories=labels)
    cm = smf.ols("Weight ~ C(cell) - 1", d).fit()
    k = len(cells)
    dfr = cm.df_resid

    def contrast(coef, planned):
        L = np.array(coef, float)[None, :]
        t = cm.t_test(L)
        est, se, tv = float(t.effect[0]), float(t.sd[0][0]), float(t.tvalue[0][0])
        if planned:
            p = float(t.pvalue)
        else:
            p = float(stats.f.sf(tv * tv / (k - 1), k - 1, dfr))
        return {"coefficients": coef, "planned": planned, "estimate": est, "se": se,
                "t": tv, "p": p}

    # KO vs WT within HFD at dose 10 (averaged over sex), planned; and
    # the 10 vs 0 dose effect in KO minus in WT, post hoc
    c1 = [0.0] * k
    c2 = [0.0] * k
    for i, c in enumerate(cells):
        s, g, dt, dose = c
        if dt == "HFD" and dose == "10":
            c1[i] = 0.5 if g == "KO" else -0.5
        if dose in ("10", "0"):
            sign = (1 if dose == "10" else -1) * (1 if g == "KO" else -1)
            c2[i] = sign / 4.0
    out["contrasts"] = [contrast(c1, True), contrast(c2, False)]
    out["cell_labels"] = labels

    # marginal means and Tukey of Dose
    means = {}
    for f in FACTORS:
        rows_ = []
        for lv in LEVELS[f]:
            L = np.array([[1.0 if c[FACTORS.index(f)] == lv else 0.0 for c in cells]])
            L /= L.sum()
            t = cm.t_test(L)
            rows_.append({"level": lv, "mean": float(t.effect[0]), "se": float(t.sd[0][0])})
        means[f] = rows_
    out["marginal_means"] = means
    tuk = []
    for i, j in combinations(range(3), 2):
        Li = np.array([1.0 if c[3] == LEVELS["Dose"][i] else 0.0 for c in cells])
        Lj = np.array([1.0 if c[3] == LEVELS["Dose"][j] else 0.0 for c in cells])
        L = (Li / Li.sum() - Lj / Lj.sum())[None, :]
        t = cm.t_test(L)
        tv = abs(float(t.tvalue[0][0]))
        tuk.append({"pair": f"{LEVELS['Dose'][i]} vs. {LEVELS['Dose'][j]}",
                    "difference": float(t.effect[0]), "se": float(t.sd[0][0]),
                    "p_adjusted": float(stats.studentized_range.sf(tv * math.sqrt(2), 3, dfr))})
    out["tukey_dose"] = tuk
    out["r_squared"] = float(fit.rsquared)
    return out


def main():
    rows = make_data()
    unbalanced = [r for i, r in enumerate(rows) if i not in DROP]
    out = {"levels": LEVELS, "balanced": {"rows": rows, **reference(rows)},
           "unbalanced": {"rows": unbalanced, **reference(unbalanced)}}
    with open(os.path.join(HERE, "nway_anova.json"), "w") as fh:
        json.dump(out, fh, indent=1)
    for kk in ("balanced", "unbalanced"):
        print(kk, json.dumps(out[kk]["anova"], indent=0)[:600])


if __name__ == "__main__":
    main()
