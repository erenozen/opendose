"""Reference values computed by R itself for engine/tests/test_r_models.py:
the linear and generalized linear mixed models, the proportional-odds model
and the four-parameter dose-response curve, on lme4's and ordinal's own data
sets and on unbalanced data made here with fixed seeds.

The R part is reference/r_models.R (lme4 and lmerTest, with pbkrtest for
the Kenward-Roger df; ordinal::clm; stats::nls). Nothing of the engine is
used here. The test reads only r_models.json, so R is needed to regenerate
the file, not to run the test; "versions" records what it was made with.

Run from the repository root, with Rscript on the PATH:
  python engine/tests/reference/r_models.py
"""
import csv
import json
import os
import subprocess
import tempfile

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
FIX = os.path.join(HERE, "..", "fixtures")


def rows(name):
    with open(os.path.join(FIX, name)) as fh:
        return list(csv.DictReader(fh))


def column(table, name, kind=str):
    return [kind(r[name]) for r in table]


def treatment_by_time(seed):
    """Two treatments between animals, three days within, one to three
    values per cell and some missing: no two animals alike."""
    g = np.random.default_rng(1000 + seed)
    d = {"y": [], "treat": [], "time": [], "animal": []}
    for a in range(int(g.integers(7, 15))):
        shift, treat = g.normal(0, g.choice([0.8, 2.0])), "Veh" if a % 2 else "Drug"
        for day in ("d1", "d3", "d7"):
            for _ in range(int(g.integers(1, 4))):
                if g.random() < 0.15:
                    continue
                effect = 2 * (day == "d7") * (treat == "Drug")
                d["y"].append(round(10 + shift + effect + g.normal(0, 1), 4))
                d["treat"].append(treat)
                d["time"].append(day)
                d["animal"].append(f"m{a}")
    return d


def random_slopes(seed):
    """14 subjects in two arms, each with its own line over 4 to 7 visits."""
    g = np.random.default_rng(2000 + seed)
    d = {"y": [], "x": [], "arm": [], "subj": []}
    for a in range(14):
        shift, slope = g.normal(0, 2), g.normal(0, 0.5)
        for x in range(int(g.integers(4, 8))):
            d["y"].append(round(5 + shift + (1 + slope + 0.4 * (a % 2)) * x + g.normal(0, 1), 4))
            d["x"].append(x)
            d["arm"].append("A" if a % 2 else "B")
            d["subj"].append(f"s{a}")
    return d


def dishes_and_counts(seed):
    """Positive cells out of cells counted per dish, and cells per area."""
    g = np.random.default_rng(3000 + seed)
    pos = {"pos": [], "n": [], "treat": [], "dish": []}
    cells = {"count": [], "area": [], "treat": [], "animal": []}
    for a in range(12):
        shift, treat = g.normal(0, 0.7), "Drug" if a % 2 else "Ctrl"
        for _ in range(int(g.integers(2, 5))):
            n = int(g.integers(8, 40))
            pos["pos"].append(int(g.binomial(n, 1 / (1 + np.exp(0.8 - shift - 0.7 * (a % 2))))))
            pos["n"].append(n)
            pos["treat"].append(treat)
            pos["dish"].append(f"d{a}")
            area = round(float(g.uniform(0.5, 2)), 2)
            cells["count"].append(int(g.poisson(area * np.exp(1.5 + 0.6 * shift - 0.5 * (a % 2)))))
            cells["area"].append(area)
            cells["treat"].append(treat)
            cells["animal"].append(f"a{a}")
    return pos, cells


def histology(seed, n=70):
    g = np.random.default_rng(4000 + seed)
    treat = [("Veh", "Low", "High")[i % 3] for i in range(n)]
    age = np.round(g.uniform(8, 20, n), 1)
    z = (np.array([{"Veh": 0, "Low": 0.7, "High": 1.6}[t] for t in treat])
         + 0.1 * (age - 14) + g.logistic(size=n))
    return {"score": np.digitize(z, [-0.8, 0.6, 1.8, 3]).tolist(), "treat": treat,
            "age": age.tolist()}


def dose_response(seed):
    g = np.random.default_rng(5000 + seed)
    ic50, slope = float(g.uniform(0.2, 2)), float(g.uniform(0.7, 2))
    x = [v for v in (0.01, 0.03, 0.1, 0.3, 1, 3, 10, 30) for _ in range(3)]
    return {"x": x, "y": [round(5 + 95 / (1 + (v / ic50) ** slope) + float(g.normal(0, 4)), 3)
                          for v in x]}


def cases():
    out = {}

    def add(name, kind, data, formula, **spec):
        out[name] = {"kind": kind, "formula": formula, **spec, "data": data}

    s = rows("lme4_sleepstudy.csv")
    sleep = {"Reaction": column(s, "Reaction", float), "Days": column(s, "Days", float),
             "Subject": ["S" + v for v in column(s, "Subject")]}
    add("sleepstudy, random intercept", "lmm", sleep, "Reaction ~ Days + (1 | Subject)",
        call={"covariates": ["Days"], "group": "Subject"})
    add("sleepstudy, random slope", "lmm", sleep, "Reaction ~ Days + (Days | Subject)",
        call={"covariates": ["Days"], "group": "Subject", "slopes": ["Days"]})
    p = rows("lme4_pastes.csv")
    add("Pastes, nested", "lmm", {"strength": column(p, "strength", float),
        "batch": column(p, "batch"), "cask": column(p, "cask")},
        "strength ~ 1 + (1 | batch/cask)", call={"group": "batch", "subgroup": "cask"})
    with open(os.path.join(HERE, "lmm_long.json")) as fh:
        animals = json.load(fh)["animals"]["records"]
    add("animals, slices, cells", "lmm", {k: [r[k] for r in animals] for k in animals[0]},
        "current ~ genotype + size + (1 | animal/slice)",
        call={"factors": ["genotype"], "covariates": ["size"], "group": "animal",
              "subgroup": "slice"})
    for seed in range(1, 9):
        add(f"treatment x time {seed}", "lmm", treatment_by_time(seed),
            "y ~ treat * time + (1 | animal)", call={"factors": ["treat", "time"], "group": "animal"})
    for seed in range(1, 5):
        add(f"random slopes {seed}", "lmm", random_slopes(seed), "y ~ arm + x + (x | subj)",
            call={"factors": ["arm"], "covariates": ["x"], "group": "subj", "slopes": ["x"]})

    c = rows("lme4_cbpp.csv")
    add("cbpp", "glmm", {"incidence": column(c, "incidence", int), "size": column(c, "size", int),
        "herd": ["h" + v for v in column(c, "herd")],
        "period": ["p" + v for v in column(c, "period")]},
        "cbind(incidence, size - incidence) ~ period + (1 | herd)", family="binomial", points=[1, 25],
        call={"factors": ["period"], "group": "herd", "totals": "size"})
    for seed in range(1, 7):
        pos, cells = dishes_and_counts(seed)
        add(f"positives per dish {seed}", "glmm", pos, "cbind(pos, n - pos) ~ treat + (1 | dish)",
            family="binomial", points=[1, 15],
            call={"factors": ["treat"], "group": "dish", "totals": "n"})
        add(f"cells per area {seed}", "glmm", cells,
            "count ~ treat + offset(log(area)) + (1 | animal)", family="poisson", points=[1, 15],
            call={"factors": ["treat"], "group": "animal", "exposure": "area"})

    w = rows("wine.csv")
    wine = {"rating": column(w, "rating", int), "temp": column(w, "temp"),
            "contact": column(w, "contact"), "judge": ["j" + v for v in column(w, "judge")]}
    add("wine", "ordinal", {k: wine[k] for k in ("rating", "temp", "contact")},
        "ordered(rating) ~ temp + contact", predictors=["temp", "contact"])
    add("wine, judge as a block", "ordinal", wine, "ordered(rating) ~ temp + contact + judge",
        predictors=["temp", "contact", "judge"])
    for seed in range(1, 7):
        add(f"histology scores {seed}", "ordinal", histology(seed), "ordered(score) ~ treat + age",
            predictors=["treat", "age"])

    with open(os.path.join(FIX, "drc_datasets.json")) as fh:
        drc = json.load(fh)
    add("ryegrass", "curve", {"x": [float(v) for v in drc["ryegrass"]["conc"]],
                              "y": drc["ryegrass"]["rootl"]}, "4PL")
    add("lettuce", "curve", {"x": [float(v) for v in drc["lettuce"]["conc"]],
                             "y": drc["lettuce"]["weight"]}, "4PL")
    for seed in range(1, 7):
        add(f"dose-response {seed}", "curve", dose_response(seed), "4PL")
    return out


def main():
    data = cases()
    with tempfile.TemporaryDirectory() as tmp:
        src, dst = os.path.join(tmp, "in.json"), os.path.join(tmp, "out.json")
        with open(src, "w") as fh:
            json.dump(data, fh)
        subprocess.run(["Rscript", os.path.join(HERE, "r_models.R"), src, dst], check=True)
        with open(dst) as fh:
            made = json.load(fh)
    for name, case in data.items():
        case["r"] = made["results"][name]
    with open(os.path.join(HERE, "r_models.json"), "w") as fh:
        fh.write('{"versions": ' + json.dumps(made["versions"]) + ',\n"cases": {\n')
        fh.write(",\n".join(f"{json.dumps(k)}: {json.dumps(v)}" for k, v in data.items()))
        fh.write("\n}}\n")
    print(len(data), "cases;", made["versions"])


if __name__ == "__main__":
    main()
