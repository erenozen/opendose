"""Clonogenic (colony formation) survival assay.

Input: per condition, rows of (dose, cells seeded, colonies counted), one
row per flask / well; dose 0 rows give the plating efficiency.

- Plating efficiency PE = mean over the dose-0 rows of colonies / seeded.
- Surviving fraction of each row SF = (colonies / seeded) / PE (Franken et
  al. 2006, Nat Protoc 1:2315).
- Linear-quadratic model SF = exp(-(alpha*D + beta*D^2)): least squares on
  -ln SF of every row with D > 0 (and SF > 0) against D and D^2 without an
  intercept, so SF(0) = 1 (R: lm(-log(SF) ~ 0 + D + I(D^2))); SEs from the
  residual variance on n - 2 df, t-based CIs.
- Derived: alpha/beta, SF2 = exp(-(2 alpha + 4 beta)), the dose giving a
  surviving fraction L (default 0.1), and the dose enhancement ratio of
  each condition against the control: D_control(L) / D_condition(L).
"""

from __future__ import annotations

import math

import numpy as np
from scipy import stats


def _dose_at(alpha: float, beta: float, level: float) -> float | None:
    """D with alpha*D + beta*D^2 = -ln(level)."""
    c = -math.log(level)
    if abs(beta) < 1e-15:
        return c / alpha if alpha > 0 else None
    disc = alpha * alpha + 4 * beta * c
    if disc < 0:
        return None
    roots = [(-alpha + s * math.sqrt(disc)) / (2 * beta) for s in (1, -1)]
    pos = [r for r in roots if r > 0]
    return min(pos) if pos else None


def lq_fit(dose, sf, ci_level: float = 0.95) -> dict:
    d = np.asarray(dose, float)
    s = np.asarray(sf, float)
    keep = (d > 0) & (s > 0) & np.isfinite(s)
    d, s = d[keep], s[keep]
    n = d.size
    if n < 3 or np.unique(d).size < 2:
        raise ValueError("the linear-quadratic fit needs at least 3 surviving fractions at 2 or more doses above 0")
    X = np.column_stack([d, d * d])
    y = -np.log(s)
    beta_hat, *_ = np.linalg.lstsq(X, y, rcond=None)
    resid = y - X @ beta_hat
    df = n - 2
    s2 = float(resid @ resid) / df
    cov = s2 * np.linalg.inv(X.T @ X)
    se = np.sqrt(np.diag(cov))
    t = float(stats.t.ppf(0.5 + ci_level / 2, df))
    a, b = float(beta_hat[0]), float(beta_hat[1])
    return {"alpha": a, "beta": b, "se_alpha": float(se[0]), "se_beta": float(se[1]),
            "ci_alpha": [a - t * se[0], a + t * se[0]], "ci_beta": [b - t * se[1], b + t * se[1]],
            "df": df, "n": int(n), "sse": float(resid @ resid),
            "alpha_beta": a / b if b > 0 else None,
            "sf2": math.exp(-(2 * a + 4 * b))}


def clonogenic(conditions, *, control_index: int = 0, level: float = 0.1,
               ci_level: float = 0.95) -> dict:
    """conditions: [{"name", "rows": [{"dose", "seeded", "colonies"}]}]."""
    out = []
    for c in conditions:
        rows = [r for r in c.get("rows", []) if r.get("dose") is not None
                and r.get("seeded") and r.get("colonies") is not None and r["seeded"] > 0]
        entry = {"name": c.get("name", "")}
        zero = [r["colonies"] / r["seeded"] for r in rows if r["dose"] == 0]
        if not zero:
            entry["error"] = "no dose-0 rows: the plating efficiency cannot be computed"
            out.append(entry)
            continue
        pe = float(np.mean(zero))
        if pe <= 0:
            entry["error"] = "no colonies at dose 0 (plating efficiency 0)"
            out.append(entry)
            continue
        sf = [(r["dose"], r["colonies"] / r["seeded"] / pe) for r in rows]
        doses = sorted({d for d, _ in sf})
        table = []
        for dv in doses:
            v = np.array([s for d, s in sf if d == dv])
            table.append({"dose": dv, "mean_sf": float(v.mean()), "sd": float(v.std(ddof=1)) if v.size > 1 else None,
                          "n": int(v.size)})
        entry.update({"plating_efficiency": pe, "n_zero": len(zero), "sf_by_dose": table,
                      "sf": [{"dose": d, "sf": s} for d, s in sf]})
        try:
            fit = lq_fit([d for d, _ in sf], [s for _, s in sf], ci_level)
            fit["dose_at_level"] = _dose_at(fit["alpha"], fit["beta"], level)
            entry["fit"] = fit
        except ValueError as e:
            entry["fit_error"] = str(e)
        out.append(entry)
    ctrl = out[control_index] if 0 <= control_index < len(out) else None
    dc = (ctrl or {}).get("fit", {}).get("dose_at_level")
    for i, e in enumerate(out):
        if i == control_index or not e.get("fit"):
            continue
        d = e["fit"].get("dose_at_level")
        e["der"] = dc / d if dc and d else None
    return {"analysis": "clonogenic", "conditions": out, "level": level,
            "control_index": control_index, "ci_level": ci_level}
