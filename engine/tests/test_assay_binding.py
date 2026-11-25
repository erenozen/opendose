"""Radioligand binding (opendose.assay_binding) against R nls.

Saturation: specific = total - mean(NS) per concentration;
nls(y ~ Bmax*x/(Kd + x)); NS slope = sum(x*ns)/sum(x^2). Competition:
nls(y ~ Bottom + (Top-Bottom)/(1 + 10^(x - log10(10^LogKi*(1 + L/Kd)))))
with [L] = 1, Kd = 2. Data: numpy seed 11 (values rounded to 10 places).
"""

import pytest

from opendose import api

D = {"L": [0.1, 0.25, 0.5, 1.0, 2.0, 4.0, 8.0, 16.0], "tot": [[130.3677106901, 183.3899016124, 177.9888431434], [275.3020026428, 283.79550527, 274.6189179929], [542.7890543029, 517.7574224382, 549.8754246503], [766.107008041, 902.661950988, 836.1427135938], [1250.0722809881, 1217.3944894981, 1207.6932001741], [1633.0698608894, 1647.5259956467, 1606.4442597177], [1998.099079173, 2031.6384707482, 1969.3969006379], [2407.9960884222, 2484.3707030814, 2441.7487956239]], "ns": [[-24.8051088518, -8.2108049592, -3.0139633834], [-7.8980371615, -12.3869582609, 10.5495674042], [33.4587388509, 16.5030188306, 8.8460595574], [45.7749071312, 50.7585371079, 35.4998410227], [88.1700171188, 95.6431321487, 76.8956534569], [147.7972668703, 165.2147589777, 163.7131861144], [336.4821915262, 300.7312883179, 310.0758060447], [627.4274955893, 613.9897773065, 641.896518328]], "logc": [-11.0, -10.0, -9.5, -9.0, -8.5, -8.0, -7.5, -7.0, -6.0, -5.0], "y": [[105.833878935, 103.300690447], [105.5973811055, 104.4699356298], [99.688872327, 99.2375335522], [88.7295209471, 84.1542221391], [64.9571327725, 64.9348271231], [32.4990456043, 36.7285429627], [16.9566714385, 19.0205595241], [8.4280957204, 9.2697383804], [6.1336871063, 3.6954606942], [6.2421730555, 4.8350533821]]}


def test_saturation_matches_r():
    r = api.analyze({"analysis": "radioligand_binding", "data": {"x": D["L"], "datasets": [
        {"name": "Total", "ys": D["tot"]}, {"name": "NSB", "ys": D["ns"]}]}, "options": {}})
    p = r["fit"]["params"]
    # R nls stops at a relative offset of ~1e-6
    assert (p["Bmax"]["value"], p["Kd"]["value"]) == pytest.approx((1988.302215, 1.462210804), rel=3e-6)
    assert (p["Bmax"]["se"], p["Kd"]["se"]) == pytest.approx((20.92123516, 0.05203441181), rel=1e-5)
    assert r["ns_slope"] == pytest.approx(39.35188739, rel=1e-8)
    assert len(r["rows"]) == 8


def test_competition_matches_r():
    r = api.analyze({"analysis": "radioligand_binding", "data": {"x": D["logc"], "datasets": [
        {"name": "Drug", "ys": D["y"]}]}, "options": {"kind": "competition", "hot_nm": 1, "hot_kd_nm": 2}})
    p = r["datasets"][0]["fit_ki"]["params"]
    assert p["LogKi"]["value"] == pytest.approx(-8.53164676, rel=1e-7)
    assert p["LogKi"]["se"] == pytest.approx(0.01844604549, rel=1e-5)
    assert p["Ki"]["value"] == pytest.approx(2.940040008e-09, rel=1e-6)


def test_errors():
    r = api.analyze({"analysis": "radioligand_binding", "data": {"x": [1, 2], "datasets": [{"name": "T", "ys": [[1], [2]]}]},
                     "options": {}})
    assert "two data sets" in r["error"]
    r = api.analyze({"analysis": "radioligand_binding", "data": {"x": D["logc"], "datasets": [{"name": "Drug", "ys": D["y"]}]},
                     "options": {"kind": "competition"}})
    assert "Kd" in r["datasets"][0]["error"]
