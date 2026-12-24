"""Exakter Rechenkern. Nimmt Formelbäume als JSON an und antwortet mit LaTeX und Näherungswert."""
import importlib
import io
import json
import math
import random
import re
import time
from contextlib import redirect_stdout
from fractions import Fraction
from functools import lru_cache

import sympy as sp

MAX_DIGITS = 3000
MAX_OUTPUT = 200_000
# Setzt der Worker: nimmt Textstücke der Programmausgabe entgegen.
emit = None


class CalcError(Exception):
    """`message` ist ein fester Text mit {platzhaltern}; die Oberfläche übersetzt ihn und setzt `args` ein."""

    def __init__(self, kind, message, **args):
        super().__init__(message)
        self.kind = kind
        self.args_ = args


def symbol(name):
    return sp.Symbol(name, real=True)


def is_odd_root(q):
    return q.is_Rational and q.q % 2 == 1 and q.q > 1


def power(b, e):
    if b.is_Integer and e.is_Integer and abs(b) > 1 and abs(e) * math.log10(abs(int(b))) > MAX_DIGITS:
        return sp.Float(b, 20) ** sp.Float(e, 20)
    if b == 0 and e.is_negative:
        raise CalcError("math", "Durch 0 kann man nicht teilen.")
    if b.is_negative and is_odd_root(e):  # reell wie in der Schule
        return (-1) ** (e.p % 2) * (-b) ** e
    return b**e


def log_base(x, base):
    if base.is_number and (base.is_zero or base == 1 or base.is_negative):
        raise CalcError("math", "Diese Basis geht beim Logarithmus nicht.")
    if x.is_Rational and x.is_positive and base.is_Rational:
        # Glatte Werte wie log(1000) = 3 oder log₄(8) = 3/2 erkennen.
        guess = sp.Rational(float(sp.log(x) / sp.log(base))).limit_denominator(24)
        if abs(guess) < 400 and base**guess.p == x**guess.q:
            return guess
    return sp.log(x) / sp.log(base)


class Builder:
    def __init__(self, env, angle):
        self.env = env
        self.angle = angle
        self.turn = {"deg": sp.pi / 180, "gon": sp.pi / 200}.get(angle, sp.Integer(1))
        self.notes = set()

    def build(self, e):
        return getattr(self, "on_" + e["t"])(e)

    def all(self, items):
        return [self.build(x) for x in items]

    def on_num(self, e):
        return sp.Rational(e["v"])

    def on_mixed(self, e):
        return sp.Integer(e["w"]) + sp.Rational(int(e["n"]), int(e["d"]))

    def on_sym(self, e):
        return symbol(e["n"])

    def on_var(self, e):
        stored = self.env["vars"].get(e["n"])
        return type(self)({"vars": {}, "ans": None}, self.angle).build(stored) if stored else symbol(e["n"])

    def on_ans(self, _e):
        if not self.env.get("ans"):
            raise CalcError("math", "Es gibt noch kein letztes Ergebnis.")
        return type(self)({"vars": {}, "ans": None}, self.angle).build(self.env["ans"])

    def on_unit(self, _e):
        raise CalcError("math", "Einheiten gehen hier nicht. Rechne mit ihnen im Bereich Rechnen.")

    on_to = on_unit

    def on_const(self, e):
        return {"e": sp.E, "i": sp.I, "pi": sp.pi, "inf": sp.oo}[e["n"]]

    def on_add(self, e):
        return sp.Add(*self.all(e["a"]))

    def on_mul(self, e):
        if e.get("of"):
            self.notes.add("Prozent vom Wert davor")
        return sp.Mul(*self.all(e["a"]))

    def on_deg(self, e):
        return self.build(e["x"]) * sp.pi / 180 / self.turn

    def on_neg(self, e):
        return -self.build(e["x"])

    def on_pct(self, e):
        return self.build(e["x"]) / 100

    def on_fact(self, e):
        n = self.build(e["x"])
        if n.is_number and (not n.is_integer or n.is_negative):
            raise CalcError("math", "Die Fakultät gibt es nur für 0, 1, 2, 3 und so weiter.")
        return sp.factorial(sp.Float(n, 20)) if n.is_Integer and n > 1000 else sp.factorial(n)

    def on_div(self, e):
        d = self.build(e["d"])
        if d.is_zero or sp.simplify(d) == 0:
            raise CalcError("math", "Durch 0 kann man nicht teilen.")
        return self.build(e["n"]) / d

    def on_pow(self, e):
        return power(self.build(e["b"]), self.build(e["e"]))

    def on_root(self, e):
        n = self.build(e["n"])
        if n == 0:
            raise CalcError("math", "Eine nullte Wurzel gibt es nicht.")
        return power(self.build(e["x"]), 1 / n)

    def on_fn(self, e):
        name, a = e["n"], self.all(e["a"])
        x = a[0] if a else None
        if name == "zufall":
            return self.random(a)
        if name in ("sin", "cos", "tan", "cot", "sec", "csc"):
            r = getattr(sp, name)(x * self.turn)
            if r is sp.zoo:
                raise CalcError("math", "{name} ist an dieser Stelle nicht definiert.", name=name)
            return r
        if name in ("arcsin", "arccos", "arctan"):
            return getattr(sp, "a" + name[3:])(x) / self.turn
        if name in ("ln", "log"):
            if x.is_zero:
                raise CalcError("math", "Den Logarithmus von 0 gibt es nicht.")
            return sp.log(x) if name == "ln" else log_base(x, a[1] if len(a) > 1 else sp.Integer(10))
        if name in ("ggT", "kgV", "mod", "nCr", "nPr", "istprim") and any(v.is_number and not v.is_integer for v in a):
            raise CalcError("math", "{name} geht nur mit ganzen Zahlen.", name=name)
        if name in ("sgn", "min", "max", "abrunden", "aufrunden") and any(v.is_number and not v.is_extended_real for v in a):
            raise CalcError("math", "{name} geht nur mit reellen Zahlen.", name=name)
        if name == "mod" and a[1].is_zero:
            raise CalcError("math", "Durch 0 kann man nicht teilen.")
        if name == "runden":
            scale = sp.Integer(10) ** (a[1] if len(a) > 1 else 0)
            return sp.sign(x) * sp.floor(sp.Abs(x) * scale + sp.Rational(1, 2)) / scale
        simple = {
            "sinh": sp.sinh, "cosh": sp.cosh, "tanh": sp.tanh, "abs": sp.Abs, "Re": sp.re, "Im": sp.im,
            "Arg": lambda v: sp.arg(v) / self.turn, "konj": sp.conjugate, "mod": sp.Mod, "nCr": sp.binomial, "nPr": sp.ff,
            "ganz": lambda v: sp.sign(v) * sp.floor(sp.Abs(v)),
            "ggT": lambda *v: sp.gcd_list(v), "kgV": lambda *v: sp.lcm_list(v),
            "arsinh": sp.asinh, "arcosh": sp.acosh, "artanh": sp.atanh, "abrunden": sp.floor, "aufrunden": sp.ceiling,
            "sgn": sp.sign, "min": sp.Min, "max": sp.Max, "istprim": lambda v: sp.Integer(bool(sp.isprime(v))),
            "vereinfachen": sp.simplify, "ausmult": sp.expand, "faktor": sp.factor,
        }
        return simple[name](*a)

    def random(self, a):
        """Ohne Wert zwischen 0 und 1, mit einem Wert von 1 bis n, mit zwei Werten von a bis b."""
        if not a:
            return sp.Float(random.random(), 12)
        lo, hi = a if len(a) == 2 else (sp.Integer(1), a[0])
        if not (lo.is_Integer and hi.is_Integer and lo <= hi):
            raise CalcError("math", "Der Zufall braucht zwei ganze Zahlen, die kleinere zuerst.")
        return sp.Integer(random.randint(int(lo), int(hi)))

    def note_angle(self, x):
        if self.turn != 1 and x.has(sp.sin, sp.cos, sp.tan):
            self.notes.add("Gerechnet in Grad" if self.angle == "deg" else "Gerechnet in Gon")

    def on_diff(self, e):
        v, x = symbol(e["v"]), self.build(e["x"])
        self.note_angle(x)
        r = sp.diff(x, v, e["k"])
        return r.subs(v, self.build(e["at"])) if e.get("at") else r

    def on_int(self, e):
        v, f = symbol(e["v"]), self.build(e["x"])
        self.note_angle(f)
        if "lo" not in e:
            r = sp.integrate(f, v)
            if r.has(sp.Integral):
                raise CalcError("noform", "Dafür gibt es keine Stammfunktion aus den üblichen Funktionen.")
            old = f.atoms(sp.log)
            self.notes.add("+C")
            return r.replace(lambda n: isinstance(n, sp.log) and n not in old and not n.args[0].is_positive,
                             lambda n: sp.log(sp.Abs(n.args[0])))
        lo, hi = self.build(e["lo"]), self.build(e["hi"])
        r = sp.integrate(f, (v, lo, hi))
        if r.has(sp.oo, -sp.oo, sp.zoo, sp.nan):
            raise CalcError("math", "Das Integral ist nicht endlich.")
        if r.has(sp.Integral):
            r = sp.Integral(f, (v, lo, hi)).evalf(15)
            if not r.is_number or r.has(sp.Integral):
                raise CalcError("noform", "Dieses Integral konnte Kalkül nicht berechnen.")
            self.notes.add("Nur als Näherung")
        return r

    def series(self, e, form):
        return form(self.build(e["x"]), (symbol(e["v"]), self.build(e["lo"]), self.build(e["hi"]))).doit()

    def on_sum(self, e):
        return sp.factor(self.series(e, sp.Sum))

    def on_prod(self, e):
        return self.series(e, sp.Product)

    def on_lim(self, e):
        x, v, to = self.build(e["x"]), symbol(e["v"]), self.build(e["to"])
        if e["dir"] != "both" or to in (sp.oo, -sp.oo):
            return sp.limit(x, v, to, e["dir"] if e["dir"] != "both" else "+")
        left, right = sp.limit(x, v, to, "-"), sp.limit(x, v, to, "+")
        if sp.simplify(left - right) != 0 and left != right:
            raise CalcError("math", "Der Grenzwert existiert nicht, links und rechts kommt Verschiedenes heraus.")
        return right


def tidy(r):
    """Kürzere Schreibweise, wenn sie ohne langes Suchen zu haben ist."""
    if r.is_number and not r.has(sp.Float):
        # Getippte Dezimalzahlen bleiben, wie sie sind: 1,4142135624 ist nicht √2.
        return r if r.is_Rational else sp.radsimp(sp.expand_complex(r) if r.has(sp.I) else r)
    return min((r, sp.factor_terms(r), sp.together(r)), key=sp.count_ops)


def latex(r):
    return sp.latex(r, ln_notation=True, decimal_separator="comma", inv_trig_style="full")


def answer(r, notes=()):
    if r in (sp.zoo, sp.nan) or r.has(sp.nan, sp.zoo):
        raise CalcError("math", "Das Ergebnis ist nicht definiert.")
    out = {"ok": True, "latex": None if r.has(sp.Float) else latex(r), "approx": None,
           "plusC": "+C" in notes, "notes": sorted(n for n in notes if n != "+C")}
    if r.is_number and not r.has(sp.oo):
        re, im = (str(p) for p in sp.N(r, 16).as_real_imag())
        out["approx"] = [re, im]
    return out


def has_int(e):
    if isinstance(e, dict):
        return (e.get("t") == "int" and "lo" not in e) or any(has_int(v) for v in e.values())
    return isinstance(e, list) and any(has_int(v) for v in e)


def adds_constant(e):
    """Bleibt die Integrationskonstante ein einfacher Summand?"""
    if e["t"] == "int":
        return "lo" not in e and not has_int(e["x"])
    if e["t"] == "neg":
        return adds_constant(e["x"])
    if e["t"] == "div":
        return not has_int(e["d"]) and adds_constant(e["n"])
    if e["t"] in ("add", "mul"):
        inner = [x for x in e["a"] if has_int(x)]
        return all(adds_constant(x) for x in inner) and (e["t"] == "add" or len(inner) == 1)
    return False


# Rechnen mit Einheiten. Werte stehen intern in SI, `shown` merkt sich die geschriebenen Einheiten.
# Größenart: Hochzahlen von m, kg, s, A, K, mol, bit, rad.
BASE = ("m", "kg", "s", "A", "K", "mol", "bit", "rad")
PREFIX = {"p": -12, "n": -9, "µ": -6, "m": -3, "": 0, "h": 2, "k": 3, "M": 6, "G": 9}
# Einheiten, die Kalkül selbst wählt, mit erlaubten Vorsätzen. Der Test vergleicht sie mit units.ts.
NAMED = {
    (1, 1, -2, 0, 0, 0, 0, 0): ("N", " mkM"), (2, 1, -2, 0, 0, 0, 0, 0): ("J", " kMG"), (2, 1, -3, 0, 0, 0, 0, 0): ("W", " mkMG"),
    (-1, 1, -2, 0, 0, 0, 0, 0): ("Pa", " hkM"), (0, 0, 1, 1, 0, 0, 0, 0): ("C", " pnµm"), (2, 1, -3, -1, 0, 0, 0, 0): ("V", " µmk"),
    (2, 1, -3, -2, 0, 0, 0, 0): ("Ω", " mkM"), (-2, -1, 4, 2, 0, 0, 0, 0): ("F", " pnµm"), (2, 1, -2, -2, 0, 0, 0, 0): ("H", " µm"),
    (0, 1, -2, -1, 0, 0, 0, 0): ("T", " µm"), (0, 0, 0, 1, 0, 0, 0, 0): ("A", " µmk"), (0, 0, -1, 0, 0, 0, 0, 0): ("Hz", " mkMG"),
}
HOURS = {"J": ("Wh", " kM"), "C": ("Ah", " m")}
KINDS = {
    (1, 0, 0, 0, 0, 0, 0, 0): "Länge", (2, 0, 0, 0, 0, 0, 0, 0): "Fläche", (3, 0, 0, 0, 0, 0, 0, 0): "Volumen", (0, 1, 0, 0, 0, 0, 0, 0): "Masse",
    (0, 0, 1, 0, 0, 0, 0, 0): "Zeit", (1, 0, -1, 0, 0, 0, 0, 0): "Geschwindigkeit", (0, 0, 0, 0, 1, 0, 0, 0): "Temperatur", (0, 0, 0, 0, 0, 0, 1, 0): "Datenmenge",
    (0, 0, 0, 0, 0, 0, 0, 1): "Winkel", (0, 0, 0, 0, 0, 1, 0, 0): "Stoffmenge", (1, 1, -2, 0, 0, 0, 0, 0): "Kraft", (2, 1, -2, 0, 0, 0, 0, 0): "Energie",
    (2, 1, -3, 0, 0, 0, 0, 0): "Leistung", (-1, 1, -2, 0, 0, 0, 0, 0): "Druck", (0, 0, 1, 1, 0, 0, 0, 0): "Ladung", (2, 1, -3, -1, 0, 0, 0, 0): "Spannung",
    (2, 1, -3, -2, 0, 0, 0, 0): "Widerstand", (-2, -1, 4, 2, 0, 0, 0, 0): "Kapazität", (2, 1, -2, -2, 0, 0, 0, 0): "Induktivität", (0, 1, -2, -1, 0, 0, 0, 0): "Magnetische Flussdichte",
    (0, 0, 0, 1, 0, 0, 0, 0): "Stromstärke", (0, 0, -1, 0, 0, 0, 0, 0): "Frequenz",
}
TURN, LENGTH, RATE, SPIN = (0,) * 7 + (1,), (1,) + (0,) * 7, (0, 0, -1, 0, 0, 0, 0, 0), (0, 0, -1, 0, 0, 0, 0, 1)


@lru_cache(maxsize=None)
def factor(text):
    r = sp.Integer(1)
    for op, v in re.findall(r"([*/]?)([\d.]+|pi)", text):
        x = sp.pi if v == "pi" else sp.Rational(v)
        r = r / x if op == "/" else r * x
    return r


class Atom:
    """Eine geschriebene Einheit wie km."""

    def __init__(self, name, size, dim, zero=None):
        self.name, self.size, self.dim, self.zero = name, size, tuple(dim), zero


def unit_axis(i):
    return tuple(int(k == i) for k in range(8))


KELVIN = Atom("K", sp.Integer(1), unit_axis(4))
FUEL = Atom("l/100km", sp.Rational(1, 10**8), (2,) + (0,) * 7)


class Quantity:
    """fixed: Einheit nach dem Pfeil, bleibt wie geschrieben. temp: 'raw' ist ein °C ohne Zahl davor, 'point' eine Temperatur auf der Skala, 'diff' ein Temperaturunterschied."""

    def __init__(self, value, dim, shown=None, temp=None, fixed=False):
        self.value, self.dim, self.shown, self.temp, self.fixed = value, dim, shown, temp, fixed


def quantity(value, dim, shown=None, temp=None):
    if any(dim[i] for i in (0, 1, 3, 4, 5, 6)) and dim[7]:
        # 5 rad/s · 2 m sind 10 m/s: neben anderen Größen zählt der Winkel nicht.
        dim = dim[:7] + (0,)
        shown = [x for x in shown if x[0].dim != TURN] if shown else None
        if shown and any(a.dim[7] for a, _ in shown):
            shown = None
    return Quantity(value, dim, shown, temp) if any(dim) else value


def merge(a, b, sign):
    if a is None or b is None:
        return None
    out = list(a)
    for u, p in b:
        i = next((i for i, (w, _) in enumerate(out) if w.dim == u.dim), None)
        if i is None:
            out.append((u, sign * p))
        else:
            out[i] = (out[i][0], out[i][1] + sign * p)
    return [x for x in out if x[1]]


def size_of(shown):
    return sp.Mul(*(a.size ** sp.Rational(Fraction(p)) for a, p in shown))


def ready_made(dim, size):
    """Fertige Einheit mit genau dieser Größe, zum Beispiel kWh für kW·h."""
    if dim not in NAMED:
        return None
    own = NAMED[dim]
    for (name, prefixes), one in ((own, 1), (HOURS.get(own[0], ("", "")), 3600)):
        for p in prefixes:
            if size == one * sp.Integer(10) ** PREFIX[p.strip()]:
                return [(Atom(p.strip() + name, size, dim), 1)]
    return None


def scaled(dim, value):
    """Selbst gewählte Einheit; sehr große und kleine Werte bekommen einen Vorsatz."""
    name, prefixes = NAMED[dim]
    try:
        v = abs(float(value))
    except TypeError:
        v = 1
    steps = sorted((PREFIX[p.strip()], p.strip()) for p in prefixes if p != "h")
    exp, p = (0, "") if v == 0 or 0.01 <= v < 10_000 else next(((e, p) for e, p in reversed(steps) if v >= 10**e), steps[0])
    return [(Atom(p + name, sp.Integer(10) ** exp, dim), 1)]


def effort(shown):
    return sum(abs(p) for _, p in shown)


def choose(q):
    """Die Einheit fürs Ergebnis: möglichst die geschriebene, N statt kg·m/s²."""
    dim, shown = q.dim, q.shown
    if shown and any(Fraction(p).denominator > 1 for _, p in shown) and all(Fraction(p).denominator == 1 for p in dim):
        shown = None
    if shown and len(shown) == 1 and dim != RATE:
        return shown
    if shown:
        volume, road = [next((x for x in shown if x[0].dim == d), None) for d in ((3,) + (0,) * 7, LENGTH)]
        fuel = len(shown) == 2 and volume and road and road[0].name in ("km", "mi") and volume[1] == -road[1]
        if fuel:
            return [(FUEL, 1)] if (volume[0].name, road[0].name, volume[1]) == ("l", "km", 1) else shown
        hit = ready_made(dim, size_of(shown))
        if hit or len(shown) == 1:
            return hit or shown
    if dim in NAMED and dim != RATE:
        return scaled(dim, q.value)
    known = {a.dim: a for a, _ in shown or ()}
    base = [(known.get(unit_axis(i)) or Atom(BASE[i], sp.Integer(1), unit_axis(i)), p) for i, p in enumerate(dim) if p]
    mixed = not shown or all(not any(a.dim[1:]) for a, _ in shown) or any(a.dim == RATE for a, _ in shown)
    return base if mixed or effort(base) < effort(shown) else shown


def unit_latex(shown, plain=False):
    def one(a, p):
        name = "\\degree" if a.name == "°" else f"\\mathrm{{{a.name}}}"
        if plain:
            name = a.name
        p = Fraction(p)
        if p == 1:
            return name
        if plain:
            return name + "".join("⁻⁰¹²³⁴⁵⁶⁷⁸⁹"["-0123456789".index(c)] if c in "-0123456789" else c for c in str(p))
        return f"{name}^{{{p}}}" if p.denominator == 1 else f"{name}^{{{'-' if p < 0 else ''}\\frac{{{abs(p.numerator)}}}{{{p.denominator}}}}}"

    dot = "·" if plain else "\\cdot "
    top = [one(a, p) for a, p in shown if p > 0]
    if not top:
        return dot.join(one(a, p) for a, p in shown)
    bottom = [one(a, -p) for a, p in shown if p < 0]
    under = dot.join(bottom)
    return dot.join(top) + (f"/({under})" if len(bottom) > 1 else f"/{under}" if bottom else "")


def kind(q):
    if not isinstance(q, Quantity):
        return "reine Zahl"
    return KINDS.get(q.dim) or unit_latex(choose(q), plain=True)


def has_unit(e, env):
    if isinstance(e, list):
        return any(has_unit(v, env) for v in e)
    if not isinstance(e, dict):
        return False
    stored = env["vars"].get(e["n"]) if e.get("t") == "var" else env.get("ans") if e.get("t") == "ans" else None
    return e.get("t") in ("unit", "to") or has_unit(list(e.values()), env) or bool(stored) and has_unit(stored, env)


class UnitBuilder(Builder):
    """Rechnet wie Builder und achtet dabei auf die Größenart. Ohne Einheit bleibt alles eine gewöhnliche Zahl."""

    def on_unit(self, e):
        a = Atom(e["n"], factor(e["f"]), e["d"], sp.Rational(e["o"]) if e.get("o") else None)
        return Quantity(a.size, a.dim, [(a, 1)], "raw" if a.zero is not None else None)

    def plain(self, x, message, **args):
        if isinstance(x, Quantity):
            raise CalcError("math", message, **args)
        return x

    def factor_of(self, q):
        """Beim Malnehmen und Teilen steht °C für einen Unterschied; mit einer Zahl davor ist es nicht eindeutig."""
        if not isinstance(q, Quantity):
            return Quantity(q, (0,) * 8, [])
        if q.temp == "point":
            raise CalcError("math", "Mit {unit} kann man nicht eindeutig malnehmen oder teilen. Nimm K.", unit=q.shown[0][0].name)
        return Quantity(q.value, q.dim, [(KELVIN, 1)]) if q.temp == "raw" else q

    def warm(self, value, atom):
        if value.is_negative:
            raise CalcError("math", "So kalt kann es nicht werden. Der absolute Nullpunkt liegt bei −273,15 °C.")
        return Quantity(value, KELVIN.dim, [(atom, 1)], "point")

    def on_neg(self, e):
        q = self.build(e["x"])
        if not isinstance(q, Quantity):
            return -q
        if q.temp == "point":
            a = q.shown[0][0]
            return self.warm(2 * a.zero * a.size - q.value, a)
        return Quantity(-q.value, q.dim, q.shown, q.temp)

    def on_add(self, e):
        # Ein Minus nach dem ersten Glied zieht ab: 20 °C − 15 °C ist ein Unterschied.
        parts = [(-1, self.build(x["x"])) if i and x["t"] == "neg" else (1, self.build(x)) for i, x in enumerate(e["a"])]
        if not any(isinstance(q, Quantity) for _, q in parts):
            return sp.Add(*(s * q for s, q in parts))
        total = None
        for s, q in parts:
            if not isinstance(q, Quantity) and q == 0:
                continue
            total = self.plus(total, s, q)
        return total

    def plus(self, a, s, b):
        if a is None:
            return b if s > 0 else self.on_neg_value(b)
        self.same(a, b, "{a} und {b} lassen sich nicht zusammenzählen.")
        if not isinstance(a, Quantity):
            return a + s * b
        value, temps = a.value + s * b.value, (a.temp == "point", b.temp == "point")
        if all(temps):
            if s > 0:
                raise CalcError("math", "Zwei Temperaturen in {unit} kann man nicht zusammenzählen. Nimm K für den Unterschied.", unit=b.shown[0][0].name)
            return Quantity(value, a.dim, [(KELVIN, 1)], "diff")
        if temps[0] or (temps[1] and s > 0):
            return self.warm(value, (a if temps[0] else b).shown[0][0])
        if temps[1]:
            return Quantity(value, a.dim, [(KELVIN, 1)], "diff")
        return Quantity(value, a.dim, a.shown or b.shown, a.temp or b.temp)

    def on_neg_value(self, q):
        return Quantity(-q.value, q.dim, q.shown, q.temp) if isinstance(q, Quantity) else -q

    def same(self, a, b, message):
        if getattr(a, "dim", None) != getattr(b, "dim", None):
            if not isinstance(a, Quantity):
                a, b = b, a
            raise CalcError("math", message, a=kind(a), b=kind(b))

    def on_mul(self, e):
        if e.get("of"):
            self.notes.add("Prozent vom Wert davor")
        return self.times(self.all(e["a"]))

    def times(self, all_):
        raw = [q for q in all_ if isinstance(q, Quantity) and q.temp == "raw"]
        plain = [q for q in all_ if not isinstance(q, Quantity)]
        if raw and plain:
            a = raw[0].shown[0][0]
            if len(all_) > len(plain) + 1:
                raise CalcError("math", "Mit {unit} kann man nicht eindeutig malnehmen oder teilen. Nimm K.", unit=a.name)
            return self.warm((sp.Mul(*plain) + a.zero) * a.size, a)
        value, dim, shown, temps = sp.Integer(1), (0,) * 8, [], [q.temp for q in all_ if isinstance(q, Quantity)]
        for q in map(self.factor_of, all_):
            value, dim, shown = value * q.value, tuple(x + y for x, y in zip(dim, q.dim)), merge(shown, q.shown, 1)
        return quantity(value, dim, shown, "diff" if temps == ["diff"] else None)

    def on_div(self, e):
        n, d = self.build(e["n"]), self.build(e["d"])
        if not isinstance(n, Quantity) and not isinstance(d, Quantity):
            return super().on_div(e)
        n, d = self.factor_of(n), self.factor_of(d)
        if d.value.is_zero or sp.simplify(d.value) == 0:
            raise CalcError("math", "Durch 0 kann man nicht teilen.")
        return quantity(n.value / d.value, tuple(x - y for x, y in zip(n.dim, d.dim)), merge(n.shown, d.shown, -1))

    def raised(self, b, p):
        self.plain(p, "Eine Hochzahl darf keine Einheit haben.")
        if not isinstance(b, Quantity):
            return power(b, p)
        if not p.is_Rational:
            raise CalcError("math", "Mit einer Einheit geht als Hochzahl nur eine feste ganze Zahl oder ein Bruch.")
        b, f = self.factor_of(b), Fraction(int(p.p), int(p.q))
        return quantity(power(b.value, p), tuple(x * f for x in b.dim), [(a, k * f) for a, k in b.shown] if b.shown is not None else None)

    def on_pow(self, e):
        return self.raised(self.build(e["b"]), self.build(e["e"]))

    def on_root(self, e):
        n = self.plain(self.build(e["n"]), "Eine Hochzahl darf keine Einheit haben.")
        if n == 0:
            raise CalcError("math", "Eine nullte Wurzel gibt es nicht.")
        return self.raised(self.build(e["x"]), 1 / n)

    def on_pct(self, e):
        return self.times([self.build(e["x"]), sp.Rational(1, 100)])

    def on_deg(self, e):
        return self.plain(self.build(e["x"]), "Vor dem Gradzeichen steht eine reine Zahl.") * sp.pi / 180 / self.turn

    def on_fact(self, e):
        self.plain(self.build(e["x"]), "{name} braucht eine reine Zahl ohne Einheit.", name="Fakultät")
        return super().on_fact(e)

    def on_fn(self, e):
        name, a = e["n"], self.all(e["a"])
        if not any(isinstance(q, Quantity) for q in a):
            return self.apply(name, a)
        x = a[0]
        if name in ("sin", "cos", "tan", "cot", "sec", "csc"):
            if x.dim != TURN:
                raise CalcError("math", "{name} braucht einen Winkel oder eine reine Zahl.", name=name)
            return self.apply(name, [x.value / self.turn])
        if name in ("min", "max"):
            for q in a[1:]:
                self.same(x, q, "{a} und {b} lassen sich nicht vergleichen.")
            return Quantity(self.apply(name, [q.value for q in a]), x.dim, x.shown, x.temp)
        inside = {"abs", "sgn", "runden", "ganz", "abrunden", "aufrunden", "vereinfachen", "ausmult", "faktor"}
        if name not in inside or not isinstance(x, Quantity) or any(isinstance(q, Quantity) for q in a[1:]):
            raise CalcError("math", "{name} braucht eine reine Zahl ohne Einheit.", name=name)
        if name == "sgn":
            return self.apply(name, [x.value])
        # Gerundet wird die Zahl, die man sieht: 5,37 km auf eine Stelle sind 5,4 km.
        shown = choose(x)
        return Quantity(self.si(self.apply(name, [self.number(x, shown), *a[1:]]), x, shown), x.dim, shown, x.temp)

    def number(self, q, shown):
        return q.value / size_of(shown) - (shown[0][0].zero if q.temp == "point" else 0)

    def si(self, v, q, shown):
        return (v + (shown[0][0].zero if q.temp == "point" else 0)) * size_of(shown)

    def apply(self, name, values):
        """Eine Funktion auf fertige reine Zahlen anwenden."""
        ready = Builder(self.env, self.angle)
        ready.all = lambda _items: values
        return ready.on_fn({"n": name, "a": []})

    def calculus(self, e):
        if has_unit(e, self.env):
            raise CalcError("math", "Integrale, Ableitungen, Summen und Grenzwerte rechnet Kalkül nur ohne Einheiten.")
        return getattr(super(), "on_" + e["t"])(e)

    on_diff = on_int = on_sum = on_prod = on_lim = calculus

    def on_to(self, e):
        q, to = self.build(e["x"]), self.build(e["u"])
        if not isinstance(to, Quantity) or to.shown is None or to.temp == "point" or sp.simplify(to.value - size_of(to.shown)) != 0:
            raise CalcError("math", "Nach dem Pfeil gehört nur eine Einheit, zum Beispiel km/h.")
        if not isinstance(q, Quantity):
            if to.dim != TURN:
                raise CalcError("math", "Vor dem Pfeil fehlt eine Einheit.")
            return Quantity(q * self.turn, TURN, to.shown, fixed=True)
        if q.temp == "raw":
            q = Quantity(q.value, q.dim, [(KELVIN, 1)])
        if q.dim == to.dim:
            if to.temp != "raw":
                return Quantity(q.value, q.dim, to.shown, "diff" if q.temp == "diff" else None, True)
            if q.temp == "diff":
                raise CalcError("math", "Das ist ein Temperaturunterschied. Kalkül gibt ihn nur in K an.")
            return self.warm(q.value, to.shown[0][0])
        if q.dim == SPIN and to.dim == RATE:  # 3000 Umdrehungen pro Minute sind 50 Hz
            return Quantity(q.value / (2 * sp.pi), RATE, to.shown, fixed=True)
        if q.dim == RATE and to.dim == SPIN:
            raise CalcError("math", "Ob in der Frequenz schon 2π steckt, ist nicht eindeutig. Schreibe U/s statt Hz.")
        if abs(q.dim[0]) == 2 and not any(q.dim[1:]) and to.dim == tuple(-x for x in q.dim):  # Verbrauch: mpg und l/100km
            if q.value.is_zero:
                raise CalcError("math", "Durch 0 kann man nicht teilen.")
            return Quantity(1 / q.value, to.dim, to.shown, fixed=True)
        raise CalcError("math", "{a} lässt sich nicht in {b} umrechnen.", a=kind(q), b=unit_latex(to.shown, plain=True))


def number_latex(v):
    """Zahl vor einer Einheit: aufgehende Brüche als Dezimalzahl, Gerundetes immer mit 15 Ziffern."""
    if v.has(sp.Float) or (v.is_number and len(latex(v)) > 90):
        if not v.is_number or v.as_real_imag()[1] != 0:
            return bracket(v)
        return decimal_latex(f"{float(v):.14e}" if abs(v) < 1e300 else str(sp.N(v, 15)), 15)
    if v.is_Rational:
        d = v.q
        for p in (2, 5):
            while d % p == 0:
                d //= p
        if d == 1:
            digits = len(str(v.q)) + 14
            text = str(sp.N(v, max(20, digits + len(str(abs(v.p))))))
            n = len(re.sub(r"e.*|[-.]", "", text).strip("0"))
            if n <= 12 and (v.q > 1 or abs(v) >= 10**15):
                return decimal_latex(text, n)
    return bracket(v)


def bracket(v):
    return f"\\left({latex(v)}\\right)" if v.is_Add else latex(v)


def decimal_latex(text, n):
    """Aus 1.5e-7 wird 1{,}5·10⁻⁷; `n` geltende Ziffern bleiben stehen."""
    sign, whole, rest, exp = re.match(r"(-?)(\d*)\.?(\d*)(?:e([+-]?\d+))?$", text).groups()
    digits, at = (whole + rest).lstrip("0"), len(whole) + int(exp or 0)
    at -= len(whole + rest) - len(digits)
    digits = digits[:n].ljust(n, "0")
    if not digits.strip("0"):
        return "0"
    if -4 <= at <= 15:
        whole, rest = (digits[:at].ljust(at, "0"), digits[at:]) if at > 0 else ("0", "0" * -at + digits)
        return sign + whole + ("{,}" + rest if rest else "")
    return f"{sign}{digits[0]}{'{,}' + digits[1:] if n > 1 else ''}\\cdot10^{{{at - 1}}}"


def quantity_answer(q, notes):
    if q.temp == "raw":
        q = Quantity(q.value, q.dim, [(KELVIN, 1)])
    shown = q.shown if q.fixed or q.temp == "point" else choose(q)
    v = tidy(q.value / size_of(shown) - (shown[0][0].zero if q.temp == "point" else 0))
    out = answer(v, notes)
    out["latex"] = f"{number_latex(v)}\\,{unit_latex(shown)}"
    return out


HUGE_PART = "Ein Teiler ist zu groß, um ihn weiter zu zerlegen."


def prime_factors(n, notes):
    """360 wird 2³·3²·5. Riesige Reste bleiben stehen, statt den Rechner aufzuhalten."""
    found = {}
    for p, k in sp.factorint(abs(n), limit=2**17).items():
        if sp.isprime(p) or p > 10**36:
            found[p] = found.get(p, 0) + k
            if not sp.isprime(p):
                notes.add(HUGE_PART)
        else:
            for q, j in sp.factorint(p).items():
                found[q] = found.get(q, 0) + j * k
    return ("-" if n < 0 else "") + " \\cdot ".join(str(p) + (f"^{{{k}}}" if k > 1 else "") for p, k in sorted(found.items()))


def calculate(req):
    units = has_unit(req["expr"], req["env"])
    b = (UnitBuilder if units else Builder)(req["env"], req["angle"])
    r = b.build(req["expr"])
    if isinstance(r, Quantity):
        return quantity_answer(r, b.notes)
    if "+C" in b.notes and not adds_constant(req["expr"]):
        b.notes = (b.notes - {"+C"}) | {"Integrationskonstante weggelassen"}
    keep = req["expr"]["t"] == "fn" and req["expr"]["n"] in ("ausmult", "faktor", "vereinfachen")
    if keep and req["expr"]["n"] == "faktor" and r.is_Integer and abs(r) > 1 and not sp.isprime(abs(r)):
        # Ohne Dezimalwert: „≈ 360“ daneben wäre nur die Eingabe noch einmal.
        tex = prime_factors(int(r), b.notes)
        return {**answer(r, b.notes), "latex": tex, "approx": None}
    return answer(r if keep else tidy(r), b.notes)


def short_answer(r):
    """Unhandlich lange Wurzelausdrücke erscheinen nur als Dezimalzahl."""
    out = answer(r)
    if out["approx"] and (r.has(sp.CRootOf) or len(out["latex"] or "") > 90):
        out["latex"] = None
    return out


def holds(left, right, v, r):
    """Probe: Beide Seiten sind an der Stelle reell und gleich groß, jeder Logarithmus hat ein positives Argument."""
    if any(sp.re(a.args[0].subs(v, r).evalf(20)) <= 0 for side in (left, right) for a in side.atoms(sp.log)):
        return False
    a, b = (sp.N(side.subs(v, r), 20) for side in (left, right))
    if not (a.is_number and b.is_number) or a.has(sp.nan, sp.zoo, sp.oo) or b.has(sp.nan, sp.zoo, sp.oo):
        return False
    size = 1 + abs(a) + abs(b)
    return bool(abs(a - b) < size * sp.Float("1e-9") and abs(sp.im(a)) < size * sp.Float("1e-9"))


def solve(req):
    b = Builder(req["env"], req["angle"])
    left, right = b.all(req["sides"])
    eq = left - right
    names = sorted(eq.free_symbols, key=lambda s: (s.name != "x", s.name))
    if not names:
        gone = sorted(left.free_symbols | right.free_symbols, key=lambda s: (s.name != "x", s.name))
        always = sp.simplify(eq) == 0
        if not gone and not always:
            raise CalcError("math", "In der Gleichung fehlt eine Unbekannte, zum Beispiel x.")
        # x = x + 1: Die Unbekannte fällt weg. Das ist eine Antwort und kein Fehler.
        return {"ok": True, "variable": gone[0].name if gone else "x", "solutions": [], "conditions": [], "families": [], "set": None,
                "text": "Die Gleichung stimmt immer." if always else "Keine reelle Lösung."}
    v = names[0]
    out = {"ok": True, "variable": v.name, "solutions": [], "text": "", "conditions": [], "families": [], "set": None}
    if len(names) > 1:
        return solve_with_letters(eq, v, names[1:], out)
    top, bottom = sp.fraction(sp.together(eq))
    if top.is_polynomial(v) and sp.Poly(top, v).domain.is_QQ | sp.Poly(top, v).domain.is_ZZ:
        return solve_polynomial(top, bottom, v, out)
    try:
        found = sp.solveset(eq, v, sp.S.Reals)
    except (ValueError, NotImplementedError, TypeError):
        found = None
    parts = list(found.args) if isinstance(found, sp.Union) else [found]
    if found is sp.S.Reals:
        out["text"] = "Jede reelle Zahl ist eine Lösung."
    elif found is sp.S.EmptySet:
        out["text"] = "Keine reelle Lösung."
    elif isinstance(found, sp.FiniteSet):
        good = [r for r in found if holds(left, right, v, r)]
        out["solutions"] = [short_answer(sp.simplify(r)) for r in sorted(good, key=lambda r: float(sp.re(r.evalf())))]
        if not good:
            out["text"] = "Keine reelle Lösung."
    elif all(isinstance(p, sp.ImageSet) and p.base_set is sp.S.Integers for p in parts):
        k = sp.Symbol("k", integer=True)
        out["families"] = [latex(sp.expand(p.lamda(k))) for p in parts]
        out["text"] = "k steht für jede ganze Zahl."
    elif found is None or found.has(sp.ConditionSet):
        out["solutions"] = [answer(sp.Float(r, 12)) for r in search_roots(eq, v)]
        out["text"] = "Näherungen. Es kann weitere Lösungen geben."
    else:
        out["set"] = latex(found)
    return out


def solve_polynomial(top, bottom, v, out):
    poly = sp.Poly(top, v)
    if poly.is_zero:
        out["text"] = "Jede reelle Zahl ist eine Lösung."
        return out
    real = [r for r in dict.fromkeys(sp.real_roots(poly)) if sp.simplify(bottom.subs(v, r)) != 0]
    out["solutions"] = [short_answer(r) for r in real]
    if not real:
        rest = [r for r in dict.fromkeys(poly.all_roots()) if not r.is_real] if poly.degree() > 0 else []
        out["solutions"] = [short_answer(r) for r in rest[:8]]
        out["text"] = "Keine reelle Lösung. Komplex:" if rest else "Keine reelle Lösung."
    return out


def solve_with_letters(eq, v, others, out):
    plain = {s: sp.Symbol(s.name) for s in [v, *others]}
    found = sp.solve(eq.subs(plain), plain[v])
    if not found:
        raise CalcError("noform", "Nach {v} kann Kalkül diese Gleichung nicht auflösen.", v=v.name)
    out["solutions"] = [answer(sp.simplify(r)) for r in found[:8]]
    out["conditions"] = list(dict.fromkeys(
        latex(d) + " \\neq 0" for r in found for d in [sp.fraction(sp.together(r))[1]] if d.free_symbols for d in [strip_factor(d)]))
    out["text"] = "Nach {v} aufgelöst. Als feste Zahl gilt: {letters}"
    out["args"] = {"v": v.name, "letters": ", ".join(s.name for s in others)}
    return out


def strip_factor(d):
    return d.as_coeff_Mul()[1]


def search_roots(eq, v):
    near = set()
    for start in (-10, -3, -1, -0.3, 0.3, 1, 3, 10):
        try:
            near.add(round(float(sp.nsolve(eq, v, start)), 11))
        except (ValueError, ZeroDivisionError, TypeError):
            pass
    if not near:
        raise CalcError("noform", "Für diese Gleichung hat Kalkül keine Lösung gefunden.")
    return sorted(near)


def matrix(req):
    try:
        m = sp.Matrix([[sp.Rational(c) for c in row] for row in req["rows"]])
    except (TypeError, ValueError, ZeroDivisionError):
        raise CalcError("syntax", "In jedes Feld gehört eine Zahl, zum Beispiel 3, -0,5 oder 2/3.") from None
    out = {"ok": True, "det": None, "inverse": None, "transposed": rows(m.T), "rank": m.rank(), "eigen": None}
    if m.is_square:
        det = m.det()
        out["det"] = latex(det)
        out["inverse"] = rows(m.inv()) if det != 0 else None
        values = list(m.eigenvals())
        short = [latex(sp.simplify(k)) for k in values]
        out["eigen"] = [s if len(s) < 60 else approx_latex(k) for s, k in zip(short, values)]
    return out


def rows(m):
    return [[latex(c) for c in m.row(i)] for i in range(m.rows)]


def approx_latex(k):
    return latex(sp.N(k, 8, chop=True))


class Output(io.TextIOBase):
    """Schickt die Ausgabe schon während des Laufs in Stücken weiter, falls `emit` gesetzt ist."""

    def __init__(self):
        self.parts, self.size, self.sent, self.closed_off = [], 0, time.monotonic(), False

    def write(self, text):
        if self.closed_off:
            return len(text)
        if self.size + len(text) > MAX_OUTPUT:
            text = text[: MAX_OUTPUT - self.size] + "\n… Ausgabe gekürzt\n"
            self.closed_off = True
        self.parts.append(text)
        self.size += len(text)
        if emit and (self.closed_off or time.monotonic() - self.sent > 0.08):
            self.push()
        return len(text)

    def push(self):
        emit("".join(self.parts))
        self.parts, self.sent = [], time.monotonic()


NO_INPUT = "input() gibt es hier noch nicht. Schreibe die Werte direkt ins Programm."


def no_input(_prompt=""):
    raise RuntimeError(NO_INPUT)


def python(req):
    out = Output()
    # Die Tasten des Rechners schreiben sqrt, sin, pi: math ist deshalb schon geladen.
    scope = {k: v for k, v in vars(math).items() if not k.startswith("_")}
    scope.update({"__name__": "__main__", "input": no_input})
    error = None
    with redirect_stdout(out):
        try:
            exec(compile(req["code"], "Programm", "exec"), scope)
        except KeyboardInterrupt:
            if emit:
                out.push()
            raise
        except SystemExit:
            pass
        except BaseException as problem:  # noqa: BLE001 – Fehler im Programm gehören in die Ausgabe
            line = getattr(problem, "lineno", None)
            tb = problem.__traceback__
            while tb:
                if tb.tb_frame.f_code.co_filename == "Programm":
                    line = tb.tb_lineno
                tb = tb.tb_next
            message = problem.msg if isinstance(problem, SyntaxError) else problem
            error = {"line": line, "text": NO_INPUT if str(message) == NO_INPUT else f"{type(problem).__name__}: {message}"}
    return {"ok": True, "output": "".join(out.parts), "error": error}


def evaluate(request):
    req = json.loads(request)
    try:
        own = {"calculate": calculate, "solve": solve, "matrix": matrix, "python": python}.get(req["kind"])
        # Alles Weitere liegt in eigenen Modulen und kostet beim Start keine Zeit.
        r = own(req) if own else importlib.import_module(req["kind"]).run(req)
    except CalcError as error:
        r = {"ok": False, "error": {"kind": error.kind, "message": str(error), "args": error.args_}}
    except KeyboardInterrupt:
        r = {"ok": False, "error": {"kind": "aborted", "message": "Abgebrochen."}}
    except (OverflowError, MemoryError, RecursionError):
        r = {"ok": False, "error": {"kind": "toolarge", "message": "Das Ergebnis ist zu groß."}}
    except Exception:  # noqa: BLE001
        r = {"ok": False, "error": {"kind": "engine", "message": "Das konnte Kalkül nicht auswerten."}}
    return json.dumps(r)
