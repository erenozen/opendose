"""Plate-reader export fixtures for P-113 and P-114, with reference values.

Run: /home/eren/opendose/.venv/bin/python web/e2e-fixtures/plate-exports/make_fixtures.py
(numpy 2.5; writes the files next to this script; deterministic, seed 113).

The files are CONSTRUCTED from published layouts, not captured from an
instrument. Layout sources:

- gen5-kinetic-96x60.txt: the Gen5 text file export of a kinetic read
  (tab separated): a block of "Key<TAB>value" lines, the read label line,
  a blank line, then "Time", "T° <read>", A1 … H12, times h:mm:ss, four
  decimals (Gen5 writes the digits its data format sets), "OVRFLW" for an overflowed read. Vendor sources: Gen5 / Gen5
  Secure User's Guide PN 5321001 rev D, "Report Examples, Well Data Table"
  (p.342: wells across, one read per row), "Symbols and Special Notations"
  (p.317 to 318: OVRFLW), File Export (p.358 to 361: tab separated text).
  The header cells follow the public Gen5 sample exports in Benchling's
  allotropy test data (agilent_gen5/testdata, commit 5bcc4c9), which are
  not vendor-published.
- softmax-kinetic-columns.txt: SoftMax Pro "Kinetic Data Exported in Column
  Format" (SoftMax Pro 7.2 User Guide 5305581 A, appendix C): ##BLOCKS,
  a plate line, "Time", "Temperature(°C)", A1 …, times h:mm:ss, ~End.
- plate-grid.txt and mars-table-view.csv: one endpoint plate as a labelled
  grid (rows A to H, columns 1 to 12, the plate rule every reader shares)
  and as a BMG MARS table view export (PHERAstar Software Manual part III,
  MARS Data Analysis, 0470F0027A, section 3.5 "Table View", p.33 to 34:
  Well Row, Well Col, Content, then one column per data node; CSV export
  section 3.20.3). well-list-2plates.csv: a LIMS-style list (Plate, Well
  as A01, Signal) of the same plate and a second plate.

Kinetic data: an enzyme following Michaelis-Menten kinetics (Vmax 40 uM/min,
Km 150 uM), product read at 0.004 A per uM on a 0.05 baseline, column 1 no
enzyme (drift 0.0006 A/min), columns 2 to 12 substrate 1600 uM halving to
1.5625 uM, rows A to H replicates; noise SD 0.002; reads every 30 s for
29.5 min (60 reads); readings of 4.0 or more are written OVRFLW, as Gen5
does past its range. Reference rates (kinetic-reference.json): computed here
with numpy, independently of the engine, by the plate-reader "Vmax" rule the
kinetic module documents: per well the least-squares slope over the 5
consecutive reads with the largest |slope| (missing reads left out), the
mean slope of the no-enzyme wells over every read subtracted, the velocity
its absolute value; per sample the mean and SD (n - 1) of its wells.
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np

HERE = Path(__file__).parent
ROWS = "ABCDEFGH"
RNG = np.random.default_rng(113)


def wells():
    return [f"{r}{c}" for r in ROWS for c in range(1, 13)]


def hms(sec: float) -> str:
    s = int(round(sec))
    return f"{s // 3600}:{(s % 3600) // 60:02d}:{s % 60:02d}"


# ---------------------------------------------------------------- kinetic

TIMES = np.arange(60) * 30.0            # seconds
MINUTES = TIMES / 60
SUBSTRATE = [1600 / 2 ** k for k in range(11)]   # columns 2..12
VMAX, KM, EPS, BASE, DRIFT = 40.0, 150.0, 0.004, 0.05, 0.0006


def progress(s0: float) -> np.ndarray:
    """Product (uM) at MINUTES, integrating dP/dt = Vmax (S0-P)/(Km+S0-P)
    with 100 Euler steps per 30 s."""
    out, p, dt = [], 0.0, 0.5 / 100
    for i in range(len(MINUTES)):
        out.append(p)
        for _ in range(100):
            s = s0 - p
            p += VMAX * s / (KM + s) * dt
    return np.array(out)


def kinetic_plate():
    """{well: list of readings (None = OVRFLW)}, reading order A1..H12."""
    data = {}
    for r in ROWS:
        for c in range(1, 13):
            if c == 1:
                y = BASE + DRIFT * MINUTES
            else:
                y = BASE + EPS * progress(SUBSTRATE[c - 2])
            y = np.round(y + RNG.normal(0, 0.002, y.size), 4)
            data[f"{r}{c}"] = [None if v >= 4.0 else float(v) for v in y]
    return data


def slope(t, y):
    t, y = np.asarray(t, float), np.asarray(y, float)
    return float(np.polyfit(t, y, 1)[0])


def steepest(t, y, k=5):
    """The slope with the largest |slope| over k consecutive reads. Refuses
    a near tie of opposite slopes (|slope| within 1e-9), where the answer
    would depend on rounding rather than on the data."""
    slopes = [slope(t[s:s + k], y[s:s + k]) for s in range(len(t) - k + 1)]
    order = sorted(slopes, key=abs, reverse=True)
    if len(order) > 1 and abs(order[0]) - abs(order[1]) < 1e-9 and abs(order[0] - order[1]) > 1e-9:
        raise SystemExit(f"near tie between slopes {order[0]} and {order[1]}: change the seed")
    return order[0]


def reference(data):
    rates = {}
    for w, ys in data.items():
        pts = [(t, v) for t, v in zip(MINUTES, ys) if v is not None]
        t = [p[0] for p in pts]
        y = [p[1] for p in pts]
        rates[w] = slope(t, y) if w.endswith("1") and len(w) == 2 else steepest(t, y)
    blank = float(np.mean([rates[f"{r}1"] for r in ROWS]))
    samples = []
    for c in range(2, 13):
        v = [abs(rates[f"{r}{c}"] - blank) for r in ROWS]
        samples.append({"substrate": SUBSTRATE[c - 2], "n_wells": 8,
                        "velocity_mean": float(np.mean(v)), "velocity_sd": float(np.std(v, ddof=1))})
    return {"blank_rate": blank, "samples": samples,
            "overflow_cells": sum(v is None for ys in data.values() for v in ys),
            "overflow_wells": sorted({w for w, ys in data.items() if any(v is None for v in ys)},
                                     key=lambda w: (w[0], int(w[1:])))}


def gen5_text(data) -> str:
    head = [
        "Software Version\t3.12.08", "", "Experiment File Path:\tC:\\Gen5\\pNPP kinetic.xpt",
        "Plate Number\tPlate 1", "Date\t11/24/2026", "Time\t9:14:21 AM", "Reader Type:\tSynergy H1",
        "", "Procedure Details", "", "Plate Type\t96 WELL PLATE",
        "Start Kinetic\tRuntime 0:29:30 (HH:MM:SS), Interval 0:00:30, 60 Reads",
        "    Read\tAbsorbance Endpoint", "\tWavelengths:  405", "End Kinetic", "", "Read 1:405", "",
        "\t".join(["Time", "T° Read 1:405", *wells()]),
    ]
    lines = []
    for i, sec in enumerate(TIMES):
        cells = ["OVRFLW" if data[w][i] is None else f"{data[w][i]:.4f}" for w in wells()]
        lines.append("\t".join([hms(sec), "37.0", *cells]))
    return "\r\n".join(head + lines + ["", "Results", ""]) + "\r\n"


def softmax_text(data) -> str:
    """A 24-well excerpt (rows A, B) of the same plate in SoftMax Pro's
    column format, first 10 reads."""
    ws = [f"{r}{c}" for r in "AB" for c in range(1, 13)]
    lines = ["##BLOCKS= 1",
             "Plate:\tPlate1\t1.3\tColumnsOutputFormat\tKinetic\tAbsorbance\tRaw\tFALSE\t1\t\t\t\t\t405",
             "\t".join(["Time", "Temperature(°C)", *ws])]
    for i in range(10):
        lines.append("\t".join([hms(TIMES[i]), "37.0", *[f"{data[w][i]:.4f}" for w in ws]]))
    lines += ["~End", ""]
    return "\r\n".join(lines)


# ---------------------------------------------------------------- endpoint

def endpoint_plate(shift: float):
    """One endpoint read: vehicle column 2, kill column 12, blank column 1,
    a 1:3 series of Drug A in rows A-D and Drug B in rows E-H (columns 3-11)."""
    vals = {}
    for i, r in enumerate(ROWS):
        for c in range(1, 13):
            if c == 1:
                mu = 0.05
            elif c == 2:
                mu = 1.20
            elif c == 12:
                mu = 0.10
            else:
                conc = 10 / 3 ** (c - 3)
                ic50 = 0.3 if i < 4 else 1.5
                mu = 0.10 + 1.10 / (1 + (conc / ic50) ** 1.2)
            vals[f"{r}{c}"] = round(float(mu * shift + RNG.normal(0, 0.03)), 4)
    return vals


def grid_text(vals) -> str:
    lines = ["Plate 1", "", "\t" + "\t".join(str(c) for c in range(1, 13))]
    for r in ROWS:
        lines.append("\t".join([r, *[f"{vals[f'{r}{c}']}" for c in range(1, 13)]]))
    return "\n".join(lines) + "\n"


def content(r, c):
    if c == 1:
        return "Blank B"
    if c == 2:
        return "Control C1"
    if c == 12:
        return "Control C2"
    return f"Sample X{(ROWS.index(r)) * 9 + c - 2}"


def mars_csv(vals) -> str:
    lines = ["Well Row,Well Col,Content,1"]
    for r in ROWS:
        for c in range(1, 13):
            lines.append(f"{r},{c},{content(r, c)},{vals[f'{r}{c}']}")
    return "\n".join(lines) + "\n"


def list_csv(plates) -> str:
    lines = ["Plate,Well,Signal"]
    for k, vals in enumerate(plates, start=1):
        for r in ROWS:
            for c in range(1, 13):
                lines.append(f"{k},{r}{c:02d},{vals[f'{r}{c}']}")
    return "\n".join(lines) + "\n"


def z_prime(vals):
    """Zhang, Chung & Oldenburg 1999: 1 - 3(SD_vehicle + SD_kill) / |mean_v - mean_k|,
    blank-subtracted, SD with n - 1, vehicle column 2, kill column 12."""
    veh = np.array([vals[f"{r}2"] for r in ROWS])
    kill = np.array([vals[f"{r}12"] for r in ROWS])
    return float(1 - 3 * (veh.std(ddof=1) + kill.std(ddof=1)) / abs(veh.mean() - kill.mean()))


def swapped(vals):
    """Rows A-D and E-H exchanged in columns 3 to 11; controls stay."""
    out = dict(vals)
    for i in range(4):
        for c in range(3, 12):
            a, b = f"{ROWS[i]}{c}", f"{ROWS[i + 4]}{c}"
            out[a], out[b] = vals[b], vals[a]
    return out


def percent_of_control(vals, rows):
    """Per compound, the mean % of vehicle control at the top dose (10, column
    3): 100 (S - blank) / (vehicle - blank), blank = mean of column 1, vehicle
    = mean of column 2 (the plate module's percent_of_control)."""
    blank = np.mean([vals[f"{r}1"] for r in ROWS])
    veh = np.mean([vals[f"{r}2"] for r in ROWS])
    return {name: float(np.mean([100 * (vals[f"{r}3"] - blank) / (veh - blank) for r in rs]))
            for name, rs in rows.items()}


def main():
    kin = kinetic_plate()
    (HERE / "gen5-kinetic-96x60.txt").write_bytes(gen5_text(kin).encode("cp1252"))
    (HERE / "softmax-kinetic-columns.txt").write_text(softmax_text(kin), encoding="utf-8")
    ref = reference(kin)
    p1, p2 = endpoint_plate(1.0), endpoint_plate(0.9)
    (HERE / "plate-grid.txt").write_text(grid_text(p1))
    (HERE / "mars-table-view.csv").write_text(mars_csv(p1))
    (HERE / "well-list-2plates.csv").write_text(list_csv([p1, p2]))
    ref["endpoint"] = {"z_prime_plate1": z_prime(p1), "z_prime_plate2": z_prime(p2),
                       "A3": p1["A3"], "H11": p1["H11"]}
    # P-116: plate 2 with the compounds' row blocks swapped (Drug B in rows
    # A-D, Drug A in rows E-H); no new random draws
    sw = swapped(p2)
    (HERE / "two-plates-swapped.txt").write_text(grid_text(p1) + "\n" + grid_text(sw).replace("Plate 1", "Plate 2"))
    ref["swapped"] = {"z_prime_plate1": z_prime(p1), "z_prime_plate2": z_prime(sw),
                      "plate1": percent_of_control(p1, {"Drug A": "ABCD", "Drug B": "EFGH"}),
                      "plate2": percent_of_control(sw, {"Drug A": "EFGH", "Drug B": "ABCD"})}
    (HERE / "reference.json").write_text(json.dumps(ref, indent=1) + "\n")
    print(json.dumps({**ref, "samples": [
        {k: (round(v, 6) if isinstance(v, float) else v) for k, v in s.items()} for s in ref["samples"]]},
        indent=1))


if __name__ == "__main__":
    main()
