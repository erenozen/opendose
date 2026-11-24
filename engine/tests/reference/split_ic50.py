"""A long table of six compounds for "Split into families" (FEATURE-PLAN
P-77), and the IC50 of each compound's rows by an independent
least-squares fit.

The table (one row per well): Well, Compound, Concentration (M),
Response. Nine half-log concentrations from 1 nM to 10 µM, three
replicates, six compounds; the rows are in plate order (replicate, then
concentration, then compound), so each compound's rows are scattered
through the table. One stray row has no compound (it belongs to no
family) and one value of Cpd C is excluded (a bubble in the well), so the
fit of Cpd C leaves it out. Responses are simulated (seeded): Y = Bottom +
(Top - Bottom) / (1 + 10^((log10 IC50 - log10 X) * h)) plus N(0, 3) noise,
rounded to 0.1.

Reference: scipy.optimize.curve_fit (Levenberg-Marquardt, unweighted,
every replicate a point) of the "log(inhibitor) vs. response, variable
slope" model of the GraphPad Curve Fitting Guide on X = log10(concentration),
on each compound's rows: the subset a user would enter by hand. It shares no
code with the engine (opendose/doseresponse.py). IC50 = 10^LogIC50,
reported at 4 significant digits, as the results tables print it.

Run from the repository root:
    PYTHONPATH=engine /home/eren/opendose/.venv/bin/python engine/tests/reference/split_ic50.py
It writes engine/tests/reference/split_ic50.json (read by
test_split_reference.py and by web/e2e-fixtures/stage/build.mjs, which
makes the e2e project split-screen.json from it).
"""

from __future__ import annotations

import json
import pathlib

import numpy as np
from scipy.optimize import curve_fit

X = ["1e-9", "3.162e-9", "1e-8", "3.162e-8", "1e-7", "3.162e-7", "1e-6", "3.162e-6", "1e-5"]
TRUE = {  # IC50 (M), Hill slope
    "Cpd A": (2e-8, -1.0), "Cpd B": (8e-8, -1.2), "Cpd C": (3e-7, -1.0),
    "Cpd D": (1e-6, -0.8), "Cpd E": (5e-9, -1.0), "Cpd F": (1.5e-7, -1.5),
}
EXCLUDED = ("Cpd C", 4, 1)  # compound, concentration index, replicate
STRAY_AT = 40  # a row with no compound, inserted before this row


def four_pl(x, bottom, top, log_ic50, hill):
    return bottom + (top - bottom) / (1 + 10 ** ((log_ic50 - x) * hill))


def table() -> list[dict]:
    rng = np.random.default_rng(77)
    rows = []
    for rep in range(3):
        for i, x in enumerate(X):
            for k, (name, (ic50, h)) in enumerate(TRUE.items()):
                y = four_pl(np.log10(float(x)), 3.0, 100.0, np.log10(ic50), h)
                well = f"{'ABCDEF'[k]}{i + 1}-{rep + 1}"
                rows.append({"Well": well, "Compound": name, "Concentration (M)": x,
                             "Response": f"{round(float(y + rng.normal(0, 3)), 1):g}",
                             "excluded": (name, i, rep) == EXCLUDED})
    rows.insert(STRAY_AT, {"Well": "H12-1", "Compound": "", "Concentration (M)": "1e-6",
                           "Response": "48.2", "excluded": False})
    return rows


def fit(rows: list[dict]) -> dict:
    xs = np.log10([float(r["Concentration (M)"]) for r in rows])
    ys = np.array([float(r["Response"]) for r in rows])
    p, _ = curve_fit(four_pl, xs, ys, p0=[0, 100, -7, -1], maxfev=20000)
    return {"LogIC50": float(p[2]), "IC50": float(10 ** p[2]), "HillSlope": float(p[3]),
            "Top": float(p[1]), "Bottom": float(p[0]), "IC50_4sig": f"{10 ** p[2]:.4g}", "n": len(rows)}


def main() -> None:
    rows = table()
    fits = {}
    for name in TRUE:
        mine = [r for r in rows if r["Compound"] == name and not r["excluded"]]
        fits[name] = fit(mine)
    out = {"columns": ["Well", "Compound", "Concentration (M)", "Response"], "rows": rows, "fits": fits}
    path = pathlib.Path(__file__).with_suffix(".json")
    path.write_text(json.dumps(out, indent=1) + "\n")
    print(json.dumps({k: v["IC50_4sig"] for k, v in fits.items()}))


if __name__ == "__main__":
    main()
