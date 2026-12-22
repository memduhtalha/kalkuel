"""Exakter Rechenkern. Nimmt Formelbäume als JSON an und antwortet mit LaTeX und Näherungswert."""
import io
import json
import math
import random
import time
from contextlib import redirect_stdout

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
        return Builder({"vars": {}, "ans": None}, self.angle).build(stored) if stored else symbol(e["n"])

    def on_ans(self, _e):
        if not self.env.get("ans"):
            raise CalcError("math", "Es gibt noch kein letztes Ergebnis.")
        return Builder({"vars": {}, "ans": None}, self.angle).build(self.env["ans"])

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
        r = sp.nsimplify(r) if r.is_Rational else sp.radsimp(sp.expand_complex(r) if r.has(sp.I) else r)
        return r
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


def calculate(req):
    b = Builder(req["env"], req["angle"])
    r = b.build(req["expr"])
    if "+C" in b.notes and not adds_constant(req["expr"]):
        b.notes = (b.notes - {"+C"}) | {"Integrationskonstante weggelassen"}
    keep = req["expr"]["t"] == "fn" and req["expr"]["n"] in ("ausmult", "faktor", "vereinfachen")
    return answer(r if keep else tidy(r), b.notes)


def short_answer(r):
    """Unhandlich lange Wurzelausdrücke erscheinen nur als Dezimalzahl."""
    out = answer(r)
    if out["approx"] and (r.has(sp.CRootOf) or len(out["latex"] or "") > 90):
        out["latex"] = None
    return out


def solve(req):
    b = Builder(req["env"], req["angle"])
    left, right = b.all(req["sides"])
    eq = left - right
    names = sorted(eq.free_symbols, key=lambda s: (s.name != "x", s.name))
    if not names:
        raise CalcError("math", "In der Gleichung fehlt eine Unbekannte, zum Beispiel x." if sp.simplify(eq) else
                        "Die Gleichung stimmt immer.")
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
        out["solutions"] = [short_answer(sp.simplify(r)) for r in sorted(found, key=lambda r: float(sp.re(r.evalf())))]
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
        r = {"calculate": calculate, "solve": solve, "matrix": matrix, "python": python}[req["kind"]](req)
    except CalcError as error:
        r = {"ok": False, "error": {"kind": error.kind, "message": str(error), "args": error.args_}}
    except KeyboardInterrupt:
        r = {"ok": False, "error": {"kind": "aborted", "message": "Abgebrochen."}}
    except (OverflowError, MemoryError, RecursionError):
        r = {"ok": False, "error": {"kind": "toolarge", "message": "Das Ergebnis ist zu groß."}}
    except Exception:  # noqa: BLE001
        r = {"ok": False, "error": {"kind": "engine", "message": "Das konnte Kalkül nicht auswerten."}}
    return json.dumps(r)
