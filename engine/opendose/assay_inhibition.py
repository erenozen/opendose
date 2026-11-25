"""Enzyme inhibition: rates at several substrate x inhibitor
concentrations, fitted globally to the competitive, noncompetitive,
uncompetitive and mixed models (opendose.equations; Vmax, Km and Ki
shared by every inhibitor concentration, [I] from each data set), the
models compared by AICc (Akaike weights), Ki with its CI from the
preferred model. AICc = N ln(SS/N) + 2K + 2K(K+1)/(N-K-1), K the number
of fitted parameters plus one (the residual variance), N the points.
"""

from __future__ import annotations

import math

from . import equations

MODELS = (("competitive_inhibition", "Competitive"), ("noncompetitive_inhibition", "Noncompetitive"),
          ("uncompetitive_inhibition", "Uncompetitive"), ("mixed_model_inhibition", "Mixed"))


def compare_inhibition(datasets) -> dict:
    """datasets: [{"name", "x": [S], "y": [rate], "constants": {"I": conc}}]."""
    if len(datasets) < 2:
        raise ValueError("enter rates at two or more inhibitor concentrations (one data set each, "
                         "its title the concentration)")
    fits = []
    for mid, label in MODELS:
        try:
            r = equations.fit_global_model(datasets, mid)
        except Exception as e:  # noqa: BLE001 (a model that cannot be fitted is reported)
            fits.append({"model": mid, "label": label, "error": str(e)})
            continue
        g = r["goodness"]
        n, df = g["n_points"], g["df"]
        k = n - df + 1
        ss = g["ss_res"]
        aicc = n * math.log(ss / n) + 2 * k + (2 * k * (k + 1) / (n - k - 1) if n - k - 1 > 0 else math.inf)
        params = {name: {kk: v.get(kk) for kk in ("value", "se", "ci95")}
                  for name, v in r["datasets"][0]["params"].items() if v.get("shared")}
        fits.append({"model": mid, "label": label, "ss": ss, "df": df, "n": n, "k": k, "aicc": aicc,
                     "params": params, "equation": r.get("equation"),
                     "curves": [{"name": d["name"], "I": d.get("constants", {}).get("I"),
                                 "fitted": d["fitted_values"]} for d in r["datasets"]]})
    ok = [f for f in fits if "aicc" in f]
    if not ok:
        raise ValueError("no inhibition model could be fitted")
    best = min(ok, key=lambda f: f["aicc"])
    w = [math.exp(-(f["aicc"] - best["aicc"]) / 2) for f in ok]
    tot = sum(w)
    for f, wi in zip(ok, w):
        f["delta_aicc"] = f["aicc"] - best["aicc"]
        f["weight"] = wi / tot
    return {"analysis": "enzyme_inhibition", "models": fits, "preferred": best["model"],
            "preferred_label": best["label"]}
