"""Randomised plate layouts (P-125): the randomisation list's "plate"
method (api "randomize", method "plate").

Design: a randomised complete block design with each plate as a block
(Festing 2014, ILAR J 55:472): every group is spread over the plates as
evenly as whole wells allow (each group's count per plate differs by at
most one between plates, and so do the plate totals), and the wells are
randomised within each plate. Control wells (vehicle) are placed on
every plate and spread across it: the usable wells, taken column by
column, are cut into as many equal bands as there are control wells and
one control is drawn at random within each band (stratified random
positions), so no plate has its controls in one corner.

Within a plate the randomisation is restricted (Bailey 1987, J Am Stat
Assoc 82:712, "Restricted randomization"): a draw is rejected and redrawn
when any group (or the controls) with two or more wells on the plate has
all of them in one row, all in one column, or all on the outer edge,
since a row, column or edge effect would then be confounded with that
group (Malo et al. 2006, Nat Biotechnol 24:167, positional effects;
Lundholt et al. 2003, J Biomol Screen 8:566, edge effects). Draws come
from numpy's default_rng(seed); the seed is drawn and reported when not
given, so the same layout can be regenerated.
"""

from __future__ import annotations

import numpy as np

ROWS = "ABCDEFGHIJKLMNOP"
FORMATS = {96: (8, 12), 384: (16, 24)}
MAX_DRAWS = 2000


def well_name(r: int, c: int) -> str:
    return f"{ROWS[r]}{c + 1}"


def _is_edge(r: int, c: int, nr: int, nc: int) -> bool:
    return r == 0 or c == 0 or r == nr - 1 or c == nc - 1


def aligned(positions, nr: int, nc: int) -> str | None:
    """'row', 'column' or 'edge' when two or more wells all share one
    row, one column, or all lie on the outer edge; else None."""
    if len(positions) < 2:
        return None
    if len({r for r, _ in positions}) == 1:
        return "row"
    if len({c for _, c in positions}) == 1:
        return "column"
    if all(_is_edge(r, c, nr, nc) for r, c in positions):
        return "edge"
    return None


def plate_counts(groups, replicates, plates, rng):
    """counts[g][k]: wells of group g on plate k. Each group gets
    replicates // plates on every plate; the remaining wells go to the
    plates in one random cyclic order shared by all groups, so plate
    totals differ by at most one."""
    order = [int(k) for k in rng.permutation(plates)]
    counts, at = [], 0
    for r in replicates:
        row = [r // plates] * plates
        for _ in range(r % plates):
            row[order[at % plates]] += 1
            at += 1
        counts.append(row)
    return counts


def _place(units, usable, n_controls, nr, nc, rng):
    """One draw: control positions stratified over column bands, the
    units shuffled into random remaining wells."""
    by_col = sorted(usable, key=lambda p: (p[1], p[0]))
    controls = []
    if n_controls:
        edges = np.linspace(0, len(by_col), n_controls + 1)
        for i in range(n_controls):
            lo, hi = int(round(edges[i])), int(round(edges[i + 1]))
            controls.append(by_col[int(rng.integers(lo, hi))])
    taken = set(controls)
    rest = [p for p in usable if p not in taken]
    picks = rng.permutation(len(rest))[:len(units)]
    labels = list(rng.permutation(units)) if units else []
    return controls, [(rest[int(i)], str(g)) for i, g in zip(picks, labels)]


def plate_layout(groups, replicates, plates: int = 1, plate_format: int = 96,
                 controls: int = 0, control_name: str = "Vehicle",
                 avoid_edges: bool = False, seed=None) -> dict:
    """Randomised layout of len(groups) groups on `plates` plates.

    replicates: wells per group over all plates (one number for every
    group, or one per group). controls: control wells on each plate.
    Returns {"method": "plate", "seed", "groups", "replicates", "plates",
    "format", "controls", "control_name", "avoid_edges", "counts"
    ({group: [wells per plate]}), "control_counts" ([per plate]),
    "layout": [{"plate", "wells": [{"well", "group", "role"}]}] (wells in
    row order, role "sample" or "control"), "draws" ([draws per plate]),
    "restricted" (every plate met the restriction)}."""
    groups = [str(g).strip() for g in groups]
    if not groups or any(not g for g in groups):
        raise ValueError("name at least one group")
    if len(set(groups)) != len(groups):
        raise ValueError("group names must differ")
    control_name = str(control_name).strip() or "Vehicle"
    if controls and control_name in groups:
        raise ValueError(f"the control name “{control_name}” is also a group name")
    reps = [int(replicates)] * len(groups) if np.isscalar(replicates) else [int(r) for r in replicates]
    if len(reps) != len(groups) or min(reps) < 1:
        raise ValueError("replicates: one whole number of at least 1 per group")
    plates, controls = int(plates), int(controls)
    if plates < 1:
        raise ValueError("plates must be at least 1")
    if controls < 0:
        raise ValueError("control wells per plate cannot be negative")
    if int(plate_format) not in FORMATS:
        raise ValueError("plate format must be 96 or 384")
    nr, nc = FORMATS[int(plate_format)]
    usable = [(r, c) for r in range(nr) for c in range(nc)
              if not (avoid_edges and _is_edge(r, c, nr, nc))]
    if seed is None:
        seed = int(np.random.SeedSequence().entropy % (2 ** 31 - 1))
    seed = int(seed)
    rng = np.random.default_rng(seed)
    counts = plate_counts(groups, reps, plates, rng)
    need = max(sum(row[k] for row in counts) for k in range(plates)) + controls
    if need > len(usable):
        where = "inner wells" if avoid_edges else "wells"
        raise ValueError(
            f"a plate needs {need} wells ({need - controls} samples and {controls} controls) "
            f"and has {len(usable)} {where}: add plates or use 384-well plates")

    layout, draws, ok_all = [], [], True
    for k in range(plates):
        units = [g for g, row in zip(groups, counts) for _ in range(row[k])]
        for attempt in range(1, MAX_DRAWS + 1):
            ctrl, placed = _place(units, usable, controls, nr, nc, rng)
            sets = [ctrl] + [[p for p, g in placed if g == name] for name in groups]
            if not any(aligned(s, nr, nc) for s in sets):
                break
        else:
            ok_all = False
        draws.append(attempt)
        role = {p: (control_name, "control") for p in ctrl}
        role.update({p: (g, "sample") for p, g in placed})
        wells = [{"well": well_name(r, c), "group": role[(r, c)][0], "role": role[(r, c)][1]}
                 for r in range(nr) for c in range(nc) if (r, c) in role]
        layout.append({"plate": k + 1, "wells": wells})
    return {
        "method": "plate", "seed": seed, "groups": groups, "replicates": reps,
        "plates": plates, "format": int(plate_format), "controls": controls,
        "control_name": control_name, "avoid_edges": bool(avoid_edges),
        "counts": {g: row for g, row in zip(groups, counts)},
        "control_counts": [controls] * plates,
        "layout": layout, "draws": draws, "restricted": ok_all,
    }
