"""Numerical solution of differential and implicit user-defined equations.

The curve-fitting guide's "Entering a differential equation"
(reg_entering_a_differential_equati.htm) and "Implicit equations"
(reg_implicit_equations.htm) pages describe the two kinds; opendose.
userequation parses them, this module computes Y.

Differential equations, Y' = f(X, Y, parameters), Y(X0) = Y0: an initial
value problem integrated with scipy.integrate.solve_ivp, method DOP853
(the explicit Runge-Kutta method of order 8 of Dormand and Prince;
Hairer, Norsett and Wanner 1993, "Solving Ordinary Differential
Equations I", 2nd ed., section II.10), relative tolerance ODE_RTOL and
absolute tolerance ODE_RTOL times the scale of Y (max |Y0| and |Y'(X0)|
times the integration span). Y at the requested X comes from the
method's continuous (dense) output of order 7. An integration that needs
more than ODE_MAX_RHS evaluations of f is treated as stiff and repeated
with LSODA (Petzold 1983, SIAM J Sci Stat Comput 4:136-148), which
switches to backward-differentiation formulas.

Implicit equations, Y = F(X, Y, parameters): Y at each X is the root of
F(X, Y) - Y found by Brent's method (Brent 1973, "Algorithms for
Minimization without Derivatives", ch. 4; scipy.optimize.brentq) in a
bracket where the residual changes sign. The bracket is the user's
(`Y between lo and hi`, scanned in 64 equal steps for the first sign change
when its ends do not straddle a root) or is found by stepping out from
the root at the next smaller X (0 for the smallest X) in half-decade
steps. An X with no root gets no Y (NaN), and the caller reports it.

Expressions are compiled into closures over plain floats (no Python
eval of the user's text): the same operators and functions as
opendose.formulas, with its rules for blanks (any overflow, division by
zero or value outside a function's domain gives NaN). Most functions
call the formulas implementation itself; the common ones (exp, ln, log,
sqrt, ...) use the math module, which agrees with it (tested in
test_usersolve.py), because the integrator calls f hundreds of times
per curve.
"""

from __future__ import annotations

import math
import time
from collections import OrderedDict

import numpy as np
from scipy.integrate import solve_ivp
from scipy.optimize import brentq

from . import formulas
from .formulas import BUILTIN_CONSTANTS, FUNCTIONS

ODE_METHOD = "DOP853"
ODE_STIFF_METHOD = "LSODA"
ODE_RTOL = 1e-10
ODE_MAX_RHS = 100_000
#: wall-clock limit of the solving done for one fit (one data set, or one
#: global fit), counted from UserEquation.register
TIME_LIMIT_SECONDS = 120.0
BRACKET_SCAN = 64

_NAN = math.nan


class SolverTimeLimit(Exception):
    """Solving took longer than TIME_LIMIT_SECONDS. Not a ValueError or
    RuntimeError: nlfit reads those as one failed start and tries the
    next, and this must stop the whole fit."""


# ------------------------------------------------------------ compiler

def _finite(v):
    return v if v - v == 0.0 else _NAN


def _guard(fn):
    def call(v):
        try:
            return _finite(fn(v))
        except (ValueError, OverflowError):
            return _NAN
    return call


_FAST = {
    "EXP": _guard(math.exp), "LN": _guard(math.log),
    "LOG": _guard(math.log10), "LOG10": _guard(math.log10),
    "LOG2": _guard(math.log2), "SQRT": _guard(math.sqrt),
    "SIN": _guard(math.sin), "COS": _guard(math.cos),
    "ABS": abs, "SQR": lambda v: _finite(v * v),
}

_CMP = {"=": lambda a, b: a == b, "<>": lambda a, b: a != b,
        "<": lambda a, b: a < b, ">": lambda a, b: a > b,
        "<=": lambda a, b: a <= b, ">=": lambda a, b: a >= b}


def _div(a, b):
    try:
        return _finite(a / b)
    except ZeroDivisionError:
        return _NAN


def _pow(a, b):
    try:
        return _finite(math.pow(a, b))
    except (ValueError, OverflowError):
        return _NAN


def compile_scalar(node, slots: dict):
    """A function env -> float for one parsed expression; env is a list
    indexed by slots[NAME]. Call it inside np.errstate(all="ignore")."""
    kind = node[0]
    if kind == "num":
        v = float(node[1])
        return lambda e: v
    if kind == "var":
        name = node[1]
        if name in slots:
            i = slots[name]
            return lambda e: e[i]
        if name in BUILTIN_CONSTANTS:
            v = float(BUILTIN_CONSTANTS[name])
            return lambda e: v
        raise ValueError(f"unknown variable '{name}'")
    if kind == "neg":
        f = compile_scalar(node[1], slots)
        return lambda e: -f(e)
    if kind == "not":
        f = compile_scalar(node[1], slots)

        def not_(e):
            v = f(e)
            return _NAN if v != v else float(v == 0)
        return not_
    if kind == "bin":
        op = node[1]
        fa, fb = compile_scalar(node[2], slots), compile_scalar(node[3], slots)
        if op == "+":
            return lambda e: _finite(fa(e) + fb(e))
        if op == "-":
            return lambda e: _finite(fa(e) - fb(e))
        if op == "*":
            return lambda e: _finite(fa(e) * fb(e))
        if op == "/":
            return lambda e: _div(fa(e), fb(e))
        if op == "^":
            return lambda e: _pow(fa(e), fb(e))
        if op in _CMP:
            test = _CMP[op]

            def cmp(e):
                a, b = fa(e), fb(e)
                if a != a or b != b:
                    return _NAN
                return 1.0 if test(a, b) else 0.0
            return cmp
        if op in ("AND", "OR"):
            both = op == "AND"

            def logic(e):
                a, b = fa(e), fb(e)
                if a != a or b != b:
                    return _NAN
                return float((a != 0 and b != 0) if both
                             else (a != 0 or b != 0))
            return logic
        if op == "MOD":
            return _numpy_call(formulas._mod, [fa, fb])
        raise ValueError(f"unknown operator {op}")
    if kind == "call":
        name, args = node[1], node[2]
        fs = [compile_scalar(a, slots) for a in args]
        if name == "IF":
            fc, ft, ff = fs

            def if_(e):
                c = fc(e)
                if c != c:
                    return _NAN
                return ft(e) if c != 0 else ff(e)
            return if_
        if name in _FAST and len(fs) == 1:
            fn, f = _FAST[name], fs[0]
            return lambda e: fn(f(e))
        return _numpy_call(FUNCTIONS[name][2], fs)
    raise ValueError(f"'{kind}' cannot be used in a solved equation")


def _numpy_call(impl, fs):
    def call(e):
        v = impl(*[np.float64(f(e)) for f in fs])
        return float(formulas._clean(v))
    return call


# ------------------------------------------------------------ programs

class Program:
    """The lines of one data set compiled over one slot list:
    slot 0 is X, slot 1 is Y, then the parameters, then the targets."""

    def __init__(self, lines, params_upper, dataset):
        self.slots = {"X": 0, "Y": 1}
        for u in params_upper:
            self.slots.setdefault(u, len(self.slots))
        self.steps = []
        self.init = None        # (x0, fn) of Y(x0) = ...
        self.bracket = None     # (lo_fn, hi_fn)
        self.assigns_y = False
        for ln in lines:
            if not ln.applies(dataset):
                continue
            if ln.role == "init":
                self.init = (ln.x0, compile_scalar(ln.expr, self.slots))
            elif ln.role == "bracket":
                self.bracket = tuple(compile_scalar(n, self.slots)
                                     for n in ln.expr)
            else:
                slot = self.slots.setdefault(ln.target, len(self.slots))
                self.steps.append((slot, compile_scalar(ln.expr, self.slots)))
                self.assigns_y |= ln.target == "Y"
        self.deriv = self.slots.get("Y'")

    def env(self, params_upper, values):
        e = [_NAN] * len(self.slots)
        for u, v in zip(params_upper, values):
            e[self.slots[u]] = v
        return e

    def run(self, e):
        for slot, fn in self.steps:
            e[slot] = fn(e)


class Clock:
    def __init__(self):
        self.deadline = None

    def start(self):
        self.deadline = time.monotonic() + TIME_LIMIT_SECONDS

    def check(self):
        if self.deadline is None:
            self.start()
        elif time.monotonic() > self.deadline:
            raise SolverTimeLimit(
                f"stopped after {TIME_LIMIT_SECONDS:g} s: solving the "
                "equation at every step of the fit takes too long here. "
                "Start values closer to the data, fewer data points or "
                "a simpler equation make each step faster")


# ------------------------------------------------------------ ODE

class _Stiff(Exception):
    pass


class _Trajectory:
    """Y over [lo, hi] for one parameter set: dense output on each side
    of X0, and how far each side got."""

    def __init__(self, x0, y0, lo, hi):
        self.x0, self.y0, self.lo, self.hi = x0, y0, lo, hi
        self.sides = {}          # +1 / -1 -> (OdeSolution | None, reach)
        self.problem = None

    def at(self, xs):
        out = np.full(xs.shape, _NAN)
        if not math.isfinite(self.y0):
            return out
        out[xs == self.x0] = self.y0
        for sign, (sol, reach) in self.sides.items():
            if sol is None:
                continue
            m = (sign * (xs - self.x0) > 0) & (sign * (xs - reach) <= 0)
            if m.any():
                out[m] = np.asarray(sol(xs[m]), float).reshape(-1)
        return out


class OdeSolver:
    def __init__(self, clock: Clock, cache_size=32):
        self.clock = clock
        self.cache = OrderedDict()
        self.cache_size = cache_size
        self.methods = set()
        self.last_problem = None    # of the latest evaluate call
        self.seen_problem = None    # latest problem met by any call

    def evaluate(self, prog: Program, params_upper, values, dataset, x):
        x = np.asarray(x, dtype=float)
        out = np.full(x.shape, _NAN)
        ok = np.isfinite(x)
        if not ok.any():
            return out
        x0 = prog.init[0]
        lo = min(float(x[ok].min()), x0)
        hi = max(float(x[ok].max()), x0)
        key = (dataset, tuple(values))
        traj = self.cache.get(key)
        if traj is None or traj.lo > lo or traj.hi < hi:
            if traj is not None:
                lo, hi = min(lo, traj.lo), max(hi, traj.hi)
            traj = self._integrate(prog, params_upper, values, lo, hi)
            self.cache[key] = traj
            while len(self.cache) > self.cache_size:
                self.cache.popitem(last=False)
        else:
            self.cache.move_to_end(key)
        out[ok] = traj.at(x[ok])
        self.last_problem = traj.problem
        if traj.problem:
            self.seen_problem = traj.problem
        return out

    def _integrate(self, prog, params_upper, values, lo, hi):
        e = prog.env(params_upper, values)
        x0, init = prog.init
        with np.errstate(all="ignore"):
            y0 = init(e)
        traj = _Trajectory(x0, y0, lo, hi)
        if not math.isfinite(y0):
            traj.problem = (f"the starting value Y({x0:g}) is not a finite "
                            "number for these parameter values")
            return traj
        d = prog.deriv

        def rhs(t, y):
            e[0] = t
            e[1] = y[0]
            prog.run(e)
            return (e[d],)

        with np.errstate(all="ignore"):
            f0 = rhs(x0, [y0])[0]
        span = max(hi - x0, x0 - lo)
        scale = max(abs(y0), abs(f0) * span) if math.isfinite(f0) else abs(y0)
        atol = ODE_RTOL * (scale if scale > 0 and math.isfinite(scale) else 1.0)
        for sign, end in ((1, hi), (-1, lo)):
            if end == x0:
                continue
            sol, reach, problem, method = self._side(rhs, x0, end, y0, atol)
            traj.sides[sign] = (sol, reach)
            self.methods.add(method)
            if problem:
                traj.problem = problem
        return traj

    def _side(self, rhs, x0, end, y0, atol):
        clock = self.clock
        count = [0]

        def counted(t, y, limit):
            count[0] += 1
            if count[0] & 255 == 0:
                clock.check()
                if limit and count[0] > limit:
                    raise _Stiff
            return rhs(t, y)

        sol = None
        for method, limit in ((ODE_METHOD, ODE_MAX_RHS),
                              (ODE_STIFF_METHOD, None)):
            count[0] = 0
            try:
                with np.errstate(all="ignore"):
                    sol = solve_ivp(lambda t, y: counted(t, y, limit),
                                    (x0, end), [y0], method=method,
                                    rtol=ODE_RTOL, atol=atol,
                                    dense_output=True)
            except _Stiff:
                continue
            break
        reached = float(sol.t[-1]) if sol.t.size else x0
        dense = sol.sol if sol.t.size > 1 else None
        bad = None
        if dense is not None and not np.all(np.isfinite(sol.y)):
            # Y overflowed or left f's domain: keep only the finite part
            good = np.isfinite(sol.y[0])
            last = int(np.argmin(good)) - 1 if not good.all() else good.size - 1
            reached = float(sol.t[last]) if last >= 1 else x0
            dense = dense if last >= 1 else None
            bad = "Y or Y' is not a finite number"
        if sol.status != 0 or bad:
            why = bad or str(sol.message).rstrip(".")
            problem = (f"the differential equation could not be solved "
                       f"beyond X = {reached:.6g} ({method}: {why})")
            return dense, reached, problem, method
        return dense, float(end), None, method


# ------------------------------------------------------------ implicit

def _ladder(c):
    if c != 0:
        steps = abs(c) * 10.0 ** np.arange(-12.0, 15.5, 0.5)
        return [d for d in steps if c + d != c]
    return list(10.0 ** np.arange(-15.0, 15.5, 0.5))


def _brent(g, a, b):
    root, info = brentq(g, a, b, xtol=max(1e-14 * abs(b - a), 1e-300),
                        maxiter=200, full_output=True, disp=False)
    return root if info.converged else _NAN


def _sign_change(ga, gb):
    return math.isfinite(ga) and math.isfinite(gb) and (ga < 0) != (gb < 0)


class ImplicitSolver:
    def __init__(self, clock: Clock):
        self.clock = clock
        self.last_problem = None
        self.seen_problem = None

    def evaluate(self, prog: Program, params_upper, values, x):
        x = np.asarray(x, dtype=float)
        out = np.full(x.shape, _NAN)
        e = prog.env(params_upper, values)

        def g(yv):
            e[1] = yv
            prog.run(e)
            return e[1] - yv

        prev = None
        done = {}
        missing = []
        with np.errstate(all="ignore"):
            for i in np.argsort(x, kind="stable"):
                xi = float(x[i])
                if not math.isfinite(xi):
                    continue
                if xi not in done:
                    self.clock.check()
                    e[0] = xi
                    done[xi] = (self._bracketed(prog, e, g) if prog.bracket
                                else self._stepped(g, prev))
                    if math.isfinite(done[xi]):
                        prev = done[xi]
                    else:
                        missing.append(xi)
                out[i] = done[xi]
        self.last_problem = (no_root_message(missing, prog.bracket is not None)
                             if missing else None)
        if missing:
            self.seen_problem = self.last_problem
        return out

    def _bracketed(self, prog, e, g):
        e[1] = _NAN
        lo, hi = (fn(e) for fn in prog.bracket)
        if not (math.isfinite(lo) and math.isfinite(hi)) or lo > hi:
            return _NAN
        if lo == hi:
            return lo if g(lo) == 0 else _NAN
        glo, ghi = g(lo), g(hi)
        if glo == 0:
            return lo
        if ghi == 0:
            return hi
        if _sign_change(glo, ghi):
            return _brent(g, lo, hi)
        a, ga = lo, glo
        for k in range(1, BRACKET_SCAN + 1):
            b = lo + (hi - lo) * k / BRACKET_SCAN
            gb = g(b) if k < BRACKET_SCAN else ghi
            if gb == 0:
                return b
            if _sign_change(ga, gb):
                return _brent(g, a, b)
            if math.isfinite(gb):
                a, ga = b, gb
        return _NAN

    def _stepped(self, g, prev):
        c = 0.0 if prev is None else prev
        gc = g(c)
        if gc == 0:
            return c
        last = {1: (c, gc), -1: (c, gc)}
        for d in _ladder(c):
            for sign in (1, -1):
                s = c + sign * d
                gs = g(s)
                if gs == 0:
                    return s
                if not math.isfinite(gs):
                    continue
                a, ga = last[sign]
                if _sign_change(ga, gs):
                    return _brent(g, min(a, s), max(a, s))
                last[sign] = (s, gs)
        return _NAN


def no_root_message(xs, bracketed=False):
    xs = sorted(set(xs))
    shown = ", ".join(f"{v:.6g}" for v in xs[:6])
    more = f" and {len(xs) - 6} more" if len(xs) > 6 else ""
    if bracketed:
        return (f"no root of the implicit equation between the limits of "
                f"'Y between lo and hi' at X = {shown}{more}; widen them")
    return (f"no root of the implicit equation at X = {shown}{more}; give "
            "the range Y lies in with a line 'Y between lo and hi'")
