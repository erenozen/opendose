"""Test for appropriate weighting (diagnostics.weighting_test): absolute
weighted residuals regressed on predicted Y (Glejser).

R references (data: proportional 3-6% error around 2 + 3x):
    f0 <- lm(y ~ x); summary(lm(abs(resid(f0)) ~ fitted(f0)))
      -> slope 0.0276426391087, P 1.26260123723e-05
    1/Y^2 fit (engine's parameters): summary(lm(abs(y - yh) / abs(yh) ~ yh))
      -> slope -1.8213207014e-05, P 0.885266937841
"""

import numpy as np
import pytest

from opendose import api, diagnostics, nlfit

X = np.repeat([1, 2, 4, 8, 16, 32.0], 3)
NOISE = np.array([0.03, -0.05, 0.02, -0.04, 0.06, -0.01, 0.05, -0.03, -0.02,
                  0.04, -0.06, 0.01, -0.05, 0.03, 0.06, 0.02, -0.04, -0.03])
Y = (2 + 3 * X) * (1 + NOISE)


def test_unweighted_fit_fails_with_proportional_error():
    fit = nlfit.fit_model(X.tolist(), Y.tolist(), "straight_line")
    r = diagnostics.weighting_test(X, Y, fit)
    assert r["slope"] == pytest.approx(0.0276426391087, rel=1e-8)
    assert r["p"] == pytest.approx(1.26260123723e-05, rel=1e-7)
    assert r["df"] == 16 and not r["appropriate"] and r["direction"] == "rises"


def test_relative_weighting_passes():
    fit = nlfit.fit_model(X.tolist(), Y.tolist(), "straight_line", weighting="1/Y2")
    r = diagnostics.weighting_test(X, Y, fit)
    assert r["slope"] == pytest.approx(-1.8213207014e-05, rel=1e-5)
    assert r["p"] == pytest.approx(0.885266937841, rel=1e-6)
    assert r["appropriate"]


def test_through_the_api_diagnostics():
    out = api.analyze({"analysis": "dose_response",
                       "data": {"x": X.tolist(), "datasets": [{"name": "A", "ys": [[v] for v in Y]}]},
                       "options": {"model": "straight_line", "x_is_log": False, "diagnostics": True}})
    wt = out["datasets"][0]["diagnostics"]["weighting_test"]
    assert wt["p"] == pytest.approx(1.26260123723e-05, rel=1e-6)
