"""Clonogenic survival (opendose.assay_clonogenic) against R.

R (for each condition): pe <- mean(colonies/seeded at dose 0);
sf <- colonies/seeded/pe; lm(-log(sf) ~ 0 + dose + I(dose^2)) on dose > 0;
SF2 = exp(-(2a + 4b)); D at SF 0.1 = (-a + sqrt(a^2 + 4 b log 10)) / (2b);
DER = D_control / D_drug. Counts: Poisson, numpy seed 5.
"""

import pytest

from opendose import api, assay_clonogenic

CONDS = [{"name": "Control", "rows": [[0, 200, 131], [0, 200, 120], [0, 200, 96], [2, 400, 139], [2, 400, 148], [2, 400, 140], [4, 1000, 186], [4, 1000, 163], [4, 1000, 174], [6, 4000, 248], [6, 4000, 267], [6, 4000, 254], [8, 10000, 166], [8, 10000, 195], [8, 10000, 186]]}, {"name": "+ Drug", "rows": [[0, 200, 100], [0, 200, 90], [0, 200, 110], [2, 400, 74], [2, 400, 83], [2, 400, 77], [4, 1000, 73], [4, 1000, 65], [4, 1000, 52], [6, 4000, 55], [6, 4000, 56], [6, 4000, 59], [8, 10000, 27], [8, 10000, 26], [8, 10000, 19]]}]


def conditions():
    return [{"name": c["name"], "rows": [{"dose": d, "seeded": s, "colonies": n} for d, s, n in c["rows"]]}
            for c in CONDS]


def test_matches_r():
    r = api.analyze({"analysis": "clonogenic", "data": {"conditions": conditions()}, "options": {}})
    ctrl, drug = r["conditions"]
    assert ctrl["plating_efficiency"] == pytest.approx(0.578333333333, rel=1e-10)
    f = ctrl["fit"]
    assert (f["alpha"], f["beta"]) == pytest.approx((0.171973073144, 0.0325172942014), rel=1e-9)
    assert (f["se_alpha"], f["se_beta"]) == pytest.approx((0.0115921816166, 0.00168730726854), rel=1e-9)
    assert f["sf2"] == pytest.approx(0.622497713904, rel=1e-10)
    assert f["dose_at_level"] == pytest.approx(6.17630162124, rel=1e-10)
    g = drug["fit"]
    assert (g["alpha"], g["beta"]) == pytest.approx((0.380351530937, 0.0359255975666), rel=1e-9)
    assert drug["der"] == pytest.approx(1.43498947145, rel=1e-9)
    assert g["alpha_beta"] == pytest.approx(0.380351530937 / 0.0359255975666, rel=1e-9)


def test_errors():
    r = assay_clonogenic.clonogenic([{"name": "X", "rows": [{"dose": 2, "seeded": 100, "colonies": 10}]}])
    assert "dose-0" in r["conditions"][0]["error"]
    with pytest.raises(ValueError, match="at least 3"):
        assay_clonogenic.lq_fit([2, 4], [0.5, 0.2])
