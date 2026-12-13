"""Writes web/e2e-fixtures/plate-layout/layout-4x6x2.json: the engine's
randomised layout of 4 groups x 6 replicates on 2 plates of 96 wells with
4 vehicle wells per plate (seed 20261213), which the web unit tests read
(plate maps, layout files, the alignment check on the engine's own
layouts). Run from the repository root:
  PYTHONPATH=engine python engine/tests/reference/plate_layout_fixture.py
"""
import json
import os

from opendose.plate_layout import plate_layout

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "..", "..", "web", "e2e-fixtures", "plate-layout", "layout-4x6x2.json")

res = {"analysis": "randomize", **plate_layout(["WT", "KO", "Het", "Rescue"], 6, plates=2, controls=4,
                                               seed=20261213)}
with open(OUT, "w", encoding="utf-8") as f:
    json.dump(res, f, indent=1)
    f.write("\n")
print(OUT, res["counts"], res["draws"])
