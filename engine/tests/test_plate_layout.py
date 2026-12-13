"""Randomised plate layouts (P-125, plate_layout.py; api "randomize",
method "plate").

No published table pins a random layout, so the properties the method
claims are checked by enumeration over a grid of designs and seeds:
balance of every group over the plates (counts differ by at most one,
exactly equal when the replicates divide by the plates), plate totals
within one, the control count on every plate, no well used twice, edge
wells left empty when asked, controls spread over the column bands, no
group confined to one row, column or the edge (the restriction, Bailey
1987), and the same layout from the same seed.
"""

import itertools

import pytest

from opendose import api
from opendose.plate_layout import FORMATS, aligned, plate_layout

ROWS = "ABCDEFGHIJKLMNOP"


def pos(w):
    return ROWS.index(w[0]), int(w[1:]) - 1


def check(res, groups, reps, plates, fmt, controls, avoid):
    nr, nc = FORMATS[fmt]
    counts = res["counts"]
    for g, r in zip(groups, reps):
        per = counts[g]
        assert sum(per) == r
        assert max(per) - min(per) <= 1
        if r % plates == 0:
            assert per == [r // plates] * plates
    totals = [sum(counts[g][k] for g in groups) for k in range(plates)]
    assert max(totals) - min(totals) <= 1
    assert len(res["layout"]) == plates
    for k, plate in enumerate(res["layout"]):
        wells = plate["wells"]
        names = [w["well"] for w in wells]
        assert len(names) == len(set(names))
        ctrl = [pos(w["well"]) for w in wells if w["role"] == "control"]
        assert len(ctrl) == controls
        for g in groups:
            assert sum(1 for w in wells if w["group"] == g and w["role"] == "sample") == counts[g][k]
        if avoid:
            assert all(0 < r < nr - 1 and 0 < c < nc - 1 for r, c in map(pos, names))
        if res["restricted"]:
            for g in groups:
                assert aligned([pos(w["well"]) for w in wells if w["group"] == g], nr, nc) is None
            assert aligned(ctrl, nr, nc) is None
        # controls spread: one in each band of the usable wells taken column by column
        if controls:
            usable = sorted(((r, c) for r in range(nr) for c in range(nc)
                             if not (avoid and (r in (0, nr - 1) or c in (0, nc - 1)))),
                            key=lambda p: (p[1], p[0]))
            idx = sorted(usable.index(p) for p in ctrl)
            edges = [round(len(usable) * i / controls) for i in range(controls + 1)]
            assert all(edges[i] <= idx[i] < edges[i + 1] for i in range(controls))


@pytest.mark.parametrize("ngroups,rep,plates", list(itertools.product([1, 2, 3, 4, 5], [1, 2, 3, 5, 6, 8], [1, 2, 3])))
def test_balance_by_enumeration(ngroups, rep, plates):
    groups = [f"G{i}" for i in range(ngroups)]
    for seed in range(8):
        for controls, avoid in [(0, False), (4, False), (3, True)]:
            res = plate_layout(groups, rep, plates=plates, controls=controls, avoid_edges=avoid, seed=seed)
            check(res, groups, [rep] * ngroups, plates, 96, controls, avoid)


def test_unequal_replicates_and_384():
    groups = ["A", "B", "C"]
    for seed in range(20):
        res = plate_layout(groups, [7, 5, 4], plates=3, plate_format=384, controls=6, seed=seed)
        check(res, groups, [7, 5, 4], 3, 384, 6, False)


def test_acceptance_four_groups_six_replicates_two_plates():
    groups = ["WT", "KO", "Het", "Rescue"]
    for seed in range(50):
        res = plate_layout(groups, 6, plates=2, controls=4, seed=seed)
        assert res["counts"] == {g: [3, 3] for g in groups}
        assert res["restricted"]
        for plate in res["layout"]:
            got = {g: sum(1 for w in plate["wells"] if w["group"] == g) for g in groups}
            assert got == {g: 3 for g in groups}
            assert sum(1 for w in plate["wells"] if w["role"] == "control") == 4


def test_same_seed_same_layout_and_seed_reported():
    a = plate_layout(["A", "B"], 6, plates=2, controls=2, seed=20261213)
    b = plate_layout(["A", "B"], 6, plates=2, controls=2, seed=20261213)
    assert a == b
    c = plate_layout(["A", "B"], 6, plates=2, controls=2, seed=20261214)
    assert c["layout"] != a["layout"]
    d = plate_layout(["A", "B"], 6, plates=2)
    assert isinstance(d["seed"], int) and d["seed"] >= 0
    assert plate_layout(["A", "B"], 6, plates=2, seed=d["seed"]) == d


def test_remainders_spread_over_plates():
    # 5 groups x 5 replicates on 2 plates: totals 13 and 12, never 15 and 10
    for seed in range(30):
        res = plate_layout(list("ABCDE"), 5, plates=2, seed=seed)
        totals = sorted(sum(res["counts"][g][k] for g in "ABCDE") for k in range(2))
        assert totals == [12, 13]


def test_aligned_rule():
    assert aligned([(0, 3), (0, 7)], 8, 12) == "row"
    assert aligned([(2, 0), (5, 0)], 8, 12) == "column"
    assert aligned([(0, 3), (7, 5), (4, 11)], 8, 12) == "edge"
    assert aligned([(1, 1), (2, 2)], 8, 12) is None
    assert aligned([(3, 3)], 8, 12) is None
    assert aligned([], 8, 12) is None


def test_errors_say_what_to_change():
    with pytest.raises(ValueError, match="needs 100 wells .*has 96 wells: add plates or use 384-well plates"):
        plate_layout(["A", "B"], 50, plates=1)
    with pytest.raises(ValueError, match="has 60 inner wells"):
        plate_layout(["A"], 61, avoid_edges=True)
    with pytest.raises(ValueError, match="group names must differ"):
        plate_layout(["A", "A"], 2)
    with pytest.raises(ValueError, match="name at least one group"):
        plate_layout([], 2)
    with pytest.raises(ValueError, match="also a group name"):
        plate_layout(["Vehicle", "Drug"], 2, controls=2)
    with pytest.raises(ValueError, match="at least 1 per group"):
        plate_layout(["A", "B"], 0)
    with pytest.raises(ValueError, match="96 or 384"):
        plate_layout(["A"], 2, plate_format=48)
    with pytest.raises(ValueError, match="plates must be at least 1"):
        plate_layout(["A"], 2, plates=0)


def test_full_plate_still_balanced():
    res = plate_layout(list("ABCD"), 24, plates=1, seed=3)
    assert len(res["layout"][0]["wells"]) == 96
    assert res["counts"] == {g: [24] for g in "ABCD"}


def test_api_handler():
    out = api.analyze({"analysis": "randomize", "data": {}, "options": {
        "method": "plate", "groups": ["WT", "KO"], "replicates": 6, "plates": 2,
        "format": 96, "controls": 2, "seed": 7}})
    assert out["analysis"] == "randomize" and out["method"] == "plate"
    assert out["counts"] == {"WT": [3, 3], "KO": [3, 3]}
    assert out["seed"] == 7
    err = api.analyze({"analysis": "randomize", "data": {}, "options": {
        "method": "plate", "groups": ["WT"], "replicates": 200}})
    assert "add plates" in err["error"]
