"""Merge tables (FEATURE-PLAN P-79) has no engine code: a merge copies
values. Its reference (reference/merge_tables.json, read by the web unit
test web/src/project/__tests__/joinTables.test.ts) is pandas.merge and
pandas.concat on fixtures with duplicate, missing and differently typed
keys. This re-runs pandas (a test dependency only) and checks the
committed JSON is what it gives, so the web test cannot drift from it.
"""

import importlib.util
import json
import pathlib

import pytest

pd = pytest.importorskip("pandas")

HERE = pathlib.Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("merge_tables", HERE / "reference" / "merge_tables.py")
ref = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ref)
SAVED = json.loads((HERE / "reference" / "merge_tables.json").read_text())


def test_committed_reference_is_what_pandas_gives():
    now = {"joins": [{**c, "expected": ref.join(c)} for c in ref.cases()], "append": ref.append()}
    assert now == SAVED


def test_the_plan_acceptance_case():
    c = next(x for x in SAVED["joins"] if x["id"] == "left-20-19")
    rows = c["expected"]["rows"]
    assert len(rows) == 20
    blank = [r for r in rows if r[2] == "" and r[3] == ""]
    assert [r[0] for r in blank] == ["M14"]


def test_a_repeated_id_stops_the_merge():
    c = next(x for x in SAVED["joins"] if x["id"] == "duplicate")
    assert c["expected"]["duplicates"] == ["M05"]
