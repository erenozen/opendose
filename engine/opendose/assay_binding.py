"""Radioligand binding.

Saturation: total and nonspecific binding at each radioligand
concentration. Specific binding = each total replicate minus the mean
nonspecific binding at that concentration; Bmax and Kd from the one-site
specific binding model Y = Bmax*X/(Kd + X) (nlfit "saturation_binding")
fitted to every specific value; nonspecific binding as a line through the
origin (slope = sum(X*NS) / sum(X^2)).

Competition: binding against log[competitor]; the one-site model with Ki
(nlfit "one_site_fit_ki": logIC50 = log(Ki (1 + [L]/Kd)), Cheng & Prusoff
1973) with the radioligand's concentration [L] and its Kd held constant,
and the one-site logIC50 model for IC50.
"""

from __future__ import annotations

import numpy as np

from . import nlfit


def _clean(v):
    return [float(a) for a in (v or []) if a is not None and np.isfinite(float(a))]


def saturation(x, total, nonspecific) -> dict:
    """x: concentrations; total / nonspecific: per row, replicate lists."""
    xs, ys, rows = [], [], []
    nsx, nsy = [], []
    for xv, tot, ns in zip(x, total, nonspecific):
        if xv is None:
            continue
        t, n = _clean(tot), _clean(ns)
        nsx += [float(xv)] * len(n)
        nsy += n
        if not t or not n:
            continue
        mns = float(np.mean(n))
        spec = [v - mns for v in t]
        xs += [float(xv)] * len(spec)
        ys += spec
        rows.append({"x": float(xv), "total": float(np.mean(t)), "nonspecific": mns,
                     "specific": float(np.mean(spec)), "n": len(spec)})
    if len(rows) < 3:
        raise ValueError("saturation binding needs total and nonspecific values at 3 or more concentrations")
    fit = nlfit.fit_model(xs, ys, "saturation_binding")
    nx, ny = np.array(nsx), np.array(nsy)
    slope = float((nx * ny).sum() / (nx * nx).sum()) if nx.size and (nx * nx).sum() > 0 else None
    return {"kind": "saturation", "rows": rows, "fit": fit, "ns_slope": slope}


def competition(logx, ys, *, hot_nm: float, hot_kd_nm: float) -> dict:
    """logx: log10 competitor concentration (M); ys: per row, replicates."""
    if not (hot_nm > 0 and hot_kd_nm > 0):
        raise ValueError("enter the radioligand concentration and its Kd (both above 0)")
    xs, yv = [], []
    for xv, row in zip(logx, ys):
        if xv is None:
            continue
        for v in _clean(row):
            xs.append(float(xv))
            yv.append(v)
    if len(set(xs)) < 4:
        raise ValueError("competition binding needs 4 or more competitor concentrations")
    ki = nlfit.fit_model(xs, yv, "one_site_fit_ki", constraints={"HotNM": hot_nm, "HotKdNM": hot_kd_nm})
    ic = nlfit.fit_model(xs, yv, "one_site_competition")
    return {"kind": "competition", "fit_ki": ki, "fit_ic50": ic, "hot_nm": hot_nm, "hot_kd_nm": hot_kd_nm}
