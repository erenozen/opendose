"""Independent reference for one graph drawing data sets of two tables
(FEATURE-PLAN P-133): two XY tables with different X values, each fitted
with log(inhibitor) vs. response, variable slope (four parameters),

    Y = Bottom + (Top - Bottom) / (1 + 10^((LogIC50 - X) * HillSlope)),

X = log10 of the dose in M, every replicate a point, no weighting (the
curve fit's defaults). The oracle is scipy.optimize.curve_fit (least
squares, Levenberg-Marquardt), not the engine. The engine needs no change
for P-133; these values are what web/scripts/e2e-figures.mjs asserts the
combined graph draws: each table's points (means of the replicates) and
each curve at its fitted parameters.

Run: /home/eren/opendose/.venv/bin/python engine/tests/reference/multitable_fits.py
writes multitable_fits.json next to this file.
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
from scipy.optimize import curve_fit

HERE = Path(__file__).resolve().parent

# Assay 1: the example dose-response (sheets/xy/sample.ts), nine doses.
ASSAY_1 = {
    "table": "Assay 1", "dataset": "Drug A",
    "x": ["1e-9", "3.162e-9", "1e-8", "3.162e-8", "1e-7", "3.162e-7", "1e-6", "3.162e-6", "1e-5"],
    "rows": [["98.2", "101.5", "99.1"], ["97.0", "95.8", "99.9"], ["93.4", "90.1", "92.7"],
             ["78.9", "82.3", "80.0"], ["51.2", "48.7", "50.9"], ["22.1", "25.6", "24.0"],
             ["8.9", "10.2", "7.5"], ["3.1", "4.4", "2.2"], ["1.0", "0.5", "2.1"]],
}
# Assay 2: eight other doses, in duplicate, a less potent compound.
ASSAY_2 = {
    "table": "Assay 2", "dataset": "Drug B",
    "x": ["2e-9", "6e-9", "2e-8", "6e-8", "2e-7", "6e-7", "2e-6", "6e-6"],
    "rows": [["96.1", "93.0"], ["94.8", "97.2"], ["91.5", "88.9"], ["80.2", "83.6"],
             ["63.4", "59.8"], ["41.0", "44.7"], ["21.3", "18.2"], ["10.9", "12.4"]],
}


def model(x, top, bottom, log_ic50, hill):
    return bottom + (top - bottom) / (1 + 10 ** ((log_ic50 - x) * hill))


def fit(t):
    xs, ys = [], []
    for xv, row in zip(t["x"], t["rows"]):
        for v in row:
            xs.append(np.log10(float(xv)))
            ys.append(float(v))
    xs, ys = np.array(xs), np.array(ys)
    p0 = [ys.max(), ys.min(), np.median(xs), -1.0]
    p, _ = curve_fit(model, xs, ys, p0=p0, maxfev=20000)
    top, bottom, log_ic50, hill = (float(v) for v in p)
    means = [float(np.mean([float(v) for v in row])) for row in t["rows"]]
    return {
        **t,
        "log_x": [float(np.log10(float(v))) for v in t["x"]],
        "means": means,
        "params": {"Top": top, "Bottom": bottom, "LogIC50": log_ic50, "HillSlope": hill,
                   "IC50": 10 ** log_ic50},
    }


def main():
    out = {"model": "log_inhibitor_vs_response_4pl", "tables": [fit(ASSAY_1), fit(ASSAY_2)]}
    (HERE / "multitable_fits.json").write_text(json.dumps(out, indent=1) + "\n")
    for t in out["tables"]:
        print(t["table"], {k: f"{v:.6g}" for k, v in t["params"].items()})


if __name__ == "__main__":
    main()
