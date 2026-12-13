"""Independent reference for differential and implicit user-defined
equations (FEATURE-PLAN P-132). R (deSolve, FME::modFit) is not
installed here, so every reference is a closed-form solution fitted with
scipy.optimize.least_squares (trust-region reflective, analytic
Jacobian), with no ODE solver or root finder involved:

- one-phase association, Y' = K*(Plateau - Y), Y(0) = Y0, whose solution
  is Y = Y0 + (Plateau - Y0)*(1 - exp(-K*X)); data: 9 times x 2
  replicates simulated from Y0 = 5, Plateau = 80, K = 0.2 with N(0, 3)
  noise (numpy default_rng(1)), rounded to 2 decimals;
- theophylline, subject 1 of R's datasets::Theoph (Boeckmann, Sheiner and
  Beal 1994, NONMEM Users Guide Part V; the 11 times and concentrations
  copied below from the Rdatasets CSV), one-compartment model with
  first-order absorption and elimination, dose 4.02 mg/kg:
  C' = Dose*ka/V*exp(-ka*t) - ke*C, C(0) = 0, whose solution is
  C = Dose*ka/(V*(ka - ke))*(exp(-ke*t) - exp(-ka*t));
- total binding with ligand depletion, the implicit equation of the
  curve-fitting guide's "Implicit equations" page without its
  nonspecific term, Y = Bmax*(X - Y)/(Kd + (X - Y)), whose explicit
  inverse is the smaller root of Y^2 - (X + Kd + Bmax)*Y + Bmax*X = 0;
  data: 8 concentrations x 2 replicates from Bmax = 5, Kd = 2 with
  N(0, 0.08) noise (default_rng(7)), rounded to 3 decimals.

Standard errors: sqrt(diag(inv(J'J) * SS/df)) with the analytic J at the
solution.

Run: /home/eren/opendose/.venv/bin/python engine/tests/reference/user_ode.py
writes user_ode.json next to this file.
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
from scipy.optimize import least_squares

HERE = Path(__file__).resolve().parent

THEOPH_T = [0, 0.25, 0.57, 1.12, 2.02, 3.82, 5.1, 7.03, 9.05, 12.12, 24.37]
THEOPH_C = [0.74, 2.84, 6.57, 10.5, 9.66, 8.58, 8.36, 7.47, 6.89, 5.94, 3.28]
THEOPH_DOSE = 4.02


def fit(model, jac, x, y, p0, names):
    x, y = np.asarray(x, float), np.asarray(y, float)
    res = least_squares(lambda p: model(p, x) - y, p0,
                        jac=lambda p: jac(p, x), method="trf",
                        xtol=1e-15, ftol=1e-15, gtol=1e-15, max_nfev=10000)
    ss = float(res.fun @ res.fun)
    df = x.size - len(p0)
    J = jac(res.x, x)
    cov = np.linalg.inv(J.T @ J) * ss / df
    return {"params": dict(zip(names, map(float, res.x))),
            "se": dict(zip(names, map(float, np.sqrt(np.diag(cov))))),
            "ss": ss, "df": df}


def association(p, x):
    y0, plateau, k = p
    return y0 + (plateau - y0) * (1 - np.exp(-k * x))


def association_jac(p, x):
    y0, plateau, k = p
    e = np.exp(-k * x)
    return np.column_stack([e, 1 - e, (plateau - y0) * x * e])


def theoph(p, t):
    ka, ke, v = p
    return THEOPH_DOSE * ka / (v * (ka - ke)) * (np.exp(-ke * t)
                                                 - np.exp(-ka * t))


def theoph_jac(p, t):
    ka, ke, v = p
    a, b = np.exp(-ka * t), np.exp(-ke * t)
    c = THEOPH_DOSE / (v * (ka - ke))
    d_ka = c * (b - a) * (1 - ka / (ka - ke)) + c * ka * t * a
    d_ke = c * ka * (b - a) / (ka - ke) - c * ka * t * b
    d_v = -THEOPH_DOSE * ka / (v * v * (ka - ke)) * (b - a)
    return np.column_stack([d_ka, d_ke, d_v])


def depletion(p, x):
    bmax, kd = p
    s = x + kd + bmax
    return (s - np.sqrt(s * s - 4 * bmax * x)) / 2


def depletion_jac(p, x):
    bmax, kd = p
    s = x + kd + bmax
    r = np.sqrt(s * s - 4 * bmax * x)
    return np.column_stack([(1 - (s - 2 * x) / r) / 2, (1 - s / r) / 2])


def main():
    rng = np.random.default_rng(1)
    ax = np.repeat([0, 1, 2, 4, 6, 8, 12, 16, 24.0], 2)
    ay = np.round(association((5, 80, 0.2), ax)
                  + rng.normal(0, 3, ax.size), 2)
    rng = np.random.default_rng(7)
    dx = np.repeat([0.5, 1, 2, 4, 8, 16, 32, 64.0], 2)
    dy = np.round(depletion((5, 2), dx) + rng.normal(0, 0.08, dx.size), 3)
    out = {
        "association": {"x": ax.tolist(), "y": ay.tolist(),
                        **fit(association, association_jac, ax, ay,
                              [1.0, 70.0, 0.1], ["Y0", "Plateau", "K"])},
        "theoph": {"t": THEOPH_T, "conc": THEOPH_C, "dose": THEOPH_DOSE,
                   **fit(theoph, theoph_jac, THEOPH_T, THEOPH_C,
                         [1.5, 0.1, 0.5], ["ka", "ke", "V"])},
        "depletion": {"x": dx.tolist(), "y": dy.tolist(),
                      **fit(depletion, depletion_jac, dx, dy, [4.0, 1.0],
                            ["Bmax", "Kd"])},
    }
    (HERE / "user_ode.json").write_text(json.dumps(out, indent=1) + "\n")
    for k, v in out.items():
        print(k, v["params"], v["se"], v["ss"])


if __name__ == "__main__":
    main()
