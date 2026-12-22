"""Reference values computed by R itself for engine/tests/test_r_models.py:
the linear and generalized linear mixed models with the comparisons after
them, the proportional-odds model, the four-parameter dose-response curve and
the less common curves, and cumulative incidence with Gray's test, on the R
packages' own data sets and on unbalanced data made here with fixed seeds.

The R part is reference/r_models.R (lme4 and lmerTest, with pbkrtest for
the Kenward-Roger df; emmeans; ordinal::clm; stats::nls; cmprsk::cuminc).
The curves' formulas are written out in CURVES below, in R. Nothing of the engine is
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


def competing(seed):
    """Two to four groups followed in whole weeks (so with ties), two or
    three kinds of event and some censored."""
    g = np.random.default_rng(6000 + seed)
    d = {"time": [], "event": [], "group": []}
    kinds = 2 + seed % 2
    for k in range(2 + seed % 3):
        for _ in range(int(g.integers(15, 60))):
            times = [g.exponential(s) for s in (30, 14 + 8 * k, 25, 40)[:kinds + 1]]
            first = int(np.argmin(times))
            d["time"].append(int(np.ceil(times[first])))
            d["event"].append(first)
            d["group"].append(f"g{k + 1}")
    return d


LOG = [0.001, 0.003, 0.01, 0.03, 0.1, 0.3, 1, 3, 10, 30, 100, 300, 1000]
HOURS = [0, 1, 2, 3, 4, 6, 8, 10, 12, 15, 18, 21, 24]
# model: (the curve in R, the true values, the X values, SD of a value)
CURVES = {
    "asymmetric_5pl": ("Bottom + (Top - Bottom) / (1 + (2^(1/S) - 1) * (EC50/x)^HillSlope)^S",
                       dict(Bottom=5, Top=100, EC50=1, HillSlope=1.3, S=0.5), LOG, 1),
    "biphasic": ("Bottom + (Top - Bottom) * (Frac / (1 + (EC50_1/x)^nH1) + (1 - Frac) / (1 + (EC50_2/x)^nH2))",
                 dict(Bottom=0, Top=100, Frac=0.4, EC50_1=0.03, nH1=1.5, EC50_2=20, nH2=1.4), LOG, 1),
    "bell_shaped": ("Dip + (Plateau1 - Dip) / (1 + (EC50_1/x)^nH1) + (Plateau2 - Dip) / (1 + (x/EC50_2)^nH2)",
                    dict(Dip=90, Plateau1=20, Plateau2=10, EC50_1=0.04, nH1=-1.3, EC50_2=30, nH2=-1.5), LOG, 1),
    "weibull1": ("c + (d - c) * exp(-exp(b * (log(x) - log(e))))", dict(b=1.1, c=5, d=100, e=2), LOG, 2),
    "weibull2": ("c + (d - c) * (1 - exp(-exp(b * (log(x) - log(e)))))", dict(b=-1.1, c=5, d=100, e=2), LOG, 2),
    "brain_cousens": ("c + (d - c + f * x) / (1 + exp(b * (log(x) - log(e))))",
                      dict(b=2.5, c=5, d=100, e=3, f=25), LOG, 2),
    "brain_cousens_4": ("(d + f * x) / (1 + exp(b * (log(x) - log(e))))", dict(b=2.5, d=100, e=3, f=25), LOG, 2),
    "two_site_competition": ("Bottom + (Top - Bottom) * (FracHi / (1 + 10^(x - LogIC50_HiAff))"
                             " + (1 - FracHi) / (1 + 10^(x - LogIC50_LoAff)))",
                             dict(Top=1000, Bottom=50, FracHi=0.5, LogIC50_HiAff=-8, LogIC50_LoAff=-5.5),
                             [-10, -9.5, -9, -8.5, -8, -7.5, -7, -6.5, -6, -5.5, -5, -4.5, -4], 10),
    "one_site_total": ("Bmax * x / (Kd + x) + NS * x + Background", dict(Bmax=800, Kd=5, NS=3, Background=40),
                       [0, 1, 2, 4, 8, 15, 30, 60, 100, 150], 8),
    "two_sites_specific": ("BmaxHi * x / (KdHi + x) + BmaxLo * x / (KdLo + x)",
                           dict(BmaxHi=400, KdHi=0.3, BmaxLo=900, KdLo=60), LOG[1:], 5),
    "specific_binding_hill": ("Bmax * x^h / (Kd^h + x^h)", dict(Bmax=500, Kd=4, h=1.7), LOG[4:], 8),
    "allosteric_sigmoidal": ("Vmax * x^h / (Khalf^h + x^h)", dict(Vmax=50, h=2.2, Khalf=6), LOG[4:], 1),
    "substrate_inhibition": ("Vmax * x / (Km + x * (1 + x/Ki))", dict(Vmax=60, Km=4, Ki=40), LOG[4:12], 1),
    "michaelis_menten": ("Vmax * x / (Km + x)", dict(Vmax=60, Km=4), LOG[4:11], 2),
    "one_phase_decay": ("(Y0 - Plateau) * exp(-K * x) + Plateau", dict(Y0=100, Plateau=12, K=0.25), HOURS, 3),
    "one_phase_association": ("Y0 + (Plateau - Y0) * (1 - exp(-K * x))", dict(Y0=8, Plateau=90, K=0.2), HOURS, 3),
    "two_phase_decay": ("Plateau + (Y0 - Plateau) * (PercentFast/100 * exp(-KFast * x)"
                        " + (1 - PercentFast/100) * exp(-KSlow * x))",
                        dict(Y0=100, Plateau=5, PercentFast=55, KFast=1.5, KSlow=0.12),
                        [0, 0.25, 0.5, 1, 1.5, 2, 3, 5, 8, 12, 18, 25, 35, 50], 0.6),
    "two_phase_association": ("Y0 + (Plateau - Y0) * (PercentFast/100 * (1 - exp(-KFast * x))"
                              " + (1 - PercentFast/100) * (1 - exp(-KSlow * x)))",
                              dict(Y0=5, Plateau=100, PercentFast=55, KFast=1.5, KSlow=0.12),
                              [0, 0.25, 0.5, 1, 1.5, 2, 3, 5, 8, 12, 18, 25, 35, 50], 0.6),
    "plateau_one_phase_decay": ("ifelse(x < X0, Y0, Plateau + (Y0 - Plateau) * exp(-K * (x - X0)))",
                                dict(X0=4.6, Y0=100, Plateau=10, K=0.3), HOURS, 2),
    "segmental_linear": ("ifelse(x < X0, Intercept1 + Slope1 * x, Intercept1 + Slope1 * X0 + Slope2 * (x - X0))",
                         dict(Intercept1=10, Slope1=1, Slope2=6, X0=11), HOURS, 2),
    "gaussian": ("Amplitude * exp(-0.5 * ((x - Mean)/SD)^2)", dict(Amplitude=80, Mean=11, SD=4), HOURS, 3),
    "sum_two_gaussians": ("Amplitude1 * exp(-0.5 * ((x - Mean1)/SD1)^2) + Amplitude2 * exp(-0.5 * ((x - Mean2)/SD2)^2)",
                          dict(Amplitude1=80, Mean1=5, SD1=1.6, Amplitude2=50, Mean2=16, SD2=3),
                          list(range(0, 27)), 2),
    "lorentzian": ("Amplitude / (1 + ((x - Center)/Width)^2)", dict(Amplitude=80, Center=11, Width=3), HOURS, 3),
    "lognormal": ("(A/x) * exp(-0.5 * (log(x/GeoMean)/log(GeoSD))^2)", dict(A=400, GeoMean=8, GeoSD=1.8),
                  HOURS[1:], 2),
    "cumulative_gaussian_percent": ("100 * pnorm((x - Mean)/SD)", dict(Mean=11, SD=4), HOURS, 3),
    "sine_wave_baseline": ("Amplitude * sin(2 * pi * x / Wavelength + PhaseShift) + Baseline",
                           dict(Amplitude=20, Wavelength=24, PhaseShift=0.8, Baseline=50),
                           list(range(0, 49, 3)), 3),
    "damped_sine_wave": ("Amplitude * exp(-K * x) * sin(2 * pi * x / Wavelength + PhaseShift)",
                         dict(Amplitude=40, Wavelength=24, PhaseShift=0.8, K=0.02), list(range(0, 73, 3)), 2),
    "exponential_growth": ("Y0 * exp(K * x)", dict(Y0=5, K=0.12), HOURS, 2),
    "exponential_plateau": ("YM - (YM - Y0) * exp(-K * x)", dict(Y0=10, YM=90, K=0.15), HOURS, 3),
    "logistic_growth": ("YM * Y0 / ((YM - Y0) * exp(-K * x) + Y0)", dict(Y0=3, YM=100, K=0.4), HOURS, 2),
    "gompertz_growth": ("YM * (Y0/YM)^(exp(-K * x))", dict(Y0=3, YM=100, K=0.2), HOURS, 2),
    "beta_growth_decline": ("Ym * (1 + (Te - x)/(Te - Tm)) * (x/Te)^(Te/(Te - Tm))", dict(Ym=80, Te=17, Tm=11),
                            HOURS[1:], 2),
    "lq_percent_surviving": ("100 * exp(-(A * x + B * x^2))", dict(A=0.15, B=0.04), [0, 1, 2, 3, 4, 6, 8], 2),
    "boltzmann_sigmoid": ("Bottom + (Top - Bottom) / (1 + exp((V50 - x)/Slope))",
                          dict(Bottom=2, Top=98, V50=-25, Slope=7), list(range(-80, 41, 10)), 2),
    "zwietering_gompertz": ("A * exp(-exp(MuMax * exp(1)/A * (Lag - x) + 1))", dict(A=1.5, MuMax=0.2, Lag=4),
                            HOURS, 0.03),
    "zwietering_logistic": ("A / (1 + exp(4 * MuMax/A * (Lag - x) + 2))", dict(A=1.5, MuMax=0.2, Lag=4), HOURS, 0.03),
}


def curve_points(model, truth, xs, sd, seed):
    """Three values at each X around the true curve, which R draws: the
    noise is made here and added there."""
    g = np.random.default_rng(7000 + 100 * list(CURVES).index(model) + seed)
    x = [v for v in xs for _ in range(3)]
    return {"x": x, "noise": [round(float(e), 4) for e in g.normal(0, sd, len(x))]}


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
        "current ~ genotype + size + (1 | animal/slice)", compare=True,
        call={"factors": ["genotype"], "covariates": ["size"], "group": "animal",
              "subgroup": "slice"})
    for seed in range(1, 9):
        add(f"treatment x time {seed}", "lmm", treatment_by_time(seed),
            "y ~ treat * time + (1 | animal)", compare=seed <= 3, call={"factors": ["treat", "time"], "group": "animal"})
    for seed in range(1, 5):
        add(f"random slopes {seed}", "lmm", random_slopes(seed), "y ~ arm + x + (x | subj)", compare=True,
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
    for model, (formula, truth, xs, sd) in CURVES.items():
        for seed in (1, 2):
            add(f"{model} {seed}", "equation", curve_points(model, truth, xs, sd, seed), formula,
                model=model, truth=truth)

    codes = {"censor": 0, "death from cancer": 1, "death other causes": 2}
    r = rows("tidycmprsk_trial.csv")
    add("trial", "competing", {"time": column(r, "ttdeath", float), "group": column(r, "trt"),
        "event": [codes[v] for v in column(r, "death_cr")]}, "cuminc", times=[5, 10, 15, 20, 30])
    r = rows("mgus2_competing.csv")
    add("mgus2", "competing", {"time": column(r, "etime", float), "group": column(r, "sex"),
        "event": column(r, "event", int)}, "cuminc", times=[12, 60, 120, 240, 400])
    for seed in range(1, 9):
        add(f"competing risks {seed}", "competing", competing(seed), "cuminc", times=[2, 5, 10, 20, 40])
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
        if case["kind"] == "equation":  # the values R drew and fitted
            case["data"] = {"x": case["data"]["x"], "y": case["r"].pop("y")}
    with open(os.path.join(HERE, "r_models.json"), "w") as fh:
        fh.write('{"versions": ' + json.dumps(made["versions"]) + ',\n"cases": {\n')
        fh.write(",\n".join(f"{json.dumps(k)}: {json.dumps(v)}" for k, v in data.items()))
        fh.write("\n}}\n")
    print(len(data), "cases;", made["versions"])


if __name__ == "__main__":
    main()
