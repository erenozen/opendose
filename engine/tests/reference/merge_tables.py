"""Merge tables on an ID and append rows (FEATURE-PLAN P-79): fixtures and
the tables pandas makes from them, the reference for the app's merge
(web/src/project/joinTables.ts, tested by
web/src/project/__tests__/joinTables.test.ts; no engine code is involved,
a merge copies values).

pandas.merge does the join (validate="many_to_one", sort=False, so rows
keep the first table's order and a repeated ID in the table merged in
raises MergeError) and pandas.concat the append. The app's stated rules
are applied to the key columns before pandas sees them, so pandas checks
the join itself, not the rules:
- IDs are trimmed; a blank ID is dropped from the table merged in (it
  matches nothing; pandas would otherwise match a missing key to a missing
  key) and stays unmatched in the first table;
- when every ID of both columns is a number they are compared as numbers
  (pandas merges on float keys), else as text;
- a column of the other table whose name the first already has is
  renamed "name (other table)".
dplyr's left_join was not run: R is not installed. Every number here
comes from running this script.

Run from the repository root:
    /home/eren/opendose/.venv/bin/python engine/tests/reference/merge_tables.py
It writes engine/tests/reference/merge_tables.json.
"""

from __future__ import annotations

import json
import pathlib
import re

import pandas as pd
from pandas.errors import MergeError

NUM = re.compile(r"^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$")


def scores() -> dict:
    ids = [f"M{i:02d}" for i in range(1, 21)]
    vals = ["12.1", "14.3", "9.8", "11.0", "13.5", "10.2", "15.6", "8.9", "12.7", "11.9",
            "14.8", "10.6", "13.1", "9.4", "12.2", "11.4", "15.0", "10.9", "13.8", "12.5"]
    return {"name": "Scores", "columns": {"Mouse": ids, "Score": vals}}


def metadata(skip: str = "M14", extra: bool = True) -> dict:
    ids = [f"M{i:02d}" for i in range(1, 21) if f"M{i:02d}" != skip]
    sex = ["F" if i % 2 else "M" for i in range(len(ids))]
    weight = [f"{20 + (i * 7) % 9}.{i % 10}" for i in range(len(ids))]
    if extra:
        ids.append("M21"); sex.append("F"); weight.append("23.4")
    return {"name": "Metadata", "columns": {"Mouse": ids, "Sex": sex, "Weight": weight}}


def cases() -> list[dict]:
    s, m = scores(), metadata()
    dup = metadata()
    dup["columns"] = {k: v[:4] + [v[4]] + v[4:] for k, v in dup["columns"].items()}  # M05 twice
    blank_l = {"name": "Scores", "columns": {"Mouse": s["columns"]["Mouse"][:5] + ["  "], "Score": s["columns"]["Score"][:6]}}
    blank_r = {"name": "Metadata", "columns": {"Mouse": ["M01", "", "M03"], "Sex": ["F", "M", "F"]}}
    num_l = {"name": "Plate", "columns": {"Animal": [str(i) for i in range(1, 11)], "Signal": [f"{i * 1.5:g}" for i in range(1, 11)]}}
    num_r = {"name": "Cages", "columns": {"Animal": [f"{i:02d}" for i in range(10, 0, -1)], "Cage": [f"C{i % 3}" for i in range(10, 0, -1)]}}
    mix_l = {"name": "Plate", "columns": {"Animal": ["7", "8", "M9"], "Signal": ["1", "2", "3"]}}
    mix_r = {"name": "Cages", "columns": {"Animal": ["07", "8", "M9"], "Cage": ["A", "B", "C"]}}
    rep_l = {"name": "Visits", "columns": {"Mouse": ["M02", "M01", "M02", "M14", "M01"], "Score": ["1", "2", "3", "4", "5"]}}
    clash_r = {"name": "Metadata", "columns": {"Mouse": ["M01", "M02"], "Score": ["99", "98"]}}
    case_l = {"name": "A", "columns": {"ID": ["m01", "M01", " M02 "], "V": ["1", "2", "3"]}}
    case_r = {"name": "B", "columns": {"ID": ["M01", "M02"], "W": ["x", "y"]}}
    return [
        {"id": "left-20-19", "first": s, "other": m, "key": "Mouse", "otherKey": "Mouse", "how": "left"},
        {"id": "inner-20-19", "first": s, "other": m, "key": "Mouse", "otherKey": "Mouse", "how": "inner"},
        {"id": "duplicate", "first": s, "other": dup, "key": "Mouse", "otherKey": "Mouse", "how": "left"},
        {"id": "blank-ids", "first": blank_l, "other": blank_r, "key": "Mouse", "otherKey": "Mouse", "how": "left"},
        {"id": "numbers-01-vs-1", "first": num_l, "other": num_r, "key": "Animal", "otherKey": "Animal", "how": "left"},
        {"id": "text-when-mixed", "first": mix_l, "other": mix_r, "key": "Animal", "otherKey": "Animal", "how": "left"},
        {"id": "repeated-in-first", "first": rep_l, "other": m, "key": "Mouse", "otherKey": "Mouse", "how": "left"},
        {"id": "name-clash", "first": s, "other": clash_r, "key": "Mouse", "otherKey": "Mouse", "how": "inner"},
        {"id": "case-counts", "first": case_l, "other": case_r, "key": "ID", "otherKey": "ID", "how": "left"},
    ]


def keys(values: pd.Series, numeric: bool) -> pd.Series:
    t = values.str.strip()
    t = t.where(t != "", None)
    return t.astype(float) if numeric else t


def join(c: dict) -> dict:
    left = pd.DataFrame(c["first"]["columns"], dtype=object)
    right = pd.DataFrame(c["other"]["columns"], dtype=object)
    vals = [v for v in list(left[c["key"]]) + list(right[c["otherKey"]]) if v.strip()]
    numeric = bool(vals) and all(NUM.match(v.strip()) for v in vals)
    left["_k"] = keys(left[c["key"]], numeric)
    right["_k"] = keys(right[c["otherKey"]], numeric)
    right = right[right["_k"].notna()].drop(columns=[c["otherKey"]])
    right = right.rename(columns={col: f"{col} ({c['other']['name']})" for col in right.columns
                                  if col != "_k" and col in left.columns})
    try:
        out = left.merge(right, on="_k", how=c["how"], validate="many_to_one", sort=False)
    except MergeError as e:
        dups = right[right["_k"].duplicated(keep=False)]
        return {"error": str(e).split("\n")[0], "duplicates": sorted({str(k) for k in dups["_k"]})}
    out = out.drop(columns=["_k"]).fillna("")
    return {"rule": "number" if numeric else "text", "columns": list(out.columns),
            "rows": [[str(v) for v in r] for r in out.itertuples(index=False)]}


def append() -> dict:
    a = {"name": "Plate 1", "columns": {"Compound": ["A", "B"], "Dose": ["1", "10"], "Response": ["90", "40"]}}
    b = {"name": "Plate 2", "columns": {"Dose": ["1", "10", "100"], "Compound": ["A", "B", "C"], "Response": ["88", "35", "5"]}}
    da, db = pd.DataFrame(a["columns"], dtype=object), pd.DataFrame(b["columns"], dtype=object)
    da.insert(0, "Table", a["name"])
    db.insert(0, "Table", b["name"])
    out = pd.concat([da, db[da.columns]], ignore_index=True)
    return {"first": a, "others": [b], "sourceColumn": "Table", "columns": list(out.columns),
            "rows": [[str(v) for v in r] for r in out.itertuples(index=False)]}


def main() -> None:
    out = {"joins": [{**c, "expected": join(c)} for c in cases()], "append": append()}
    path = pathlib.Path(__file__).with_suffix(".json")
    path.write_text(json.dumps(out, indent=1) + "\n")
    for c in out["joins"]:
        e = c["expected"]
        print(c["id"], e.get("error") or f"{len(e['rows'])} rows, {e['rule']}")


if __name__ == "__main__":
    main()
