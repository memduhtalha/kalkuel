"""Lösungswege: rechnet eine Aufgabe so, wie man es von Hand tut, und schreibt jeden Schritt mit.

Jeder Schritt ist {rule, args?, math, detail?, sub?}. `rule` ist ein fester Satz mit {platzhaltern}, die Werte in `args`
und alles andere sind LaTeX. Der Weg wird unterwegs und am Ende gegen den Rechenkern geprüft; passt etwas nicht, gibt es keinen.
"""
import copy
import math
from itertools import product

import sympy as sp
from sympy.core.parameters import distribute
from sympy.integrals import manualintegrate as mi

import exact
from exact import Builder, CalcError, power, symbol, tidy

HALF = sp.Rational(1, 2)
INF = (sp.oo, -sp.oo)
CALCULUS = ("diff", "int", "sum", "prod", "lim")


def T(text):
    """Kennzeichnet Sätze außerhalb von `step(...)`, damit der Übersetzungstest sie findet."""
    return text


def no_way():
    return CalcError("noform", "Für diese Aufgabe kennt Kalkül noch keinen Weg von Hand.")


def lost():
    return CalcError("noform", "Dieser Weg ließ sich nicht sicher nachprüfen. Kalkül zeigt ihn deshalb nicht.")


def nothing():
    return CalcError("noform", "Hier gibt es nichts mehr auszurechnen.")


class Path:
    def __init__(self):
        self.steps = []

    def step(self, rule, math, *detail, sub=None, **args):
        s = {"rule": rule, "math": math}
        if args:
            s["args"] = {k: tx(a) for k, a in args.items()}
        if any(detail):
            s["detail"] = [d for d in detail if d]
        if sub and sub.steps:
            s["sub"] = sub.steps
        self.steps.append(s)


class InDegrees(sp.Function):
    """Winkelfunktion, deren Inneres in Grad oder Gon geschrieben wird."""

    def _latex(self, printer, exp=None):
        s = f"\\{self.args[0]}\\left({latex(self.args[1])}\\right)"
        return f"\\left({s}\\right)^{{{exp}}}" if exp else s


TURN = [sp.Integer(1)]


def latex(x):
    if TURN[0] != 1 and x.has(sp.sin, sp.cos, sp.tan):
        x = x.replace(lambda n: isinstance(n, (sp.sin, sp.cos, sp.tan)), lambda n: InDegrees(sp.Symbol(n.func.__name__), sp.expand(n.args[0] / TURN[0])))
    return exact.latex(x)


class LogB(sp.Function):
    """Logarithmus mit sichtbarer Basis. Der Rechenkern schreibt sonst ln(x)/ln(10)."""

    def _latex(self, printer, exp=None):
        x, b = self.args
        s = ("\\log" if b == 10 else f"\\log_{{{latex(b)}}}") + f"\\left({latex(x)}\\right)"
        return f"\\left({s}\\right)^{{{exp}}}" if exp else s


def squash(s):
    """Für den Vergleich zweier Schreibweisen."""
    for gone in (" ", "\\left", "\\right", "\\cdot"):
        s = s.replace(gone, "")
    return s


def ends_with(p, s):
    return bool(p.steps) and squash(p.steps[-1]["math"]).endswith(squash(s)) and not squash(p.steps[-1]["math"])[: -len(squash(s))][-1:].isalnum()


def plain(x):
    return x.replace(LogB, lambda a, b: sp.log(a) / sp.log(b)) if x.has(LogB) else x


# ---------------------------------------------------------------- Formelbaum

def V(x, dec=False):
    """Fertig gerechneter Teil. `dec`: kommt von Dezimalzahlen und wird wieder so geschrieben."""
    return {"t": "val", "x": sp.sympify(x), "dec": dec}


def fn(name, *a):
    return {"t": "fn", "n": name, "a": list(a)}


def kids(e):
    if e["t"] in CALCULUS + ("val",):
        return []
    if e["t"] in ("add", "mul", "fn"):
        return e["a"]
    return [e[k] for k in ("n", "x", "b", "e", "d", "p") if isinstance(e.get(k), dict)]


def nodes(e, parent=None):
    """Von innen nach außen, von links nach rechts."""
    for k in kids(e):
        yield from nodes(k, e)
    yield e, parent


def short_decimal(x):
    q = x.q
    for p in (2, 5):
        while q % p == 0:
            q //= p
    return q == 1 and len(str(x.q)) <= 9


def number(x, dec=False):
    if dec and x.is_Rational and not x.is_Integer and short_decimal(x):
        n = max(sp.multiplicity(2, x.q), sp.multiplicity(5, x.q))
        s = str(abs(x.p) * 10**n // x.q).rjust(n + 1, "0")
        return f"{'-' if x < 0 else ''}{s[:-n]}{{,}}{s[-n:]}"
    return latex(x)


ADD, NEG, MUL, FRAC, POW, ATOM = range(1, 7)


def level(x, dec=False):
    if x.is_Add:
        return ADD
    if latex(x).startswith("-"):
        return NEG
    if x.is_Rational:
        return ATOM if x.is_Integer or dec else FRAC
    if x.is_Mul:
        return FRAC if sp.fraction(x)[1] != 1 else MUL
    return POW if x.is_Pow else ATOM


def paren(s):
    return f"\\left({s}\\right)"


def tx(e):
    return e if isinstance(e, str) else show(e)[0] if isinstance(e, dict) else latex(sp.sympify(e))


def at_least(e, least):
    e = e if isinstance(e, dict) else sp.sympify(e)
    s, lv = show(e) if isinstance(e, dict) else (latex(e), level(e))
    return s if lv >= least else paren(s)


def times(parts):
    """Malpunkt nur, wo er gebraucht wird: 2x, aber 2·3."""
    out = parts[0]
    for i, p in enumerate(parts[1:]):
        bare = p[:1].isdigit() or p.startswith("\\frac")
        simple = parts[0] not in ("0", "1") and all(q.replace("{,}", "").isdigit() for q in parts[: i + 1])
        out += (" " if simple and not bare else " \\cdot ") + p
    return out


def join(parts):
    return "".join(p if i == 0 or p.startswith("-") else "+" + p for i, p in enumerate(parts))


FN_TEX = {n: "\\" + n for n in ("sin", "cos", "tan", "cot", "sec", "csc", "arcsin", "arccos", "arctan", "sinh", "cosh", "tanh", "ln")}


def show(e):
    t = e["t"]
    if t == "val":
        return number(e["x"], e["dec"]), level(e["x"], e["dec"])
    if t == "num":
        return e["v"].replace(".", "{,}"), ATOM
    if t in ("sym", "var"):
        return e["n"], ATOM
    if t == "ans":
        return "\\mathrm{Ans}", ATOM
    if t == "const":
        return {"e": "e", "i": "i", "pi": "\\pi", "inf": "\\infty"}[e["n"]], ATOM
    if t == "mixed":
        return f"{e['w']}\\frac{{{e['n']}}}{{{e['d']}}}", FRAC
    if t == "add":
        return join([at_least(a, NEG) for a in e["a"]]), ADD
    if t == "perc":
        return f"{at_least(e['x'], ADD)}{'-' if e['minus'] else '+'}{at_least(e['p'], ATOM)}\\%", ADD
    if t == "mul":
        s = times([at_least(a, NEG if i == 0 else MUL) for i, a in enumerate(e["a"])])
        return s, NEG if s.startswith("-") else MUL
    if t == "neg" and tx(e["x"]).startswith("-"):
        return "-" + paren(tx(e["x"])), NEG
    if t == "neg":
        return f"-{at_least(e['x'], MUL)}", NEG
    if t in ("pct", "fact", "deg"):
        return at_least(e["x"], ATOM) + {"pct": "\\%", "fact": "!", "deg": "^{\\circ}"}[t], POW
    if t == "div":
        return f"\\frac{{{tx(e['n'])}}}{{{tx(e['d'])}}}", FRAC
    if t == "pow":
        if e["b"]["t"] == "fn" and e["b"]["n"] in FN_TEX and e["e"].get("x", e["e"].get("v")) in (2, 3, "2", "3"):
            return f"{FN_TEX[e['b']['n']]}^{{{tx(e['e'])}}}{paren(tx(e['b']['a'][0]))}", ATOM
        return f"{at_least(e['b'], ATOM)}^{{{tx(e['e'])}}}", POW
    if t == "root":
        n = tx(e["n"])
        return f"\\sqrt{'' if n == '2' else f'[{n}]'}{{{tx(e['x'])}}}", ATOM
    if t == "fn":
        a = [tx(x) for x in e["a"]]
        if e["n"] == "abs":
            return f"\\left|{a[0]}\\right|", ATOM
        if e["n"] == "log":
            return ("\\log" if len(a) == 1 or a[1] == "10" else f"\\log_{{{a[1]}}}") + paren(a[0]), ATOM
        return FN_TEX.get(e["n"], f"\\operatorname{{{e['n']}}}") + paren(";".join(a)), ATOM
    x = at_least(e["x"], MUL)
    if t == "diff":
        k = "" if e["k"] == 1 else f"^{{{e['k']}}}"
        at = f"\\,\\Big|_{{{e['v']}={tx(e['at'])}}}" if e.get("at") else ""
        return f"\\frac{{\\mathrm{{d}}{k}}}{{\\mathrm{{d}}{e['v']}{k}}}{paren(tx(e['x']))}{at}", MUL
    if t == "int":
        lim = f"_{{{tx(e['lo'])}}}^{{{tx(e['hi'])}}}" if "lo" in e else ""
        return f"\\int{lim} {x}\\,\\mathrm{{d}}{e['v']}", MUL
    if t == "lim":
        side = "" if e["dir"] == "both" else f"^{{{e['dir']}}}"
        return f"\\lim_{{{e['v']}\\to {tx(e['to'])}{side}}} {x}", MUL
    return f"\\{t}_{{{e['v']}={tx(e['lo'])}}}^{{{tx(e['hi'])}}} {x}", MUL


class B(Builder):
    """Der Builder des Rechenkerns, der auch schon gerechnete Teile versteht."""

    def on_val(self, e):
        return e["x"]

    def on_perc(self, e):
        p = self.build(e["p"]) / 100
        return self.build(e["x"]) * (1 - p if e["minus"] else 1 + p)


def close(x, y):
    if x == y:
        return True
    if any(v.has(sp.nan, sp.zoo, sp.oo) for v in (x, y)):
        return None
    x, y = complex(x.evalf(25)), complex(y.evalf(25))
    return None if x != x or y != y else abs(x - y) <= 1e-11 * max(1, abs(x), abs(y))


def same(a, b):
    """Gleicher Wert? Mit Buchstaben an mehreren Stellen verglichen, notfalls durch Umformen."""
    a, b = plain(sp.sympify(a)), plain(sp.sympify(b))
    if a == b:
        return True
    letters = sorted(a.free_symbols | b.free_symbols, key=str)
    if not letters:
        return bool(close(a, b))
    hits = 0
    for start in ("0.7131", "1.9173", "-1.3371", "2.6173", "0.2719"):
        at = {s: sp.Rational(start) + sp.Rational(i, 7) for i, s in enumerate(letters)}
        try:
            r = close(a.subs(at), b.subs(at))
        except (TypeError, ValueError, ZeroDivisionError):
            r = None
        if r is False:
            return False
        hits += bool(r)
    return hits >= 2 or sp.simplify(a - b) == 0


def frac(n, d):
    return f"\\frac{{{tx(n)}}}{{{tx(d)}}}"


def eq(*sides):
    return "=".join(tx(s) for s in sides)


# ---------------------------------------------------------------- Bausteine für Zahlen

def factor_tex(n):
    return " \\cdot ".join(latex(sp.Integer(p)) + (f"^{{{k}}}" if k > 1 else "") for p, k in sorted(sp.factorint(n).items())) or "1"


def prime_steps(n, p):
    rest, row = n, []
    for q, k in sorted(sp.factorint(n).items()):
        for _ in range(k):
            if rest == q:
                break
            row.append(q)
            p.step("Teile durch die kleinste Primzahl, die aufgeht: {q}.", f"{rest}:{q}={rest // q}", q=q)
            rest //= q
    if not row:
        p.step("Keine kleinere Primzahl teilt diese Zahl. Sie ist selbst eine Primzahl.", str(n))
        return
    p.step("{q} ist eine Primzahl, hier ist Schluss.", str(rest), q=rest)
    p.step("Schreibe alle Primzahlen als Produkt.", f"{n}={factor_tex(n)}")


def gcd_steps(a, b, p):
    a, b = sorted((abs(int(a)), abs(int(b))), reverse=True)
    if b == 0:
        p.step("Der ggT mit 0 ist die Zahl selbst.", f"\\operatorname{{ggT}}({a};0)={a}")
        return a
    while b:
        q, r = divmod(a, b)
        p.step("Teile die größere durch die kleinere Zahl und merke dir den Rest." if not p.steps else
               "Teile jetzt den Teiler durch den Rest.", f"{a}={q} \\cdot {b}+{r}")
        a, b = b, r
    p.step("Der Rest ist 0. Der letzte Teiler ist der ggT.", f"\\operatorname{{ggT}}={a}")
    return a


T("Teile jetzt den Teiler durch den Rest.")


def shorten(n, d, p):
    """Bruch n/d kürzen."""
    g = math.gcd(int(n), int(d))
    if g > 1:
        r = sp.Rational(n, d)
        sub = Path()
        if g not in (2, 3, 5, 10):
            gcd_steps(n, d, sub)
        p.step("Kürze Zähler und Nenner mit {g}.", eq(frac(n, d), f"\\frac{{{n}:{g}}}{{{d}:{g}}}", r), sub=sub, g=g)


def fraction_sum(xs, p):
    dens = [x.q for x in xs]
    h = int(sp.ilcm(*dens))
    if len(set(dens)) > 1:
        sub = Path()
        if len(set(dens) - {1}) > 1 and not all(sp.isprime(d) for d in set(dens) - {1}):
            sub.step("Zerlege die Nenner in Primzahlen.", ",\\quad ".join(f"{d}={factor_tex(d)}" for d in dict.fromkeys(dens) if d > 1 and not sp.isprime(d)))
            sub.step("Nimm jede Primzahl so oft, wie sie höchstens vorkommt.", f"{factor_tex(h)}={h}")
        if len(set(dens) - {1}) > 1:
            p.step("Suche den Hauptnenner. Das ist das kgV der Nenner.", f"\\operatorname{{kgV}}({';'.join(str(d) for d in dict.fromkeys(dens) if d > 1)})={h}", sub=sub)
        p.step("Erweitere jeden Bruch auf den Nenner {h}.", join([("-" if x < 0 else "") + frac(abs(x.p) * h // x.q, h) for x in xs]),
               *(eq(frac(x.p, x.q), f"\\frac{{{x.p} \\cdot {h // x.q}}}{{{x.q} \\cdot {h // x.q}}}", frac(x.p * h // x.q, h)) for x in xs if x.q not in (1, h)), h=h)
    tops = [x.p * h // x.q for x in xs]
    p.step("Zähle die Zähler zusammen. Der Nenner bleibt.", eq(frac(join([str(t) for t in tops]), h), frac(sum(tops), h)))
    shorten(sum(tops), h, p)


def fraction_product(xs, p):
    n, d = sp.prod([x.p for x in xs]), sp.prod([x.q for x in xs])
    top = " \\cdot ".join(str(x.p) if x.p > 0 or i == 0 else f"({x.p})" for i, x in enumerate(xs))
    p.step("Rechne Zähler mal Zähler und Nenner mal Nenner.", eq(frac(top, " \\cdot ".join(str(x.q) for x in xs if x.q > 1)), frac(n, d)))
    shorten(n, d, p)


def split_root(x, n):
    """x = a^n · rest mit möglichst großem a."""
    a = 1
    for q, k in sp.factorint(int(x)).items():
        a *= int(q) ** (k // n)
    return a, int(x) // a**n


def root_steps(x, n, p):
    a, rest = split_root(x, n)
    r = {"t": "root", "n": V(n)}
    whole = tx({**r, "x": V(x)})
    if n == 2:
        p.step("Suche die größte Quadratzahl, die in {x} steckt.", f"{x}={a**2} \\cdot {rest}", f"{a**2}={a}^{{2}}", x=x)
    else:
        p.step("Suche die größte Zahl hoch {n}, die in {x} steckt.", f"{x}={a**n} \\cdot {rest}", f"{a**n}={a}^{{{n}}}", x=x, n=n)
    p.step("Ziehe die Wurzel aus jedem Faktor einzeln.", eq(whole, f"{tx({**r, 'x': V(a**n)})} \\cdot {tx({**r, 'x': V(rest)})}"))
    p.step("Die erste Wurzel geht auf.", eq(whole, f"{a} {tx({**r, 'x': V(rest)})}"))


# ---------------------------------------------------------------- Zahlen und Terme

def terms_of(x):
    return x.as_ordered_terms() if x.is_Add else [x]


def is_calm(r, xs, form):
    """Ist beim Zusammenfügen nichts verschmolzen? Dann ist das kein Rechenschritt."""
    return r.func is form and sorted(map(str, r.args)) == sorted(map(str, xs))


class Reckoner:
    """Rechnet einen Formelbaum von innen nach außen aus. Eine Regel je Schritt, dann steht der ganze Ausdruck neu da."""

    def __init__(self, env, angle):
        self.env = env
        self.angle = angle
        self.b = B(env, angle)

    def run(self, tree, p):
        goal = self.b.build(tree)
        self.fill(tree, p)
        self.settle(tree)
        for _ in range(60):
            if tree["t"] == "val":
                return tree
            self.round(tree, p)
            self.settle(tree)
            if not same(self.b.build(tree), goal):
                raise lost()
        raise no_way()

    def fill(self, tree, p):
        """Gespeicherte Werte einsetzen."""
        hit = []

        def walk(e):
            for v in list(e.values()):
                for x in v if isinstance(v, list) else [v]:
                    if isinstance(x, dict):
                        walk(x)
            if e["t"] == "ans" or (e["t"] == "var" and e["n"] in self.env["vars"]):
                name = tx(e)
                stored = copy.deepcopy(self.env["ans"] if e["t"] == "ans" else self.env["vars"][e["n"]])
                value = self.b.build(e)
                hit.append(f"{name}={tx(stored)}")
                e.clear()
                e.update(V(value, stored["t"] == "num" and "." in stored["v"]))
        walk(tree)
        if hit:
            p.step("Setze die gespeicherten Werte ein.", tx(tree), *dict.fromkeys(hit))

    def settle(self, tree):
        for e, _ in list(nodes(tree)):
            if e["t"] == "mul" and e.get("of"):
                base, rate = e["a"]
                minus = rate["a"][1]["t"] == "neg"
                pct = rate["a"][1]["x"] if minus else rate["a"][1]
                new = {"t": "perc", "x": base, "p": pct["x"], "minus": minus}
                e.clear()
                e.update(new)
                self.settle(e)
            elif e["t"] in ("num", "sym", "var", "const"):
                new = V(self.b.build(e), e["t"] == "num" and "." in e["v"])
                e.clear()
                e.update(new)
            elif e["t"] == "fn" and e["n"] in ("ausmult", "faktor", "vereinfachen") and e["a"][0]["t"] != "val":
                # Sonst wird aus 3(x+2) schon beim Lesen 3x+6.
                with distribute(False):
                    e["a"] = [V(self.b.build(e["a"][0]))]
            elif e["t"] not in CALCULUS + ("val",) and all(k["t"] == "val" for k in kids(e)):
                rule, new, *_ = self.reduce(e)
                if rule is None:
                    e.clear()
                    e.update(new)

    def round(self, tree, p):
        ready = [(e, up) for e, up in nodes(tree) if e["t"] != "val" and all(k["t"] == "val" for k in kids(e))]
        if not ready:
            raise no_way()
        rule = None
        lines, sub = [], Path()
        for e, up in ready:
            r, new, line, more = self.reduce(e)
            if r is None:
                continue
            r = self.inside(r, e, up)
            if rule not in (None, r) or (rule and more and more.steps):
                continue
            rule = r
            if e is tree and more and more.steps:
                p.steps += more.steps
                e.clear()
                e.update(new)
                return
            lines.append(line or f"{tx(e)}={tx(new)}")
            if more:
                sub.steps += more.steps
            e.clear()
            e.update(new)
            if more and more.steps:
                break
        if tree["t"] == "val" and len(lines) == 1 and len(ready) == 1 and ready[0][0] is tree:
            p.step(rule, lines[0], sub=sub)
        else:
            p.step(rule, tx(tree), *lines, sub=sub)

    @staticmethod
    def inside(rule, e, up):
        if e["t"] != "add" or up is None or rule != RECHNE:
            return rule
        if up["t"] == "div":
            return T("Rechne erst Zähler und Nenner für sich aus.")
        if up["t"] in ("mul", "neg", "pow", "fact", "pct"):
            return T("Rechne zuerst die Klammer aus.")
        return T("Rechne zuerst das Innere aus.") if up["t"] in ("fn", "root") else rule

    def reduce(self, e):
        if e["t"] in CALCULUS:
            p = Path()
            new = V(calculus(copy.deepcopy(e), self.env, self.angle, p))
            return T("Rechne diesen Teil für sich aus."), new, None, p
        ks = kids(e)
        if e["t"] == "mixed":
            w, n, d = int(e["w"]), int(e["n"]), int(e["d"])
            return T("Wandle die gemischte Zahl in einen Bruch um."), V(sp.Rational(w * d + n, d)), eq(e, f"\\frac{{{w} \\cdot {d}+{n}}}{{{d}}}", frac(w * d + n, d)), None
        return getattr(self, "do_" + e["t"])(e, ks, [k["x"] for k in ks], any(k["dec"] for k in ks))

    def as_fractions(self, e, ks):
        """Dezimalzahlen neben Brüchen werden selbst zu Brüchen."""
        new = copy.deepcopy(e)
        for k in kids(new):
            k["dec"] = False
        return T("Schreibe die Dezimalzahlen als Brüche."), new, ",\\quad ".join(eq(k, k["x"]) for k in ks if k["dec"] and not k["x"].is_Integer), None

    def do_add(self, e, ks, xs, dec):
        r = sp.Add(*xs)
        if all(x.is_Rational for x in xs):
            broken = any(not x.is_Integer and not k["dec"] for x, k in zip(xs, ks))
            if broken and any(k["dec"] and not k["x"].is_Integer for k in ks):
                return self.as_fractions(e, ks)
            if not broken:
                return RECHNE, V(r, dec), None, None
            p = Path()
            fraction_sum(xs, p)
            return T("Zähle die Brüche zusammen."), V(r), None, p
        if is_calm(r, xs, sp.Add):
            return None, V(r, False)
        return T("Fasse gleichartige Teile zusammen."), V(r, dec), None, None

    def do_mul(self, e, ks, xs, dec):
        if any(x == 0 for x in xs):
            return T("Mit 0 malgenommen ergibt immer 0."), V(0), None, None
        r = sp.Mul(*xs)
        if all(x.is_Rational for x in xs):
            broken = any(not x.is_Integer and not k["dec"] for x, k in zip(xs, ks))
            if broken and any(k["dec"] and not k["x"].is_Integer for k in ks):
                return self.as_fractions(e, ks)
            if not broken:
                return T("Punkt vor Strich: Rechne die Malaufgaben aus."), V(r, dec), None, None
            p = Path()
            fraction_product(xs, p)
            return T("Multipliziere die Brüche."), V(r), None, p
        if not r.free_symbols and any(x.is_Add for x in xs):
            r = sp.expand(r)
            line = None
            if len(xs) == 2:
                parts = [times([at_least(a, MUL if i or j else NEG), at_least(b, MUL)]) for i, a in enumerate(terms_of(xs[0])) for j, b in enumerate(terms_of(xs[1]))]
                line = eq(e, join(parts), r)
            return T("Multipliziere die Klammern aus. Dabei ist i² gleich −1.") if any(x.has(sp.I) for x in xs) else T("Multipliziere die Klammern aus."), V(r), line, None
        if is_calm(r, xs, sp.Mul):
            return None, V(r)
        roots = [x for x in xs if x.is_Pow and x.exp == HALF and x.base.is_Integer]
        if len(roots) > 1 and len(roots) == len(xs):
            n = sp.prod([x.base for x in roots])
            inner = " \\cdot ".join(latex(x.base) for x in roots)
            return T("Wurzeln malnehmen: Schreibe alles unter eine Wurzel."), {"t": "root", "x": V(n), "n": V(2)}, eq(e, f"\\sqrt{{{inner}}}", f"\\sqrt{{{n}}}"), None
        return T("Multipliziere und fasse gleiche Faktoren zusammen."), V(r), None, None

    def do_neg(self, e, ks, xs, dec):
        return None, V(-xs[0], dec)

    def do_deg(self, e, ks, xs, dec):
        r = self.b.build(e)
        return (None, V(r, dec)) if self.angle == "deg" else (T("Rechne die Grad um: 180° sind π."), V(r), None, None)

    def do_pct(self, e, ks, xs, dec):
        x = xs[0]
        return T("Prozent heißt geteilt durch 100."), V(x / 100, x.is_Rational), eq(e, frac(ks[0], 100), V(x / 100, x.is_Rational)), None

    def do_perc(self, e, ks, xs, dec):
        base, rate = xs
        part = V(base * rate / 100, True)
        new = {"t": "add", "a": [ks[0], {"t": "neg", "x": part} if e["minus"] else part]}
        line = eq(times([at_least(ks[0], MUL), frac(ks[1], 100)]), part)
        return T("Rechne den Prozentwert aus. Gemeint sind Prozent von der Zahl davor."), new, line, None

    def do_div(self, e, ks, xs, dec):
        n, d = xs
        r = self.b.build(e)
        if n.is_Rational and d.is_Rational:
            if n.is_Integer and d.is_Integer:
                g = math.gcd(int(n), int(d))
                if r.is_Integer:
                    return (None, V(r)) if d == 1 else (T("Teile."), V(r), None, None)
                if g == 1:
                    return None, V(r)
                p = Path()
                shorten(n, d, p)
                return T("Kürze den Bruch."), V(r), eq(e, f"\\frac{{{n}:{g}}}{{{d}:{g}}}", r), p
            if all(k["dec"] or k["x"].is_Integer for k in ks):
                if short_decimal(r):
                    return T("Teile."), V(r, True), None, None
                f = 10 ** max(len(number(x, True).split("{,}")[-1]) if not x.is_Integer else 0 for x in xs)
                return T("Verschiebe das Komma in Zähler und Nenner, bis beide ganz sind."), {"t": "div", "n": V(n * f), "d": V(d * f)}, eq(e, frac(n * f, d * f)), None
            if dec:
                return self.as_fractions(e, ks)
            flip = 1 / d
            return T("Durch einen Bruch teilen heißt: mit dem Kehrwert malnehmen."), {"t": "mul", "a": [V(n), V(flip)]}, None, None
        if not r.free_symbols and not d.is_Rational:
            k = sp.conjugate(d) if d.has(sp.I) else sp.radsimp(1 / d) * d
            clean = tidy(r)
            top = sp.fraction(sp.radsimp(1 / d))[0]
            if d.has(sp.I) and d.is_Add:
                return T("Erweitere so, dass das i im Nenner verschwindet."), V(clean), eq(e, frac(times([at_least(n, MUL), paren(latex(k))]), times([paren(latex(d)), paren(latex(k))])), clean), None
            if sp.fraction(clean)[1].is_Rational and not d.has(sp.I, sp.log, sp.pi, sp.E) and top != 1:
                k = top.as_coeff_Mul()[1]
                line = eq(e, frac(times([at_least(n, MUL), at_least(k, MUL)]) if n != 1 else k, times([at_least(d, MUL), at_least(k, MUL)])), clean)
                return T("Mache den Nenner wurzelfrei: Erweitere passend."), V(clean), line, None
        if n.is_Add or sp.fraction(r) == (n, d) or n == 1 or not sp.gcd(*sp.fraction(r)).free_symbols and is_calm(r, [n, 1 / d], sp.Mul):
            return None, V(r)
        return T("Kürze gemeinsame Faktoren."), V(r), None, None

    def do_pow(self, e, ks, xs, dec):
        b, x = xs
        if b.is_Integer and x.is_Integer and abs(b) > 1 and abs(x) * math.log10(abs(int(b))) > 60:
            raise no_way()
        r = power(b, x)
        if b == 0 and x == 0:
            raise CalcError("noform", "0 hoch 0 ist eine Festlegung und lässt sich nicht herleiten.")
        if b == sp.E and not x.has(sp.log) and r == sp.exp(x, evaluate=False) and x != 0:
            return None, V(r)
        if x == 1:
            return None, V(r, dec)
        if b.free_symbols and x.is_Integer and not b.is_Pow:
            return None, V(r)
        if x == 0:
            return T("Jede Zahl hoch 0 ergibt 1."), V(1), None, None
        if x.is_Integer and x < 0:
            new = {"t": "pow", "b": V(1 / b), "e": V(-x)} if b.is_Rational and not b.is_Integer and not dec else {"t": "div", "n": V(1), "d": {"t": "pow", "b": ks[0], "e": V(-x)}}
            if b in (sp.E, sp.pi) or b.free_symbols:
                return None, V(r)
            return T("Ein Minus in der Hochzahl bedeutet: Nimm den Kehrwert."), new, None, None
        if x.is_Integer and b.is_Rational:
            line = eq(e, " \\cdot ".join([at_least(ks[0], FRAC)] * int(x)), V(r, dec)) if x <= 5 else None
            return T("Rechne die Potenzen aus."), V(r, dec), line, None
        if x.is_Rational and not x.is_Integer and b.is_Rational:
            root = {"t": "root", "x": ks[0], "n": V(x.q)}
            return T("Ein Bruch in der Hochzahl bedeutet eine Wurzel."), root if x.p == 1 else {"t": "pow", "b": root, "e": V(x.p)}, None, None
        if x.is_Integer:
            r = sp.expand(r)
            if is_calm(r, [b, x], sp.Pow):
                return None, V(r)
            if b.is_Add and len(b.args) == 2 and x == 2:
                u, w = b.as_ordered_terms()
                line = eq(e, join([at_least(u, ATOM) + "^{2}", tx(2 * u * w), at_least(w, ATOM) + "^{2}"]), r)
                return T("Nutze die binomische Formel."), V(r), line, None
            return T("Rechne die Potenzen aus."), V(r), None, None
        if r.is_Pow and r.args == (b, x) or isinstance(r, sp.exp) and b == sp.E and r.exp == x:
            return None, V(r)
        if b == sp.E and x.has(sp.log):
            return T("e hoch und ln heben sich auf."), V(r), None, None
        return T("Rechne die Potenzen aus."), V(r), None, None

    def do_root(self, e, ks, xs, dec):
        n, x = xs
        r = self.b.build(e)
        if not (n.is_Integer and n >= 2):
            return T("Eine Wurzel ist eine Potenz mit einem Bruch als Hochzahl."), {"t": "pow", "b": ks[1], "e": V(1 / n)}, None, None
        if x.is_Rational:
            if x.is_Integer and x < 0:
                pos = {"t": "root", "x": V(-x), "n": ks[0]}
                if n == 2:
                    return T("Die Wurzel aus −1 ist i."), {"t": "mul", "a": [pos, V(sp.I)]} if x != -1 else V(sp.I), None, None
                if n % 2:
                    return T("Bei einer ungeraden Wurzel darf man das Minus herausziehen."), {"t": "neg", "x": pos}, None, None
                raise no_way()
            if x.is_Integer and r.is_Integer:
                return T("Ziehe die Wurzel."), V(r), None if x in (0, 1) else eq(e, f"\\sqrt{'' if n == 2 else f'[{n}]'}{{{r}^{{{n}}}}}", r), None
            if x.is_Integer:
                if split_root(x, int(n))[0] == 1:
                    return None, V(r)
                p = Path()
                root_steps(int(x), int(n), p)
                return T("Ziehe die Wurzel teilweise."), V(r), None, p
            if dec and r.is_Rational:
                return T("Ziehe die Wurzel."), V(r, True), None, None
            if dec:
                return self.as_fractions(e, ks)
            return T("Ziehe die Wurzel aus Zähler und Nenner einzeln."), {"t": "div", "n": {"t": "root", "x": V(x.p), "n": ks[0]}, "d": {"t": "root", "x": V(x.q), "n": ks[0]}}, None, None
        if isinstance(r, sp.Abs) or x.is_Pow and not (r.is_Pow and r.base == x):
            return T("Wurzel und Hochzahl heben sich auf."), V(r), None, None
        return None, V(r)

    def do_fact(self, e, ks, xs, dec):
        n = xs[0]
        r = self.b.build(e)
        if not n.is_Integer:
            return None, V(r)
        if n > 60:
            raise no_way()
        if n < 2:
            return T("0! und 1! sind 1."), V(1), None, None
        row = [str(k) for k in range(1, int(n) + 1)] if n <= 10 else ["1", "2", "3", "\\ldots", str(n)]
        return T("Fakultät heißt: Nimm alle ganzen Zahlen von 1 bis dahin mal."), V(r), eq(e, " \\cdot ".join(row), r), None

    def do_fn(self, e, ks, xs, dec):
        name, x = e["n"], xs[0] if xs else None
        if name == "zufall":
            raise CalcError("noform", "Eine Zufallszahl hat keinen Lösungsweg.")
        r = self.b.build(e)
        p = Path()
        if name in ("ggT", "kgV") and all(v.is_Integer for v in xs):
            acc = xs[0]
            for y in xs[1:]:
                g = gcd_steps(acc, y, p) if name == "ggT" or acc * y else 0
                if name == "kgV":
                    m = sp.ilcm(acc, y)
                    p.step("Das kgV ist das Produkt geteilt durch den ggT.", eq(f"\\operatorname{{kgV}}({acc};{y})", f"\\frac{{{acc} \\cdot {y}}}{{{g}}}", m) if g else "0")
                    acc = m
                else:
                    acc = sp.Integer(g)
            return GCD_RULE[name], V(r), None, p
        if name == "faktor":
            if x.is_Integer and abs(x) > 1:
                prime_steps(abs(int(x)), p)
                return T("Zerlege in Primzahlen."), V(x), f"{x}={'-' if x < 0 else ''}{factor_tex(abs(int(x)))}", p
            r = factor_steps(x, p)
            return T("Zerlege in Faktoren."), V(r), None, p
        if name == "ausmult":
            r = expand_steps(x, p)
            return T("Multipliziere die Klammern aus."), V(r), None, p
        if name == "vereinfachen":
            r = simplify_steps(x, p)
            return T("Vereinfache."), V(r), None, p
        if name == "istprim" and x.is_Integer:
            low = next((q for q in sp.primerange(2, math.isqrt(abs(int(x))) + 1) if x % q == 0), None) if x > 1 and x < 10**12 else 0
            if low == 0:
                raise no_way()
            if low:
                return T("Ein kleinerer Teiler ist gefunden, also keine Primzahl. Das Ergebnis ist 0."), V(0), f"{x}={low} \\cdot {x // low}", None
            return T("Keine Primzahl bis zur Wurzel teilt die Zahl, also ist sie eine Primzahl. Das Ergebnis ist 1."), V(1), f"\\sqrt{{{x}}}\\approx {latex(sp.Integer(math.isqrt(int(x))))}", None
        if name == "abs" and r != sp.Abs(x, evaluate=False):
            return T("Der Betrag lässt ein Minus einfach weg."), V(r, dec), None, None
        if name == "mod" and all(v.is_Integer for v in xs):
            q = (x - r) / xs[1]
            return T("Teile und behalte nur den Rest."), V(r), f"{x}={at_least(q, MUL)} \\cdot {at_least(xs[1], MUL)}+{r}", None
        if name == "nCr" and all(v.is_Integer and 0 <= v <= 200 for v in xs) and xs[1] <= x:
            k = xs[1]
            if k in (0, x):
                return T("Dafür gibt es genau eine Möglichkeit."), V(1), None, None
            top = " \\cdot ".join(str(x - i) for i in range(int(min(k, x - k))))
            bottom = " \\cdot ".join(str(i + 1) for i in range(int(min(k, x - k))))
            return T("Setze in die Formel ein und kürze: n! geteilt durch k! und (n−k)!."), V(r), eq(e, f"\\frac{{{x}!}}{{{k}! \\cdot {x - k}!}}", f"\\frac{{{top}}}{{{bottom}}}", r), None
        if name == "nPr" and all(v.is_Integer and 0 <= v <= 200 for v in xs) and xs[1] <= x and xs[1] > 0:
            return T("Nimm von oben so viele Zahlen mal, wie gezogen werden."), V(r), eq(e, " \\cdot ".join(str(x - i) for i in range(int(xs[1]))), r), None
        if name in ("ln", "log") and not x.free_symbols:
            base = sp.E if name == "ln" else xs[1] if len(xs) > 1 else sp.Integer(10)
            if r.is_Rational:
                return LOG_RULE, V(r), eq(f"{at_least(base, ATOM)}^{{{tx(r)}}}", ks[0]) + "\\;\\Rightarrow\\;" + eq(e, r), None
            if name == "ln" and r == sp.log(x, evaluate=False):
                return None, V(r)
            return (T("Wechsle zum natürlichen Logarithmus."), V(r), None, None) if name == "log" else (T("Nutze die Regeln für Logarithmen."), V(r), None, None)
        if name in ("sin", "cos", "tan", "cot", "sec", "csc", "arcsin", "arccos", "arctan"):
            if r.has(getattr(sp, name if not name.startswith("arc") else "a" + name[3:])):
                return None, V(r)
            line = ""
            if self.angle != "rad" and not name.startswith("arc"):
                unit = "^{\\circ}" if self.angle == "deg" else "\\,\\mathrm{gon}"
                line = f"{tx(ks[0])}{unit}={latex(x * self.b.turn)}\\;\\Rightarrow\\;"
            return T("Diesen Wert kennt man vom Einheitskreis."), V(r), line + eq(e, r), None
        if name in ("abrunden", "aufrunden", "ganz", "runden") and r.is_number:
            return T("Runde."), V(r, True), eq(e, V(r, True)), None
        if name in ("min", "max", "sgn", "Re", "Im", "konj", "Arg") and not x.free_symbols:
            return {"min": T("Nimm den kleinsten Wert."), "max": T("Nimm den größten Wert."), "sgn": T("Das Vorzeichen: 1 für plus, −1 für minus, 0 für null."), "Re": T("Der Realteil ist der Teil ohne i."),
                    "Im": T("Der Imaginärteil ist die Zahl vor dem i."), "konj": T("Drehe das Vorzeichen vor dem i um."), "Arg": T("Lies den Winkel in der Zahlenebene ab.")}[name], V(r), None, None
        if r.is_Rational or r.free_symbols and name in ("abs", "ln", "log") and latex(r) != tx(e) and not r.func == sp.log:
            return T("Setze den Wert in die Funktion ein."), V(r), None, None
        return None, V(r)


RECHNE = T("Rechne Plus und Minus aus.")
LOG_RULE = T("Welche Hochzahl macht aus der Basis die Zahl im Logarithmus?")
GCD_RULE = {"ggT": T("Bestimme den ggT durch fortgesetztes Teilen."), "kgV": T("Bestimme das kgV über den ggT.")}


# ---------------------------------------------------------------- Terme umformen

def tree(x):
    """SymPy-Ausdruck als Formelbaum."""
    if x.is_Add:
        return {"t": "add", "a": [tree(a) for a in x.as_ordered_terms()]}
    if x.could_extract_minus_sign() and (x.is_Mul or x.is_Number):
        return {"t": "neg", "x": tree(-x)}
    if x.is_Mul or (x.is_Pow and x.exp.could_extract_minus_sign() and x.base != sp.E):
        n, d = sp.fraction(x)
        if d != 1:
            return {"t": "div", "n": tree(n), "d": tree(d)}
        return {"t": "mul", "a": [tree(a) for a in x.as_ordered_factors()]}
    if isinstance(x, sp.exp) or (x.is_Pow and x.base == sp.E):
        return {"t": "pow", "b": V(sp.E), "e": tree(x.exp)}
    if x.is_Pow:
        return {"t": "root", "x": tree(x.base), "n": V(2)} if x.exp == HALF else {"t": "pow", "b": tree(x.base), "e": tree(x.exp)}
    if isinstance(x, sp.log):
        return fn("ln", tree(x.args[0]))
    if isinstance(x, sp.Abs):
        return fn("abs", tree(x.args[0]))
    name = {"asin": "arcsin", "acos": "arccos", "atan": "arctan"}.get(x.func.__name__, x.func.__name__)
    return fn(name, tree(x.args[0])) if name in FN_TEX and name != "ln" else V(x)


def unroll(t):
    """Zahl davor und die einzelnen Faktoren, Potenzen von Klammern ausgeschrieben."""
    c, rest = t.as_coeff_Mul()
    out = []
    for f in sp.Mul.make_args(rest):
        if f.is_Pow and f.base.is_Add and f.exp.is_Integer and 1 < f.exp <= 8:
            out += [f.base] * int(f.exp)
        elif f != 1:
            out.append(f)
    return c, out


def expand_steps(x, p):
    goal = sp.expand(x)
    if goal == x:
        raise nothing()
    done = []
    for t in sp.Add.make_args(x):
        c, fs = unroll(t)
        sums = [f for f in fs if f.is_Add]
        if not sums:
            done.append(t)
            continue
        acc = c * sp.Mul(*[f for f in fs if not f.is_Add])
        first = True
        while sums:
            f = sums.pop(0)
            if first and sums and len(f.args) == 2:
                g = sums[0]
                a, b = f.as_ordered_terms()
                if g == f:
                    sums.pop(0)
                    lead, last = latex(abs_free(a)), latex(abs_free(b))
                    sign = "-" if b.could_extract_minus_sign() else "+"
                    p.step("Nutze die binomische Formel (a+b)² = a²+2ab+b²." if sign == "+" else "Nutze die binomische Formel (a−b)² = a²−2ab+b².",
                           eq(f"{at_least(f, ATOM)}^{{2}}", f"{at_least(abs_free(a), ATOM)}^{{2}}{sign}2 \\cdot {at_least(abs_free(a), MUL)} \\cdot {at_least(abs_free(b), MUL)}+{at_least(abs_free(b), ATOM)}^{{2}}", sp.expand(f**2)), f"a={lead},\\quad b={last}")
                    f = sp.expand(f**2)
                elif set(g.args) == {a, -b}:
                    sums.pop(0)
                    p.step("Nutze die binomische Formel (a+b)(a−b) = a²−b².", eq(times([at_least(f, MUL), at_least(g, MUL)]), join([at_least(a, ATOM) + "^{2}", f"-{at_least(abs_free(b), ATOM)}^{{2}}"]), sp.expand(f * g)))
                    f = sp.expand(f * g)
            first = False
            if acc == 1:
                acc = f
                continue
            r = sp.expand(acc * f)
            parts = [times([at_least(a, NEG if i == 0 and j == 0 else MUL), at_least(b, MUL)]) for i, a in enumerate(sp.Add.make_args(acc) if not acc.is_Add else acc.as_ordered_terms()) for j, b in enumerate(f.as_ordered_terms())]
            p.step("Nimm jeden Summanden der einen Klammer mit jedem der anderen mal.", eq(times([at_least(acc, MUL), at_least(f, MUL)]), join(parts)))
            p.step("Fasse gleichartige Teile zusammen.", eq(times([at_least(acc, MUL), at_least(f, MUL)]), r))
            acc = r
        done.append(acc)
    if len(done) > 1:
        p.step("Fasse alles zusammen.", eq(join([tx(d) for d in done]), goal))
    if not same(sp.Add(*done), goal):
        raise lost()
    return goal


T("Nutze die binomische Formel (a−b)² = a²−2ab+b².")


def abs_free(x):
    return -x if x.could_extract_minus_sign() else x


def divide_steps(P, r, v, p):
    """Polynomdivision durch (x − r)."""
    D = sp.Poly(v - r, v)
    Q, R = sp.div(P, D)
    sub, rest = Path(), P
    for (k,), c in Q.terms():
        part = c * v**k
        minus = sp.Poly(part * D.as_expr(), v)
        new = rest - minus
        sub.step("Teile das höchste Glied und ziehe das Vielfache ab.", eq(frac(rest.LC() * v ** rest.degree(), v), part),
                 f"{paren(tx(rest.as_expr()))}-{paren(tx(minus.as_expr()))}={tx(new.as_expr())}")
        rest = new
    if not R.is_zero:
        raise lost()
    p.step("Teile durch {d} (Polynomdivision).", f"{paren(tx(P.as_expr()))}:{paren(tx(D.as_expr()))}={tx(Q.as_expr())}", sub=sub, d=D.as_expr())
    return Q


def rational_root(P):
    """Kleinste Nullstelle, die man durch Probieren der Teiler findet."""
    roots = [r for r in sp.roots(sp.Poly(P, *P.gens, domain="QQ")) if r.is_Rational] if P.degree() <= 8 else []
    return min(roots, key=lambda r: (int(r.q), int(abs(r.p)), int(r.p) < 0), default=None)


def value_tex(P, r):
    """Einsetzen von r in das Polynom, ausgeschrieben."""
    parts = []
    for (k,), c in P.terms():
        power_ = f"{at_least(r, ATOM)}{'' if k == 1 else f'^{{{k}}}'}"
        parts.append(tx(c) if k == 0 else power_ if c == 1 else f"-{power_}" if c == -1 else f"{tx(c)} \\cdot {power_}")
    return join(parts)


def factor_steps(x, p):
    top, bottom = sp.fraction(sp.together(x))
    letters = sorted(x.free_symbols, key=str)
    goal = sp.factor(x)
    if bottom != 1 or not letters or not top.is_polynomial(*letters):
        raise no_way()
    if goal == x:
        raise nothing()
    c, fs = sp.factor_list(x)
    common = sp.gcd_terms(sp.expand(x))
    inner = [f for f in sp.Mul.make_args(common) if f.is_Add]
    done, rest = sp.Integer(1), sp.expand(x)
    if len(inner) == 1 and sp.expand(common / inner[0]) != 1:
        done, rest = sp.simplify(common / inner[0]), inner[0]
        p.step("Klammere {g} aus.", eq(sp.expand(x), times([at_least(done, NEG), at_least(rest, MUL)])), g=done)
    whole = lambda *f: times([at_least(g, NEG if i == 0 else MUL) for i, g in enumerate([g for g in f if g != 1])]) or "1"
    while True:
        letters = sorted(rest.free_symbols, key=str)
        if len(rest.args) == 3 or len(rest.args) == 2:
            square = binomial(rest)
            if square:
                rule, new = square
                p.step(rule, eq(rest, new))
                done, rest = done * new, sp.Integer(1)
                break
        if len(letters) != 1:
            if sp.factor(rest) == rest:
                break
            raise no_way()
        v, P = letters[0], sp.Poly(rest, letters[0])
        if P.degree() < 2 or len(sp.factor_list(rest)[1]) == 1 and sp.factor_list(rest)[1][0][1] == 1:
            break
        r = rational_root(P)
        if r is None:
            raise no_way()
        if P.degree() == 2:
            a, b, c = P.all_coeffs()
            r1, r2 = (sorted(sp.roots(P), key=lambda r: r) * 2)[:2]
            if a == 1 and r1.is_Integer and r2.is_Integer:
                p.step("Suche zwei Zahlen mit Summe {s} und Produkt {q}.", f"{at_least(-r1, NEG)}+{at_least(-r2, MUL)}={tx(b)},\\quad {at_least(-r1, MUL)} \\cdot {at_least(-r2, MUL)}={tx(c)}", s=b, q=c)
            else:
                p.step("Bestimme die Nullstellen.", f"{v}_{{1}}={tx(r1)},\\quad {v}_{{2}}={tx(r2)}")
            new = sp.factor(rest)
            p.step("Schreibe als Produkt.", eq(rest, new))
            done, rest = done * new, sp.Integer(1)
            break
        p.step("Probiere die Teiler von {c}: {v} = {r} ist eine Nullstelle.", f"{value_tex(P, r)}=0", c=abs(P.nth(0)), v=v, r=r)
        Q = divide_steps(P, r, v, p)
        done, rest = done * (v - r), Q.as_expr()
    if not same(done * rest, x):
        raise lost()
    if not ends_with(p, latex(goal)):
        p.step("Schreibe alles als Produkt.", eq(x, goal))
    return goal


def binomial(x):
    f = sp.factor(x)
    if len(x.args) == 2 and f.is_Mul and len(f.args) == 2 and all(g.is_Add and len(g.args) == 2 for g in f.args):
        a, b = f.args[0].args
        if set(f.args[1].args) in ({a, -b}, {-a, b}):
            return T("Nutze die binomische Formel rückwärts: a²−b² = (a+b)(a−b)."), f
    if len(x.args) == 3 and f.is_Pow and f.exp == 2:
        return T("Nutze die binomische Formel rückwärts: Das ist ein ganzes Quadrat."), f
    return None


def simplify_steps(x, p):
    goal = sp.simplify(x)
    if goal == x:
        raise nothing()
    n, d = sp.fraction(sp.together(x))
    letters = sorted(x.free_symbols, key=str)
    if not letters or not (n.is_polynomial(*letters) and d.is_polynomial(*letters)):
        raise no_way()
    if x.is_Add and d != 1:
        p.step("Bringe alles auf einen Bruchstrich.", eq(x, sp.together(x)))
    if d == 1:
        r = sp.expand(x)
        p.step("Multipliziere aus und fasse zusammen.", eq(x, r))
    else:
        r = cancel_steps(n, d, p)
    if latex(r) != latex(goal):
        p.step("Schreibe das Ergebnis kürzer.", eq(r, goal))
    return goal


def cancel_steps(n, d, p):
    g = sp.gcd(n, d)
    fn_, fd = sp.factor(n), sp.factor(d)
    if g.is_number and g == 1:
        return n / d
    if (fn_, fd) != (n, d):
        p.step("Zerlege Zähler und Nenner in Faktoren.", eq(frac(n, d), frac(fn_, fd)))
    r = sp.factor(sp.cancel(n / d))
    p.step("Kürze den gemeinsamen Faktor {g}.", eq(frac(fn_, fd), r), g=sp.factor(g))
    return r


# ---------------------------------------------------------------- Ableiten

OUTER = {
    "sin": lambda u: fn("cos", u), "cos": lambda u: {"t": "neg", "x": fn("sin", u)},
    "tan": lambda u: {"t": "div", "n": V(1), "d": {"t": "pow", "b": fn("cos", u), "e": V(2)}},
    "ln": lambda u: {"t": "div", "n": V(1), "d": u},
    "log": lambda u, b=None: {"t": "div", "n": V(1), "d": {"t": "mul", "a": [u, fn("ln", b or V(10))]}},
    "arcsin": lambda u: {"t": "div", "n": V(1), "d": {"t": "root", "n": V(2), "x": {"t": "add", "a": [V(1), {"t": "neg", "x": {"t": "pow", "b": u, "e": V(2)}}]}}},
    "arccos": lambda u: {"t": "neg", "x": OUTER["arcsin"](u)},
    "arctan": lambda u: {"t": "div", "n": V(1), "d": {"t": "add", "a": [{"t": "pow", "b": u, "e": V(2)}, V(1)]}},
    "sinh": lambda u: fn("cosh", u), "cosh": lambda u: fn("sinh", u),
}
RULES = {
    "const": T("Eine feste Zahl verschwindet beim Ableiten."), "power": T("Potenzregel: Die Hochzahl kommt nach vorn und wird um 1 kleiner."),
    "factor": T("Faktorregel: Der Vorfaktor bleibt stehen."), "table": T("Das ist eine bekannte Ableitung."),
    "root": T("Schreibe die Wurzel als Hochzahl 1/2 und nutze die Potenzregel."), "expo": T("Eine Exponentialfunktion bleibt erhalten, dazu kommt ln der Basis."), "e": T("e hoch x bleibt beim Ableiten gleich."),
}


class Differ:
    def __init__(self, env, v):
        self.b = B(env, "rad")
        self.v = v

    def free(self, e):
        return self.v not in self.b.build(e).free_symbols

    def simple(self, e):
        """Regel, falls diese Ableitung in einem Schritt geht."""
        t, v = e["t"], self.v
        if self.free(e):
            return "const"
        is_v = lambda k: self.b.build(k) == v and k["t"] != "div"
        if is_v(e):
            return "power"
        if t == "pow" and is_v(e["b"]) and self.free(e["e"]):
            return "power"
        if t == "pow" and is_v(e["e"]) and self.free(e["b"]):
            return "e" if self.b.build(e["b"]) == sp.E else "expo"
        if t == "root" and is_v(e["x"]) and self.free(e["n"]):
            return "root"
        if t == "fn" and is_v(e["a"][0]) and e["n"] in OUTER and all(self.free(a) for a in e["a"][1:]):
            return "table"
        inner = None
        if t == "neg":
            inner = [e["x"]]
        elif t == "mul":
            inner = [a for a in e["a"] if not self.free(a)]
        elif t == "div" and self.free(e["d"]):
            inner = [e["n"]]
        elif t == "div" and self.free(e["n"]):
            return "power" if self.simple(e["d"]) in ("power", "root") else None
        if inner and len(inner) == 1 and self.simple(inner[0]):
            return self.simple(inner[0]) if self.simple(inner[0]) != "const" else None
        return None

    def run(self, e, p):
        """Ableitung als Formelbaum; schreibt die Schritte in p."""
        r = self.rule(e, p)
        if not same(self.b.build(r), sp.diff(self.b.build(e), self.v)):
            raise lost()
        return r

    def line(self, e, r):
        return f"{paren(tx(e))}'={tx(r)}"

    def small(self, e):
        return V(sp.diff(self.b.build(e), self.v))

    def part(self, name, e, p):
        """Teilstück ableiten: ein Schritt, bei Bedarf mit Unterschritten."""
        sub = Path()
        r = self.run(e, sub)
        flat = self.simple(e) or not self.b.build(r).has(self.v)
        p.step("Leite {u} ab.", f"{name}'={tx(r)}", sub=None if flat else sub, u=name)
        return r

    def rule(self, e, p):
        t = e["t"]
        kind = self.simple(e)
        if kind:
            r = self.small(e)
            p.step(RULES[kind], self.line(e, r), eq(e, tree_power(self.b.build(e))) if kind == "root" or kind == "power" and t == "div" and not self.free(e["d"]) else "")
            return r
        if t == "neg":
            r = self.run(e["x"], p)
            return {"t": "neg", "x": r}
        if t == "add":
            out, lines, sub = [], [], Path()
            for a in e["a"]:
                more = Path()
                r = self.run(a, more)
                lines.append(self.line(a, r))
                if not self.simple(a):
                    sub.steps += more.steps
                if self.b.build(r) != 0:
                    out.append(r)
            new = out[0] if len(out) == 1 else {"t": "add", "a": out} if out else V(0)
            p.step("Summenregel: Leite jeden Summanden für sich ab.", self.line(e, new), *lines, sub=sub)
            return new
        if t == "mul":
            fixed = [a for a in e["a"] if self.free(a)]
            rest = [a for a in e["a"] if not self.free(a)]
            if len(rest) == 1:
                sub = Path()
                r = self.run(rest[0], sub)
                new = {"t": "mul", "a": [*fixed, r]}
                p.step(RULES["factor"], self.line(e, new), sub=sub)
                return new
            u, w = rest[0] if not fixed else {"t": "mul", "a": [*fixed, rest[0]]}, rest[1] if len(rest) == 2 else {"t": "mul", "a": rest[1:]}
            p.step("Produktregel: (u · v)' = u' · v + u · v'", f"u={tx(u)},\\quad v={tx(w)}")
            du, dw = self.part("u", u, p), self.part("v", w, p)
            new = {"t": "add", "a": [mul(du, w), mul(u, dw)]}
        elif t == "div" and self.free(e["d"]):
            sub = Path()
            r = self.run(e["n"], sub)
            new = {"t": "div", "n": r, "d": e["d"]}
            p.step(RULES["factor"], self.line(e, new), sub=sub)
            return new
        elif t == "div" and self.free(e["n"]):
            d = e["d"]
            n = self.b.build(d["e"]) if d["t"] == "pow" else None
            low = {"t": "pow", "b": d["b"], "e": V(-n)} if n is not None and n.is_number else {"t": "pow", "b": d, "e": V(-1)}
            new = low if self.b.build(e["n"]) == 1 else {"t": "mul", "a": [e["n"], low]}
            p.step("Schreibe den Nenner als Potenz mit Minus.", eq(e, new))
            return self.run(new, p)
        elif t == "div":
            u, w = e["n"], e["d"]
            p.step("Quotientenregel: (u / v)' = (u' · v − u · v') / v²", f"u={tx(u)},\\quad v={tx(w)}")
            du, dw = self.part("u", u, p), self.part("v", w, p)
            new = {"t": "div", "n": {"t": "add", "a": [mul(du, w), {"t": "neg", "x": mul(u, dw)}]}, "d": {"t": "pow", "b": w, "e": V(2)}}
        else:
            return self.chain(e, p)
        p.step("Setze alles in die Regel ein.", self.line(e, new))
        return new

    def chain(self, e, p):
        t = e["t"]
        U = V(sp.Symbol("u"))
        if t == "root" and self.free(e["n"]):
            inner, outer = e["x"], {**e, "x": U}
            n = self.b.build(e["n"])
            d = {"t": "div", "n": V(1), "d": {"t": "mul", "a": [V(2), e]}} if n == 2 else {"t": "mul", "a": [V(1 / n), {"t": "pow", "b": inner, "e": V(1 / n - 1)}]}
        elif t == "pow" and self.free(e["e"]):
            inner, outer, n = e["b"], {**e, "b": U}, self.b.build(e["e"])
            d = {"t": "mul", "a": [V(n), inner if n == 2 else {"t": "pow", "b": inner, "e": V(n - 1)}]}
        elif t == "pow" and self.free(e["b"]):
            inner, outer, b = e["e"], {**e, "e": U}, self.b.build(e["b"])
            d = e if b == sp.E else {"t": "mul", "a": [e, fn("ln", e["b"])]}
        elif t == "pow":
            new = {"t": "pow", "b": V(sp.E), "e": {"t": "mul", "a": [e["e"], fn("ln", e["b"])]}}
            p.step("Basis und Hochzahl hängen von {v} ab. Schreibe es als e hoch.", eq(e, new), v=self.v)
            r = self.run(new, p)
            back = {"t": "mul", "a": [e, r["a"][-1]]}
            p.step("Setze die alte Form wieder ein.", self.line(e, back))
            return back
        elif t == "fn" and e["n"] in OUTER and all(self.free(a) for a in e["a"][1:]):
            inner, outer = e["a"][0], {**e, "a": [U, *e["a"][1:]]}
            d = OUTER[e["n"]](*e["a"])
        else:
            raise no_way()
        p.step("Kettenregel: äußere Ableitung mal innere Ableitung. Das Innere ist u.", f"{tx(outer)},\\quad u={tx(inner)}")
        p.step("Leite außen ab und lass das Innere stehen.", tx(d))
        di = self.part("u", inner, p)
        new = mul(d, di)
        p.step("Nimm beide Ableitungen mal.", self.line(e, new))
        return new


def tree_power(x):
    """c/xⁿ und Wurzeln als Potenz geschrieben."""
    c, m = x.as_independent(*x.free_symbols)
    b, k = m.as_base_exp()
    return f"{'' if c == 1 else '-' if c == -1 else tx(c) + ' '}{at_least(b, ATOM)}^{{{tx(k)}}}"


def plug(x, v, value):
    """x mit eingesetztem Wert, noch nicht ausgerechnet. None: lässt sich nicht so schreiben."""
    e = tree(x)
    for n, _ in list(nodes(e)):
        if n["t"] == "val" and n["x"].has(v):
            if n["x"] != v:
                return None
            n["x"] = sp.sympify(value)
    return tx(e)


def plugged(name, x, v, value, r):
    shown = plug(x, v, value)
    return eq(name, *([shown] if shown and squash(shown) != squash(tx(r)) else []), r)


def mul(*xs):
    return {"t": "mul", "a": [y for x in xs for y in (x["a"] if x["t"] == "mul" else [x])]}


def radians(e, turn, v, b):
    """Winkel in Grad oder Gon: Funktionen für die Regeln auf das Bogenmaß umstellen."""
    hit = False
    for n, _ in list(nodes(e)):
        if n["t"] == "deg":
            n.update({"t": "mul", "a": [n["x"], V(sp.pi / 180 / turn)]})
        if turn == 1 or n["t"] != "fn":
            continue
        if n["n"] in ("sin", "cos", "tan", "cot", "sec", "csc"):
            hit = hit or v in b.build(n).free_symbols
            n["a"] = [mul(V(turn), n["a"][0])]
        elif n["n"] in ("arcsin", "arccos", "arctan"):
            hit = hit or v in b.build(n).free_symbols
            inner = dict(n)
            n.clear()
            n.update({"t": "mul", "a": [V(1 / turn), inner]})
    return hit


def finish(r, p, name=""):
    """Letzter Schritt: so schreiben, wie es der Rechenkern anzeigt."""
    clean = tidy(r)
    if not ends_with(p, latex(clean)):
        p.step("Fasse zusammen.", (name + "=" if name else "") + tx(clean))
    return clean


def derive(e, env, angle, p):
    v, b = symbol(e["v"]), B(env, angle)
    goal = b.build(e)
    x = inner_first(e["x"], env, angle, p)
    first = b.build(x)
    if radians(x, b.turn, v, b):
        p.step("Die Regeln gelten im Bogenmaß. Rechne den Winkel zuerst um.", tx(x))
    if not same(B(env, "rad").build(x), first):
        raise lost()
    for k in range(e["k"]):
        q = Path()
        r = B(env, "rad").build(Differ(env, v).run(x, q))
        mark = "f" + "'" * (k + 1) + paren(str(v))
        r = finish(r, q, mark)
        if e["k"] == 1:
            p.steps += q.steps
        else:
            p.step("Bilde die {n}. Ableitung.", f"{mark}={tx(r)}", sub=q, n=k + 1)
        x = tree(r)
    if e.get("at"):
        at = b.build(e["at"])
        new = tidy(r.subs(v, at))
        p.step("Setze {v} = {a} in die Ableitung ein.", plugged(mark.replace(paren(str(v)), paren(tx(at))), r, v, at, new), v=v, a=at)
        r = new
    if not same(r, goal):
        raise lost()
    return r


def inner_first(e, env, angle, p):
    """Ein Integral oder Grenzwert im Inneren wird zuerst ausgerechnet."""
    def walk(n):
        for k, x in list(n.items()):
            if isinstance(x, list):
                n[k] = [walk(y) for y in x]
            elif isinstance(x, dict) and n["t"] != "val":
                n[k] = walk(x)
        if n["t"] in CALCULUS:
            sub = Path()
            r = calculus(copy.deepcopy(n), env, angle, sub)
            p.step("Rechne zuerst das Innere aus.", eq(n, r), sub=sub)
            return tree(r)
        return n
    return walk(copy.deepcopy(e))


# ---------------------------------------------------------------- Integrieren

TABLE = {
    "ConstantRule": T("Eine feste Zahl bekommt beim Integrieren die Variable dazu."), "PowerRule": T("Potenzregel: Hochzahl um 1 erhöhen und durch die neue Hochzahl teilen."),
    "ReciprocalRule": T("Die Stammfunktion von 1/x ist ln|x|."), "ExpRule": T("Eine Exponentialfunktion bleibt erhalten, geteilt durch ln der Basis."),
    "ArctanRule": T("Diese Form führt auf den Arkustangens."), "ArcsinRule": T("Diese Form führt auf den Arkussinus."),
}
KNOWN = T("Das ist eine bekannte Stammfunktion.")
FORMULA = T("Für diese Form gibt es eine feste Formel.")


def rule_size(r):
    """Aufwand eines Weges, um den kürzesten zu wählen."""
    extra = {"TrigSubstitutionRule": 6, "RewriteRule": 1, "PartsRule": 1}.get(type(r).__name__, 0)
    if isinstance(r, mi.URule) and isinstance(r.u_func, sp.exp) and not r.u_func.exp.is_Symbol:
        extra = 3
    if isinstance(r, mi.AlternativeRule):
        return min(rule_size(a) for a in r.alternatives)
    if isinstance(r, mi.DontKnowRule):
        return 1000
    if isinstance(r, mi.CyclicPartsRule):
        return 3 + sum(rule_size(s.v_step) for s in r.parts_rules)
    if isinstance(r, mi.PiecewiseRule):
        return 1000
    below = [getattr(r, k, None) for k in ("substep", "v_step", "second_step")] + list(getattr(r, "substeps", []))
    return 1 + extra + sum(rule_size(s) for s in below if s is not None)


def pick(r):
    while isinstance(r, mi.AlternativeRule):
        r = min(r.alternatives, key=rule_size)
    return r


def integral_tex(f, v):
    return f"\\int {at_least(sp.sympify(f), MUL)}\\,\\mathrm{{d}}{latex(v)}"


def slope(F, v):
    """Ableitung; ln|u| und ln(u) haben dieselbe."""
    return sp.diff(F.replace(lambda n: isinstance(n, sp.log) and isinstance(n.args[0], sp.Abs), lambda n: sp.log(n.args[0].args[0])), v)


def anti(r, p, f=None):
    """
    Übersetzt den Baum von SymPys Handintegration in Schritte und gibt die Stammfunktion zurück.
    `f`: der wirkliche Integrand; SymPy merkt sich Teilschritte und trägt dabei manchmal einen anderen ein.
    """
    r = pick(r)
    f = r.integrand if f is None else f
    F = anti_step(r, p, f)
    if not same(slope(F, r.variable), f):
        raise lost()
    return F


def anti_step(r, p, f):
    name, v = type(r).__name__, r.variable
    this = integral_tex(f, v)
    if name == "ConstantTimesRule":
        sub = Path()
        F = anti(r.substep, sub, r.other)
        inline = len(sub.steps) > 1
        p.step("Ziehe den Vorfaktor {c} vor das Integral.", eq(this, f"{at_least(r.constant, MUL)} \\cdot {integral_tex(r.other, v)}"), c=r.constant)
        p.steps += sub.steps
        done = r.constant * F
        p.step("Nimm den Vorfaktor wieder dazu.", eq(this, done)) if inline or done != F else None
        return done
    if name == "AddRule":
        parts, lines, sub = [], [], Path()
        for s in r.substeps:
            more = Path()
            F = anti(s, more)
            parts.append(F)
            lines.append(eq(integral_tex(s.integrand, v), F))
            if len(more.steps) > 1 and not (isinstance(pick(s), mi.ConstantTimesRule) and isinstance(pick(pick(s).substep), mi.AtomicRule)):
                sub.steps += more.steps
        F = sp.Add(*parts)
        p.step("Integriere jeden Summanden für sich.", eq(this, F), *lines, sub=sub)
        return F
    if name == "URule":
        du = sp.diff(r.u_func, v)
        s = pick(r.substep)
        core = pick(s.substep) if isinstance(s, mi.ConstantTimesRule) else s
        inner = Path()
        g = sp.simplify(s.integrand)
        g = g if len(latex(g)) < len(latex(s.integrand)) else s.integrand
        G = anti(s, inner, g)
        F = G.subs(r.u_var, r.u_func)
        if du.is_number and isinstance(core, mi.AtomicRule):
            u = "u"
            p.step("Innen steht nur {u}: Integriere wie gewohnt und teile durch {a}." if du != 1 else "Innen steht nur {u}: Integriere wie gewohnt.", eq(this, F), **({"u": r.u_func, "a": du} if du != 1 else {"u": r.u_func}))
            return F
        p.step("Ersetze das Innere durch u (Substitution).", f"u={tx(r.u_func)},\\quad \\mathrm{{d}}u={at_least(du, MUL)}\\,\\mathrm{{d}}{latex(v)}")
        p.step("Schreibe das ganze Integral mit u.", eq(this, integral_tex(g, r.u_var)))
        p.step("Bestimme die Stammfunktion in u.", eq(integral_tex(g, r.u_var), G), sub=inner)
        p.step("Setze für u wieder das Innere ein.", eq(this, F))
        return F
    if name == "PartsRule" and r.second_step:
        a, b = Path(), Path()
        V_ = anti(r.v_step, a)
        du = sp.diff(r.u, v)
        p.step("Partielle Integration: ∫ u · v' = u · v − ∫ u' · v", f"u={tx(r.u)},\\quad v'={tx(r.dv)}")
        p.step("Leite u ab und integriere v'.", f"u'={tx(du)},\\quad v={tx(V_)}", sub=a if len(a.steps) > 1 else None)
        rest = sp.simplify(V_ * du)
        rest = rest if not same(rest, r.second_step.integrand) else r.second_step.integrand
        second = anti(r.second_step, b, rest)
        p.step("Setze in die Formel ein.", eq(this, f"{tx(r.u * V_)}-{integral_tex(rest, v)}"))
        p.step("Berechne das neue Integral.", eq(integral_tex(rest, v), second), sub=b)
        F = r.u * V_ - second
        p.step("Setze zusammen.", eq(this, F))
        return F
    if name == "CyclicPartsRule":
        total, sign = [], 1
        now = f
        for s in r.parts_rules:
            a = Path()
            V_ = anti(s.v_step, a)
            p.step("Partielle Integration: ∫ u · v' = u · v − ∫ u' · v", f"u={tx(s.u)},\\quad v'={tx(s.dv)}", f"u'={tx(sp.diff(s.u, v))},\\quad v={tx(V_)}")
            total.append(sign * s.u * V_)
            sign *= -1
            now = sp.simplify(sign * V_ * sp.diff(s.u, v))
            p.step("Setze in die Formel ein.", eq(this, f"{tx(sp.Add(*total))}{'' if latex(now).startswith('-') else '+'}{('-' + integral_tex(-now, v)) if latex(now).startswith('-') else integral_tex(now, v)}"))
        F = sp.Add(*total) / (1 - r.coefficient)
        p.step("Rechts steht wieder das Anfangsintegral. Bringe es nach links.", f"{tx(1 - r.coefficient)} \\cdot {this}={tx(sp.Add(*total))}")
        p.step("Teile durch {c}.", eq(this, F), c=1 - r.coefficient)
        return F
    if name in ("RewriteRule", "CompleteSquareRule"):
        rational = f.is_rational_function(v) and sp.fraction(sp.together(f))[1].has(v)
        if latex(f) == latex(r.rewritten):
            return anti(r.substep, p, f)
        if name == "CompleteSquareRule":
            p.step("Ergänze im Nenner zu einem Quadrat.", eq(this, integral_tex(r.rewritten, v)))
        elif rational and sp.apart(f, v).is_Add and not f.is_Add:
            partial_steps(f, r.rewritten, v, p)
        else:
            p.step("Schreibe den Term um, damit bekannte Formen entstehen.", eq(f, r.rewritten))
        if not same(f, r.rewritten):
            raise lost()
        return anti(r.substep, p, r.rewritten)
    if name == "TrigSubstitutionRule":
        th = r.theta
        p.step("Ersetze {v} durch eine Winkelfunktion.", f"{latex(v)}={tx(r.func)},\\quad \\mathrm{{d}}{latex(v)}={tx(sp.diff(r.func, th))}\\,\\mathrm{{d}}{latex(th)}", v=v)
        inner = Path()
        G = anti(r.substep, inner)
        p.step("Bestimme die Stammfunktion im Winkel.", eq(integral_tex(r.rewritten, th), G), sub=inner)
        F = r.eval()
        F = F.args[0][0] if isinstance(F, sp.Piecewise) else F
        p.step("Rechne den Winkel wieder in {v} um.", eq(this, F), v=v)
        return F
    if not isinstance(r, mi.AtomicRule) or name in ("DerivativeRule", "DiracDeltaRule"):
        raise no_way()
    F = r.eval()
    if isinstance(F, sp.Piecewise):
        F = F.args[0][0]
    if name == "ReciprocalRule":
        F = sp.log(sp.Abs(r.base))
    if name == "PowerRule" and r.exp.is_Rational and (r.exp < 0 or not r.exp.is_Integer) and f.is_Pow:
        p.step("Schreibe als Potenz.", eq(f if r.exp > 0 or not r.exp.is_Integer else frac(1, 1 / f), f"{at_least(r.base, ATOM)}^{{{tx(r.exp)}}}"))
    p.step((TABLE["PowerRule"] if f != 1 else TABLE["ConstantRule"]) if name == "PowerRule" else
           T("e hoch x bleibt beim Integrieren gleich.") if name == "ExpRule" and r.base == sp.E else
           TABLE.get(name) or (KNOWN if isinstance(r, (mi.TrigRule, mi.HyperbolicRule)) else FORMULA), eq(this, F))
    return F


def partial_steps(f, parts, v, p):
    """Partialbruchzerlegung mit Ansatz."""
    n, d = sp.fraction(sp.together(f))
    P, Q = sp.Poly(n, v), sp.Poly(d, v)
    if P.degree() >= Q.degree():
        q, r = sp.div(P, Q)
        p.step("Der Zähler ist mindestens so hoch wie der Nenner: Teile zuerst (Polynomdivision).", eq(f, f"{tx(q.as_expr())}+{frac(r.as_expr(), d)}"))
        f, P = r.as_expr() / d, r
    broken = [t for t in sp.Add.make_args(sp.apart(f, v)) if sp.fraction(t)[1].has(v)]
    if len(broken) > 1:
        lead, fs = sp.factor_list(d)
        if sp.factor(d) != d:
            p.step("Zerlege den Nenner in Faktoren.", eq(d, sp.factor(d)))
        names, ansatz, unknown = iter("ABCDEFGH"), [], []
        for g, k in fs:
            for i in range(1, k + 1):
                top = [sp.Symbol(next(names)) for _ in range(sp.degree(g, v))]
                unknown += top
                ansatz.append((sum(c * v**j for j, c in enumerate(reversed(top))), g, i))
        s = sum(a / g**i for a, g, i in ansatz)
        found = sp.solve(sp.Poly(sp.expand(sp.cancel(sp.together((s - f) * d))), v).coeffs(), unknown, dict=True)
        if not found:
            raise lost()
        p.step("Mache den Ansatz mit einem Bruch je Faktor.", eq(f if sp.factor(d) == d else frac(n if P.degree() >= 0 and f == n / d else P.as_expr(), sp.factor(d)), join([frac(a, tx(g) if i == 1 else f"{at_least(g, ATOM)}^{{{i}}}") for a, g, i in ansatz])))
        p.step("Multipliziere mit dem Nenner und vergleiche beide Seiten.", ",\\quad ".join(f"{a}={tx(found[0][a])}" for a in unknown))
    p.step("Schreibe das Integral mit den Teilbrüchen.", eq(integral_tex(parts, v)))


def integrate(e, env, angle, p):
    b = B(env, angle)
    goal = b.build(e)
    if goal.has(sp.Float, sp.Integral):
        raise no_way()
    v = symbol(e["v"])
    x = inner_first(e["x"], env, angle, p)
    if radians(x, b.turn, v, b):
        p.step("Die Regeln gelten im Bogenmaß. Rechne den Winkel zuerst um.", tx(x))
    f = B(env, "rad").build(x)
    if not f.has(v):
        F = f * v
        p.step(TABLE["ConstantRule"], eq(integral_tex(f, v), F))
    else:
        F = anti(mi.integral_steps(f, v), p, f)
    if "lo" not in e:
        if same(F, goal):
            clean = tidy(goal)
            if not ends_with(p, latex(clean)):
                p.step("Fasse zusammen.", tx(clean) + "+C")
            else:
                p.step("Denke an die Konstante C: Beim Ableiten fällt sie weg.", tx(clean) + "+C")
            return goal
        if not same(slope(F, v), f):
            raise lost()
        p.step("Anders geschrieben. Der Unterschied ist nur eine feste Zahl, und die steckt im C.", tx(tidy(goal)) + "+C")
        return goal
    lo, hi = b.build(e["lo"]), b.build(e["hi"])
    F = tidy(F) if len(latex(tidy(F))) < len(latex(F)) else F
    p.step("Setze die Stammfunktion in Klammern mit den Grenzen.", eq({**e, "x": x} , f"\\left[{tx(F)}\\right]_{{{tx(lo)}}}^{{{tx(hi)}}}"))
    ends = []
    for end, side, low in ((hi, "-", False), (lo, "+", True)):
        r = F.subs(v, end) if end not in INF else sp.nan
        if r.has(sp.nan, sp.zoo, sp.oo):
            r = sp.limit(F, v, end, side)
            p.step("Dort kann man nicht einfach einsetzen. Nimm den Grenzwert.", f"\\lim_{{{latex(v)}\\to {tx(end)}}} {at_least(F, MUL)}={tx(r)}")
        elif low:
            p.step("Setze die untere Grenze ein.", plugged(f"F{paren(tx(end))}", F, v, end, tidy(r)))
        else:
            p.step("Setze die obere Grenze ein.", plugged(f"F{paren(tx(end))}", F, v, end, tidy(r)))
        ends.append(tidy(r) if r not in INF else r)
    r = tidy(ends[0] - ends[1])
    if not same(r, goal):
        raise lost()
    p.step("Obere Grenze minus untere Grenze.", eq(f"{tx(ends[0])}-{at_least(ends[1], MUL)}", tidy(goal)))
    return goal


# ---------------------------------------------------------------- Grenzwerte, Summen, Produkte

def lim_tex(f, v, to, side="", sup=None):
    return f"\\lim_{{{latex(v)}\\to {tx(to)}{side}}} {at_least(f, MUL) if not isinstance(f, str) else f}"


def limit(e, env, angle, p):
    b = B(env, angle)
    goal = b.build(e)
    v, to = symbol(e["v"]), b.build(e["to"])
    x = inner_first(e["x"], env, angle, p)
    if radians(x, b.turn, v, b):
        p.step("Die Regeln gelten im Bogenmaß. Rechne den Winkel zuerst um.", tx(x))
    f = B(env, "rad").build(x)
    r = limit_of(f, v, to, e["dir"], p, 0)
    if r != goal and not same(r, goal):
        raise lost()
    return goal


def goes(f, v, to, way):
    if way == "both" and to not in INF:
        a, b = sp.limit(f, v, to, "-"), sp.limit(f, v, to, "+")
        return a if a == b else sp.zoo if abs(a) == sp.oo and abs(b) == sp.oo else sp.nan
    return sp.limit(f, v, to, way if way in "+-" else "+")


def limit_of(f, v, to, way, p, depth):
    if depth > 5:
        raise no_way()
    side = "" if way == "both" else f"^{{{way}}}"
    L = lambda g: lim_tex(g, v, to, side)
    if not f.has(v):
        return f
    try:
        value = f.subs(v, to) if to not in INF else sp.nan
    except (ValueError, TypeError):
        value = sp.nan
    want = goes(f, v, to, way)
    if not value.has(sp.nan, sp.zoo, sp.oo) and same(value, want):
        p.step("Einsetzen geht hier direkt.", plugged(L(f), f, v, to, tidy(value)))
        return tidy(value)
    n, d = sp.fraction(sp.together(f))
    if d == 1 or not d.has(v):
        if f.is_Pow and f.base.has(v) and f.exp.has(v) and f.base != sp.E:
            inner = f.exp * sp.log(f.base)
            p.step("Schreibe die Potenz als e hoch.", eq(L(f), L(f"e^{{{tx(inner)}}}")))
            sub = Path()
            r = limit_of(inner, v, to, way, sub, depth + 1)
            p.step("Bestimme den Grenzwert der Hochzahl.", eq(L(inner), r), sub=sub)
            out = sp.exp(r) if r not in INF else (sp.oo if r == sp.oo else sp.Integer(0))
            p.step("Setze ihn in die Hochzahl ein.", eq(L(f), out))
            return out
    N, D = goes(n, v, to, way), goes(d, v, to, way)
    if d.has(v) and D in INF and not n.has(v):
        p.step("Der Nenner wächst über alle Grenzen, der Zähler nicht. Der Bruch geht gegen 0.", eq(L(f), 0), "" if "\\frac" in latex(f) else eq(f, frac(n, d)))
        return sp.Integer(0)
    if d.has(v) and n.is_polynomial(v) and d.is_polynomial(v) and (N == 0 == D or to in INF):
        if to not in INF:
            p.step("Einsetzen ergibt 0/0. Zerlege Zähler und Nenner, dann kann man kürzen.", eq(frac(n, d), frac(sp.factor(n), sp.factor(d))))
            r = sp.cancel(n / d)
            p.step("Kürze den gemeinsamen Faktor {g}.", eq(L(f), L(sp.factor(r))), g=sp.factor(sp.gcd(n, d)))
            return limit_of(r, v, to, way, p, depth + 1)
        k = sp.degree(d, v)
        short = [sp.Add(*[t / v**k for t in sp.Add.make_args(sp.expand(y))]) for y in (n, d)]
        p.step("Teile Zähler und Nenner durch die höchste Potenz im Nenner: {t}.", eq(L(f), L(frac(*short))), t=v**k)
        top = sp.Add(*[t for t in sp.Add.make_args(short[0]) if goes(t, v, to, way) != 0])
        low = sp.Add(*[t for t in sp.Add.make_args(short[1]) if not t.has(v)])
        gone = [t for y in short for t in sp.Add.make_args(y) if t.has(v) and goes(t, v, to, way) == 0]
        lines = [f"{tx(t)}\\to 0" for t in dict.fromkeys(gone)][:4]
        p.step("Alles mit {v} im Nenner geht gegen 0.", eq(L(frac(top, low)), want), *lines, v=v)
        return want
    if d.has(v) and (N == 0 == D or (N in INF or N == sp.zoo) and (D in INF or D == sp.zoo)):
        nn, dd = sp.diff(n, v), sp.diff(d, v)
        g = sp.simplify(nn / dd)
        kind = "\\frac{0}{0}" if N == 0 else "\\frac{\\infty}{\\infty}"
        p.step("Beide gehen gegen {k}. Regel von L'Hospital: Leite oben und unten einzeln ab.", eq(L(f), L(frac(nn, dd))), k=kind)
        if latex(g) != frac(nn, dd):
            p.step("Vereinfache.", L(g))
        return limit_of(g, v, to, way, p, depth + 1)
    if d.has(v) and D == 0 and N not in (0, sp.nan) and want in INF:
        p.step("Der Zähler geht gegen {n}, der Nenner gegen 0. Der Bruch wächst über alle Grenzen.", eq(L(f), want), n=N)
        return want
    if d.has(v) and D in INF and N.is_finite and N is not sp.nan:
        p.step("Der Nenner wächst über alle Grenzen, der Zähler nicht. Der Bruch geht gegen 0.", eq(L(f), 0))
        return sp.Integer(0)
    if f.is_Mul:
        parts = [(g, goes(g, v, to, way)) for g in sp.Mul.make_args(f)]
        zero = sp.Mul(*[g for g, r in parts if r == 0])
        big = sp.Mul(*[g for g, r in parts if r != 0])
        if zero != 1 and goes(big, v, to, way) in INF:
            top, low = (zero, big) if zero.has(sp.log) else (big, zero)
            p.step("Null mal unendlich ist unbestimmt. Schreibe das Produkt als Bruch.", eq(L(f), L(frac(top, frac(1, low)))))
            nn, dd = sp.diff(top, v), sp.diff(1 / low, v)
            g = sp.simplify(nn / dd)
            kind = "\\frac{0}{0}" if top == zero else "\\frac{\\infty}{\\infty}"
            p.step("Beide gehen gegen {k}. Regel von L'Hospital: Leite oben und unten einzeln ab.", eq(L(frac(top, frac(1, low))), L(frac(nn, dd))), k=kind)
            p.step("Vereinfache.", L(g))
            return limit_of(g, v, to, way, p, depth + 1)
    if f.is_polynomial(v) and to in INF and f.is_Add:
        top = sp.Poly(f, v)
        big = v ** top.degree()
        p.step("Klammere die höchste Potenz aus. Was in der Klammer noch {v} enthält, geht gegen 0.", eq(L(f), f"{L(big)} \\cdot {paren(tx(sp.Add(*[t / big for t in sp.Add.make_args(sp.expand(f))])))}", want), v=v)
        return want
    if f.is_Add and want.is_finite and any(q.exp == HALF for q in f.atoms(sp.Pow)) and to in INF and len(f.args) == 2:
        a, c = sorted(f.args, key=lambda t: t.could_extract_minus_sign())
        num = sp.expand(a**2 - c**2)
        if num.is_polynomial(v):
            p.step("Unendlich minus unendlich ist unbestimmt. Erweitere mit der Summe.", eq(L(f), L(frac(num, a - c))))
            p.step("Teile Zähler und Nenner durch {v}.", eq(L(frac(num, a - c)), frac(sp.limit(num / v, v, to), f"{tx(sp.limit(a / v, v, to))}+{tx(sp.limit(-c / v, v, to))}"), want), v=v)
            return want
    if f.is_Add or f.is_Mul:
        parts = [(g, goes(g, v, to, way)) for g in f.args]
        if all(not r.has(sp.nan, sp.zoo) for _, r in parts):
            r = f.func(*[r for _, r in parts])
            if r == want or not r.has(sp.nan) and same(r, want):
                p.step("Jeder Teil hat einen bekannten Grenzwert.", eq(L(f), want), *(f"{tx(g)}\\to {tx(r)}" for g, r in parts if g.has(v)))
                return want
    if f.func in (sp.exp, sp.log, sp.atan, sp.tanh) or f.is_Pow:
        inner = f.exp if isinstance(f, sp.exp) else f.base if f.is_Pow and not f.exp.has(v) else f.exp if f.is_Pow else f.args[0]
        i = goes(inner, v, to, way)
        if not i.has(sp.nan, sp.zoo) and not want.has(sp.nan, sp.zoo):
            p.step("Das Innere geht gegen {i}. Daraus folgt der Grenzwert.", eq(L(f), want), i=i)
            return want
    raise no_way()


def series(e, env, angle, p):
    b = B(env, angle)
    goal = b.build(e)
    v, f = symbol(e["v"]), b.build(e["x"])
    lo, hi = b.build(e["lo"]), b.build(e["hi"])
    add = e["t"] == "sum"
    if lo.is_Integer and hi.is_Integer and hi - lo < 9:
        if hi < lo:
            p.step("Der Endwert liegt vor dem Startwert. Es gibt keine Glieder.", eq(e, goal))
            return goal
        ks = range(int(lo), int(hi) + 1)
        terms = [f.subs(v, k) for k in ks]
        rough = [tx(substitute(e["x"], str(v), k)) for k in ks]
        glue = join if add else times
        wrap = (lambda s: s) if add else (lambda s: paren(s) if substitute(e["x"], str(v), 1)["t"] in ("add", "neg") else s)
        p.step("Setze nacheinander die Zahlen von {a} bis {b} ein.", eq(e, glue([wrap(s) for s in rough])), a=lo, b=hi)
        vals = [tx(t) if add else at_least(t, MUL) for t in terms]
        if vals != rough:
            p.step("Rechne jedes Glied aus.", glue(vals))
        if all(t.is_Rational and not t.is_Integer or t.is_Rational for t in terms) and any(not t.is_Integer for t in terms) and len(terms) > 1:
            (fraction_sum if add else fraction_product)(terms, p)
        if not ends_with(p, latex(tidy(goal))):
            p.step("Zähle alles zusammen." if add else "Nimm alles mal.", eq(e, tidy(goal)))
        if not same((sp.Add if add else sp.Mul)(*terms), goal):
            raise lost()
        return goal
    if not add:
        if f == v and lo == 1:
            p.step("Das Produkt aller Zahlen von 1 an ist die Fakultät.", eq(e, goal))
            return goal
        raise no_way()
    r = closed_sum(e, f, v, lo, hi, p)
    if r != goal and not same_whole(r, goal):
        raise lost()
    clean = tidy(goal)
    if not ends_with(p, latex(clean)):
        p.step("Fasse zusammen.", eq(e, clean))
    return goal


T("Nimm alles mal.")


def same_whole(a, b):
    """Vergleich an natürlichen Zahlen, denn n zählt Glieder."""
    if a.has(sp.oo) or b.has(sp.oo):
        return False
    letters = list((a - b).free_symbols)
    return all(close(a.subs({s: k + i for i, s in enumerate(letters)}), b.subs({s: k + i for i, s in enumerate(letters)})) for k in (3, 5, 8))


def substitute(e, v, k):
    """Laufvariable im Formelbaum durch die Zahl ersetzen, ohne etwas auszurechnen."""
    if e["t"] == "sym" and e["n"] == v:
        return V(k)
    return {key: [substitute(y, v, k) for y in x] if isinstance(x, list) else substitute(x, v, k) if isinstance(x, dict) else x for key, x in e.items()}


def closed_sum(e, f, v, lo, hi, p):
    S = lambda g, a=lo: f"\\sum_{{{v}={tx(a)}}}^{{{tx(hi)}}} {at_least(g, MUL)}"
    k = {0: hi, 1: hi * (hi + 1) / 2, 2: hi * (hi + 1) * (2 * hi + 1) / 6, 3: (hi * (hi + 1) / 2) ** 2}
    shown = {0: tx(hi), 1: frac(times([at_least(hi, MUL), paren(f"{tx(hi)}+1")]), 2), 2: frac(times([at_least(hi, MUL), paren(f"{tx(hi)}+1"), paren(f"2 \\cdot {at_least(hi, MUL)}+1")]), 6),
             3: f"\\left({frac(times([at_least(hi, MUL), paren(f'{tx(hi)}+1')]), 2)}\\right)^{{2}}"}
    if f.is_polynomial(v) and hi != sp.oo:
        P = sp.Poly(f, v)
        if P.degree() > 3:
            raise no_way()
        if len(P.terms()) > 1 or P.LC() != 1 and P.degree() > 0:
            p.step("Teile die Summe auf und ziehe Vorfaktoren heraus.", eq(e, join([(S(1) if c == 1 else f"{tx(c)} \\cdot {S(1)}") if j == 0 else ("" if c == 1 else f"{tx(c)} \\cdot ") + S(v**j) for (j,), c in P.terms()])))
        total = 0
        for (j,), c in P.terms():
            full = k[j]
            gauss = {0: T("Jedes Glied ist 1. Zähle, wie viele es sind."), 1: T("Summe der ersten Zahlen (kleiner Gauß)."), 2: T("Formel für die Summe der Quadratzahlen."), 3: T("Formel für die Summe der dritten Potenzen.")}[j]
            if j == 0:
                p.step(gauss, eq(S(1), hi - lo + 1))
                total += c * (hi - lo + 1)
                continue
            p.step(gauss, eq(S(v**j, 1), shown[j], sp.factor(full)))
            if lo not in (0, 1):
                if not lo.is_Integer or lo < 0:
                    raise no_way()
                less = sum(sp.Integer(i) ** j for i in range(1, int(lo)))
                p.step("Die Summe beginnt später. Ziehe die Glieder davor ab.", eq(S(v**j), f"{tx(sp.factor(full))}-{less}"))
                full -= less
            total += c * full
        if len(P.terms()) > 1 or P.LC() != 1:
            p.step("Setze alles ein.", eq(e, join([times([tx(c), at_least(k[j] - (sum(sp.Integer(i) ** j for i in range(1, int(lo))) if j and lo.is_Integer else 0) if j else hi - lo + 1, MUL)]) if c != 1 else tx(k[j] - (sum(sp.Integer(i) ** j for i in range(1, int(lo))) if j else lo - 1)) for (j,), c in P.terms()])))
        return total
    q = sp.simplify(f.subs(v, v + 1) / f)
    if q.has(v):
        raise no_way()
    a = sp.simplify(f.subs(v, lo))
    p.step("Das ist eine geometrische Reihe: Jedes Glied ist das vorige mal {q}.", f"a={tx(a)},\\quad q={tx(q)}", q=q)
    if hi == sp.oo:
        if not (q.is_number and abs(q) < 1):
            raise no_way()
        r = a / (1 - q)
        p.step("q liegt zwischen −1 und 1. Die unendliche Summe ist a/(1−q).", eq(e, f"\\frac{{{tx(a)}}}{{1-{at_least(q, MUL)}}}", r))
        return r
    count = hi - lo + 1
    r = a * (q**count - 1) / (q - 1)
    p.step("Für n Glieder gilt a·(qⁿ−1)/(q−1).", eq(e, f"\\frac{{{at_least(a, MUL)} \\cdot \\left({at_least(q, ATOM)}^{{{tx(count)}}}-1\\right)}}{{{tx(q)}-1}}"), f"n={tx(count)}")
    return r


def calculus(e, env, angle, p):
    return {"diff": derive, "int": integrate, "lim": limit, "sum": series, "prod": series}[e["t"]](e, env, angle, p)


# ---------------------------------------------------------------- Gleichungen

ALL = "all"
WAYS = {"pq": T("pq-Formel"), "abc": T("Mitternachtsformel"), "square": T("Quadratische Ergänzung")}


class EqBuilder(B):
    def on_fn(self, e):
        if e["n"] == "log":
            a = self.all(e["a"])
            base = a[1] if len(a) > 1 else sp.Integer(10)
            if base.is_number and base.is_positive and base != 1 and (a[0].free_symbols or a[0].is_positive and not exact.log_base(a[0], base).is_Rational):
                return LogB(a[0], base)
        return super().on_fn(e)


def denominators(x, v):
    """Nenner mit der Unbekannten; e hoch minus x zählt nicht dazu."""
    if not x.has(v):
        return []
    if x.is_Pow and x.exp.is_Rational and x.exp < 0:
        return [x.base ** -x.exp]
    if x.is_Mul:
        d = sp.Mul(*[n for a in x.args for n in denominators(a, v)])
        return [d] if d != 1 else []
    return [n for a in x.args for n in denominators(a, v)] if x.is_Add else []


def is_exp(x, v):
    return (isinstance(x, sp.exp) or x.is_Pow and not x.base.has(v)) and x.has(v)


def is_log(x):
    return isinstance(x, (sp.log, LogB))


def kernels(x, v):
    """Alles, worin die Unbekannte steckt, außer Plus, Mal und ganzen Hochzahlen."""
    if x == v or not x.has(v):
        return []
    if x.is_Add or x.is_Mul or x.is_Pow and x.exp.is_Integer:
        return list(dict.fromkeys(k for a in x.args for k in kernels(a, v)))
    return [x]


class Solver:
    def __init__(self, v, way="pq"):
        self.v = v
        self.way = way
        self.forked = False
        self.probe = False
        self.kind = None
        self.banned = []
        self.depth = 0

    def note(self, kind):
        self.kind = self.kind or kind

    def solve(self, L, R, p):
        self.depth += 1
        if self.depth > 24:
            raise no_way()
        v = self.v
        if L == v and not R.has(v):
            return [R]
        if not L.has(v) and not R.has(v):
            if same(L, R):
                p.step("Das stimmt immer, egal was man einsetzt.", eq(L, R))
                return ALL
            p.step("Das ist ein Widerspruch. Es gibt keine Lösung.", f"{tx(L)} \\neq {tx(R)}")
            return []
        if R == v or not L.has(v):
            p.step("Vertausche die beiden Seiten.", eq(R, L))
            return self.solve(R, L, p)
        dens = [d for s in (L, R) for d in denominators(s, v)]
        if dens:
            return self.fractions(L, R, dens, p)
        if R == 0 and (L.is_Mul or L.is_Pow and L.exp.is_Integer) and L.is_polynomial(v) | bool(kernels(L, v)):
            fs = [f.base if f.is_Pow and f.exp.is_Integer and f.exp > 0 else f for f in L.args] if L.is_Mul else [L.base]
            fs = [f for f in fs if f.has(v)]
            if len(fs) > 1 or L.is_Pow or fs[0] != L and len(fs) == 1:
                self.note(T("Gleichung mit Nullprodukt"))
                return self.zero_product(L, fs, p)
        if L.is_polynomial(v) and R.is_polynomial(v):
            return self.polynomial(L, R, p)
        return self.special(L, R, p)

    def each(self, cases, p):
        """Mehrere Fälle, jeder mit eigenen Unterschritten."""
        out = []
        for a, b in cases:
            sub = Path()
            r = self.solve(a, b, sub)
            if r == ALL:
                raise no_way()
            if r:
                p.step("Löse {g}.", self.listing(r), sub=sub, g=eq(a, b))
            else:
                p.step("{g} hat keine Lösung.", eq(a, b), sub=sub, g=eq(a, b))
            out += [x for x in r if x not in out]
        return out

    def listing(self, xs):
        v = latex(self.v)
        return ",\\quad ".join(f"{v}={tx(x)}" if len(xs) == 1 else f"{v}_{{{i + 1}}}={tx(x)}" for i, x in enumerate(xs))

    def zero_product(self, L, fs, p):
        p.step("Ein Produkt ist 0, wenn einer der Faktoren 0 ist.", "\\quad\\vee\\quad ".join(eq(f, 0) for f in dict.fromkeys(fs)))
        return self.each([(f, sp.Integer(0)) for f in dict.fromkeys(fs)], p)

    # -- Bruchgleichungen
    def fractions(self, L, R, dens, p):
        v = self.v
        self.note(T("Bruchgleichung"))
        if any(denominators(d, v) for d in dens):
            L, R = sp.together(L), sp.together(R)
            dens = [d for s in (L, R) for d in denominators(s, v)]
        if all(d.is_polynomial(v) for d in dens):
            D = sp.factor(sp.lcm_list([sp.expand(d) for d in dens]))
            bad = [r for r in sp.roots(sp.Poly(sp.expand(D), v)) if r.is_real]
            if bad:
                p.step("Im Nenner darf nie 0 stehen. Schließe das vorher aus.", ",\\quad ".join(f"{latex(v)} \\neq {tx(b)}" for b in sorted(bad, key=lambda b: float(b) if b.is_number else 0)))
            self.banned += bad
            L2, R2 = (sp.Add(*[sp.cancel(t * D) for t in sp.Add.make_args(s)]) for s in (L, R))
        else:
            D = sp.Mul(*dict.fromkeys(dens))
            L2, R2 = sp.expand(L * D), sp.expand(R * D)
        self.probe = True
        p.step("Multipliziere beide Seiten mit dem Hauptnenner {d}.", eq(L2, R2), d=D)
        return self.solve(L2, R2, p)

    # -- Polynome
    def polynomial(self, L, R, p):
        v = self.v
        l, r = sp.expand(L), sp.expand(R)
        if latex(l) != latex(L) or latex(r) != latex(R):
            p.step("Multipliziere aus und fasse zusammen.", eq(l, r))
        E = sp.Poly(l - r, v)
        deg = E.degree()
        if E.is_zero or deg <= 0 or deg == 1:
            self.note(T("Lineare Gleichung"))
            return self.linear(l, r, p)
        coeffs = E.all_coeffs()
        if deg == 2:
            self.note(T("Quadratische Gleichung"))
        else:
            self.note(T("Gleichung höheren Grades"))
        if all(c == 0 for c in coeffs[1:-1]) and coeffs[-1] != 0:
            return self.pure(l, r, coeffs[0], -coeffs[-1] / coeffs[0], deg, p)
        if r != 0:
            E = -E if E.LC().is_negative else E
            coeffs = E.all_coeffs()
            p.step("Bringe alles auf eine Seite.", eq(E.as_expr(), 0))
        if all(c.is_Rational for c in coeffs):
            m = sp.ilcm(*[c.q for c in coeffs])
            if m > 1 and not (deg == 2 and self.way == "pq" and coeffs[-1] != 0):
                E = E * m
                p.step("Multipliziere beide Seiten mit {f}. Dann sind die Brüche weg.", eq(E.as_expr(), 0), f=m)
        low = min(k for (k,), _ in E.terms())
        if low:
            Q = sp.quo(E, sp.Poly(v**low, v))
            lead = sp.Poly(v**low, v)
            p.step("Klammere {g} aus.", f"{at_least(v**low, POW)} \\cdot {paren(tx(Q.as_expr()))}=0", g=lead.as_expr())
            return self.zero_product(None, [v, Q.as_expr()], p)
        if deg == 2:
            return self.quadratic(*E.all_coeffs(), p)
        step = math.gcd(*[k for (k,), _ in E.terms()])
        if step > 1:
            return self.substitute(E, v**step, {k: c for (k,), c in E.terms()}, step, p)
        if not all(c.is_Rational for c in E.all_coeffs()):
            raise no_way()
        r = rational_root(E)
        if r is None:
            parts = [f for f, _ in sp.factor_list(E.as_expr())[1]]
            if len(parts) < 2:
                raise CalcError("noform", "Diese Gleichung hat keine glatten Nullstellen. Von Hand geht sie nur näherungsweise.")
            p.step("Zerlege in Faktoren.", eq(sp.factor(E.as_expr()), 0))
            return self.zero_product(None, parts, p)
        p.step("Probiere die Teiler von {c}: {v} = {r} ist eine Nullstelle.", f"{value_tex(E, r)}=0", c=abs(E.nth(0)), v=v, r=r)
        Q = divide_steps(E, r, v, p)
        p.step("Schreibe die Gleichung als Produkt.", f"{paren(tx(v - r))} \\cdot {paren(tx(Q.as_expr()))}=0")
        sub = Path()
        rest = self.solve(Q.as_expr(), sp.Integer(0), sub)
        p.step("Löse auch {g}.", self.listing(rest) if rest else eq(Q.as_expr(), 0), sub=sub, g=eq(Q.as_expr(), 0))
        return [r] + [x for x in rest if x != r]

    def linear(self, l, r, p):
        v = self.v
        cs = [c for s in (l, r) for c in sp.Poly(s, v).all_coeffs()]
        if all(c.is_Rational for c in cs) and sp.ilcm(*[c.q for c in cs]) > 1 and l != v:
            m = sp.ilcm(*[c.q for c in cs])
            l, r = sp.expand(l * m), sp.expand(r * m)
            p.step("Multipliziere beide Seiten mit {f}. Dann sind die Brüche weg.", eq(l, r), f=m)

        def move(t, l, r):
            l2, r2 = sp.expand(l - t), sp.expand(r - t)
            if t.could_extract_minus_sign():
                p.step("Addiere auf beiden Seiten {t}.", eq(l2, r2), t=-t)
            else:
                p.step("Ziehe auf beiden Seiten {t} ab.", eq(l2, r2), t=t)
            return l2, r2
        if not l.has(v) or l.coeff(v) == 0:
            p.step("Vertausche die beiden Seiten.", eq(r, l))
            l, r = r, l
        if r.has(v):
            l, r = move(r.coeff(v) * v, l, r)
        if not l.has(v):
            return self.solve(l, r, p)
        if l.coeff(v, 0) != 0:
            l, r = move(l.coeff(v, 0), l, r)
        a = l.coeff(v)
        if len(sp.Add.make_args(l)) > 1:
            p.step("Klammere {g} aus.", eq(f"{at_least(a, MUL)} {latex(v)}", r), g=v)
        if a != 1:
            x = sp.simplify(r / a) if a.free_symbols | r.free_symbols else tidy(r / a)
            p.step("Teile beide Seiten durch {a}.", eq(v, x), f"{tx(strip(a))} \\neq 0" if a.free_symbols else "", a=a)
            return [x]
        return [r]

    def pure(self, l, r, a, k, n, p):
        """a·xⁿ + c = 0"""
        v = self.v
        if (l, r) != (v**n, k):
            p.step("Stelle nach {k} um.", eq(v**n, k), k=v**n)
        if n % 2 == 0 and k.is_negative:
            p.step("Eine gerade Potenz ist nie negativ. Es gibt keine reelle Lösung.", f"{tx(v**n)} \\geq 0")
            return []
        x = power(k, sp.Rational(1, n))
        root = tx({"t": "root", "x": V(k), "n": V(n)})
        sub = Path()
        if k.is_Integer and k > 0 and not x.is_Integer and split_root(k, n)[0] > 1:
            root_steps(int(k), n, sub)
        clean = tidy(x)
        more = "" if latex(clean) == root else f"={tx(clean)}"
        if n % 2:
            p.step("Ziehe auf beiden Seiten die {n}. Wurzel.", f"{latex(v)}={root}{more}", sub=sub, n=n)
            return [clean]
        p.step("Ziehe die Wurzel. Plus und minus sind beide möglich.", f"{latex(v)}_{{1,2}}=\\pm {root}" + (f"=\\pm {at_least(clean, MUL)}" if more else ""), sub=sub)
        return [-clean, clean]

    def quadratic(self, a, b, c, p):
        v = self.v
        x = latex(v)
        self.forked = True
        if self.way == "abc":
            D = sp.expand(b**2 - 4 * a * c)
            p.step("Lies a, b und c ab.", f"a={tx(a)},\\quad b={tx(b)},\\quad c={tx(c)}")
            p.step("Setze in die Mitternachtsformel ein.", f"{x}_{{1,2}}=\\frac{{-b\\pm\\sqrt{{b^{{2}}-4ac}}}}{{2a}}=\\frac{{{tx({'t': 'neg', 'x': V(b)}) if not b.could_extract_minus_sign() else '-' + paren(tx(b))}\\pm\\sqrt{{{at_least(b, ATOM)}^{{2}}-4 \\cdot {at_least(a, MUL)} \\cdot {at_least(c, MUL)}}}}}{{2 \\cdot {at_least(a, MUL)}}}")
            p.step("Rechne unter der Wurzel zuerst.", f"{x}_{{1,2}}=\\frac{{{tx(-b)}\\pm\\sqrt{{{tx(D)}}}}}{{{tx(2 * a)}}}", f"{at_least(b, ATOM)}^{{2}}-4 \\cdot {at_least(a, MUL)} \\cdot {at_least(c, MUL)}={tx(D)}")
            mid, scale = -b / (2 * a), 1 / (2 * a)
        else:
            if a != 1:
                b, c = sp.expand(b / a), sp.expand(c / a)
                p.step("Teile beide Seiten durch {a}.", eq(v**2 + b * v + c, 0), a=a)
            half = b / 2
            D = sp.expand(half**2 - c)
            mid, scale = -half, sp.Integer(1)
            if self.way == "pq":
                p.step("Lies p und q ab.", f"p={tx(b)},\\quad q={tx(c)}")
                p.step("Setze in die pq-Formel ein.", f"{x}_{{1,2}}=-{frac(b, 2)}\\pm\\sqrt{{{paren(frac(b, 2))}^{{2}}-{at_least(c, MUL)}}}", f"{x}_{{1,2}}=-\\frac{{p}}{{2}}\\pm\\sqrt{{\\left(\\frac{{p}}{{2}}\\right)^{{2}}-q}}")
                p.step("Rechne unter der Wurzel zuerst.", f"{x}_{{1,2}}={tx(mid)}\\pm\\sqrt{{{tx(D)}}}", f"{at_least(half, ATOM)}^{{2}}-{at_least(c, MUL)}={tx(D)}")
            else:
                p.step("Bringe die Zahl auf die andere Seite.", eq(v**2 + b * v, -c))
                p.step("Ergänze auf beiden Seiten {t}, das Quadrat der halben Zahl vor {v}.", eq(join([tx(v**2 + b * v), tx(half**2)]), join([tx(-c), tx(half**2)])), t=half**2, v=v)
                p.step("Schreibe links als Quadrat.", eq(f"{paren(tx(v + half))}^{{2}}", D))
                if not D.is_negative:
                    p.step("Ziehe die Wurzel. Plus und minus sind beide möglich.", f"{tx(v + half)}=\\pm\\sqrt{{{tx(D)}}}")
        if D.is_negative:
            p.step("Unter der Wurzel steht eine negative Zahl. Es gibt keine reelle Lösung.", f"{tx(D)}<0")
            return []
        if D == 0:
            one = tidy(mid)
            p.step("Unter der Wurzel steht 0. Es gibt genau eine Lösung.", f"{x}={tx(one)}")
            return [one]
        s = sp.sqrt(D)
        sub = Path()
        if D.is_Integer and not s.is_Integer and split_root(D, 2)[0] > 1:
            root_steps(int(D), 2, sub)
        out = [x if x.free_symbols else tidy(x) for x in (sp.expand(mid - s * scale), sp.expand(mid + s * scale))]
        if not D.free_symbols and out[0] > out[1]:
            out.reverse()
        p.step("Rechne einmal mit minus und einmal mit plus.", self.listing(out), eq(f"\\sqrt{{{tx(D)}}}", s) if latex(s) != f"\\sqrt{{{tx(D)}}}" else "", sub=sub)
        return out

    def substitute(self, E, K, terms, step, p):
        """z = x² oder z = eˣ, dann eine einfachere Gleichung lösen."""
        z = sp.Symbol("z", real=True)
        q = sum(c * z ** (k // step) for k, c in terms.items())
        p.step("Setze z für {k} ein (Substitution).", eq(q, 0), eq("z", K), k=K)
        s = Solver(z, self.way)
        sub = Path()
        zs = s.solve(q, sp.Integer(0), sub)
        self.forked = self.forked or s.forked
        if not zs:
            p.step("Die Gleichung für z hat keine reelle Lösung.", eq(q, 0), sub=sub)
            return []
        p.step("Löse die Gleichung für z.", s.listing(zs), sub=sub)
        p.step("Setze für z wieder {k} ein.", ",\\quad ".join(eq(K, r) for r in zs), k=K)
        return self.each([(K, r) for r in zs], p)

    # -- Wurzeln, Exponential- und Logarithmusgleichungen, Betrag, Winkelfunktionen
    def special(self, L, R, p):
        v = self.v
        E = sp.expand(L - R, log=False)
        ks = kernels(E, v)
        if ks and all(is_exp(k, v) for k in ks):
            self.note(T("Exponentialgleichung"))
            one = self.one_base(E, ks, p) if len(ks) > 1 else None
            if one and one[0].degree() > 1:
                return self.substitute(one[0], one[1], {k: c for (k,), c in one[0].terms()}, 1, p)
            if one:
                ks = [one[1]]
                E = one[0].as_expr().subs(one[0].gen, one[1])
        if ks and all(is_log(k) for k in ks):
            self.note(T("Logarithmusgleichung"))
            self.probe = True
            if len(ks) > 1:
                return self.logs(E, ks, p)
        Z = sp.Symbol("Z_", real=True)
        roots = [k for k in ks if k.is_Pow and k.base.has(v) and k.exp.is_Rational]
        if roots and roots == ks:
            self.note(T("Wurzelgleichung"))
            K = roots[0]
            P = E.subs(K, Z)
            if not P.is_polynomial(Z):
                raise no_way()
            P = sp.Poly(P, Z)
            if P.degree() == 1 and not P.LC().has(v):
                rest = sp.expand(-P.nth(0) / P.LC())
                if not ((L == K and same(R, rest)) or (R == K and same(L, rest))):
                    p.step("Bringe die Wurzel allein auf eine Seite.", eq(K, rest))
                return self.invert(K, rest, p)
        if len(ks) == 1 and isinstance(ks[0], sp.Abs) and E.is_polynomial(ks[0], v):
            self.note(T("Betragsgleichung"))
            P = sp.Poly(E.subs(ks[0], Z), Z)
            if P.degree() == 1 and not P.LC().has(v):
                rest = sp.expand(-P.nth(0) / P.LC())
                if not (L == ks[0] and same(R, rest)):
                    p.step("Stelle nach {k} um.", eq(ks[0], rest), k=ks[0])
                return self.invert(ks[0], rest, p)
        if len(ks) == 1:
            K = ks[0]
            P = E.subs(K, Z)
            if P.has(v) or not P.is_polynomial(Z):
                raise no_way()
            P = sp.Poly(P, Z)
            if P.degree() == 1:
                rest = tidy(-P.nth(0) / P.LC())
                if not (L == K and R == rest):
                    p.step("Stelle nach {k} um.", eq(K, rest), k=K)
                return self.invert(K, rest, p)
            return self.substitute(P, K, {k: c for (k,), c in P.terms()}, 1, p)
        if len(ks) == 2 and all(is_exp(k, v) for k in ks) and len(sp.Add.make_args(E)) == 2:
            a, b = sp.Add.make_args(E)
            if b.could_extract_minus_sign() is False:
                a, b = b, a
            b = -b
            if a.is_positive and b.is_positive:
                p.step("Bringe je eine Potenz auf jede Seite.", eq(a, b))
                ln = [sp.expand(sp.expand_log(sp.log(s), force=True)) for s in (a, b)]
                ln = [sum(t for t in sp.Add.make_args(s)) for s in ln]
                p.step("Wende auf beiden Seiten ln an. Die Hochzahlen kommen nach vorn.", eq(*ln))
                return self.solve(ln[0], ln[1], p)
        raise no_way()

    def one_base(self, E, ks, p):
        """Alle Exponentialausdrücke als Potenzen von einem schreiben."""
        v = self.v
        pairs = [k.as_base_exp() for k in ks]
        base = min((b for b, _ in pairs), key=lambda b: float(b) if b > 1 else 1e9)
        new = {}
        for k, (b, u) in zip(ks, pairs):
            m = 1 if b == base else exact.log_base(b, base) if b.is_Rational and base.is_Rational else None
            if m is None or not sp.sympify(m).is_Rational:
                return None
            new[k] = sp.expand(u * m)
        slope = [sp.sympify(u).coeff(v) for u in new.values()]
        if any(sp.expand(u - s * v) != 0 or not s.is_Rational for u, s in zip(new.values(), slope)):
            return None
        g = sp.gcd_list(slope)
        g = -abs(g) if all(s < 0 for s in slope) else abs(g)
        K = sp.Pow(base, g * v)
        Z = sp.Symbol("Z_", positive=True)
        F = sp.expand(E.subs({k: Z ** (s / g) for k, s in zip(ks, slope)}))
        if any(b != base for b, _ in pairs):
            p.step("Schreibe alles mit derselben Basis {b}.", eq(sp.Add(*[t.subs(Z, K) for t in sp.Add.make_args(F)]), 0), b=base)
        low = min(int(s / g) for s in slope)
        if low < 0:
            F = sp.expand(F * Z**-low)
            p.step("Multipliziere beide Seiten mit {f}. Dann sind die Brüche weg.", eq(F.subs(Z, K), 0), f=K**-low)
        return sp.Poly(F, Z), K

    def logs(self, E, ks, p):
        v = self.v
        bases = {k.args[1] if isinstance(k, LogB) else sp.E for k in ks}
        rest = E
        parts = []
        for k in ks:
            c = E.coeff(k)
            if not c.is_Integer:
                raise no_way()
            parts.append((c, k.args[0]))
            rest = sp.expand(rest - c * k, log=False)
        if len(bases) != 1 or rest.has(v):
            raise no_way()
        base = bases.pop()
        fixed = [t.as_coeff_Mul() for t in sp.Add.make_args(rest) if t != 0]
        if fixed and all(c.is_Integer and is_log(k) and (k.args[1] if isinstance(k, LogB) else sp.E) == base for c, k in fixed):
            parts += [(c, k.args[0]) for c, k in fixed]
            rest = sp.Integer(0)
        wrap = lambda x: sp.log(x, evaluate=False) if base == sp.E else LogB(x, base)
        inner = sp.Mul(*[a**c for c, a in parts])
        right = -rest
        if right == 0 and any(c < 0 for c, _ in parts):
            up, down = sp.Mul(*[a**c for c, a in parts if c > 0]), sp.Mul(*[a**-c for c, a in parts if c < 0])
            p.step("Fasse die Logarithmen auf jeder Seite zusammen.", eq(wrap(up), wrap(down)))
            p.step("Gleiche Logarithmen haben gleiches Inneres.", eq(up, down))
            return self.solve(up, down, p)
        p.step("Fasse die Logarithmen zusammen: Plus wird mal, minus wird geteilt.", eq(wrap(inner), right))
        return self.invert(wrap(inner), right, p)

    def invert(self, K, c, p):
        """K(f) = c nach f auflösen."""
        v = self.v
        if isinstance(K, sp.Abs):
            f = K.args[0]
            if c.is_negative:
                p.step("Ein Betrag ist nie negativ. Es gibt keine Lösung.", f"{tx(K)} \\geq 0")
                return []
            if c == 0:
                p.step("Ein Betrag ist nur bei 0 gleich 0.", eq(f, 0))
                return self.solve(f, c, p)
            self.probe = self.probe or c.has(v)
            p.step("Das Innere kann positiv oder negativ sein. Rechne beide Fälle.", f"{eq(f, c)}\\quad\\vee\\quad {eq(f, -c)}")
            return self.each([(f, c), (f, sp.expand(-c))], p)
        if K.is_Pow and K.base.has(v) and K.exp.is_Rational:
            n, q = K.exp.q, K.exp.p
            if n % 2 == 0 and c.is_negative:
                p.step("Eine Wurzel ist nie negativ. Es gibt keine Lösung.", f"{tx(K)} \\geq 0")
                return []
            self.probe = True
            left, right = K.base**q, sp.expand(c**n)
            if n == 2:
                p.step("Quadriere beide Seiten.", eq(left, right), eq(f"{at_least(c, ATOM)}^{{2}}", right) if c.is_Add else "")
            else:
                p.step("Nimm beide Seiten hoch {n}.", eq(left, right), n=n)
            return self.solve(left, right, p)
        if is_exp(K, v):
            b, f = K.as_base_exp()
            if c.is_number and not c.is_positive:
                p.step("Eine Potenz mit positiver Basis ist immer größer als 0. Es gibt keine Lösung.", f"{tx(K)}>0")
                return []
            m = exact.log_base(c, b) if c.is_Rational and b.is_Rational else sp.log(c) if b == sp.E else None
            if m is not None and m.is_Rational:
                if b != sp.E or m == 0:
                    p.step("Schreibe die rechte Seite als Potenz derselben Basis.", eq(K, f"{at_least(b, ATOM)}^{{{tx(m)}}}"), eq(f"{at_least(b, ATOM)}^{{{tx(m)}}}", c))
                    p.step("Gleiche Basis, also sind auch die Hochzahlen gleich.", eq(f, m))
                else:
                    p.step("Gleiche Basis, also sind auch die Hochzahlen gleich.", eq(f, m))
                return self.solve(f, m, p)
            if b == sp.E:
                p.step("Wende auf beiden Seiten ln an.", eq(f, sp.log(c)))
                return self.solve(f, sp.log(c), p)
            p.step("Wende auf beiden Seiten ln an. Die Hochzahlen kommen nach vorn.", eq(times([at_least(f, MUL), tx(sp.log(b))]), sp.log(c)))
            p.step("Teile beide Seiten durch {a}.", eq(f, frac(sp.log(c), sp.log(b))), a=sp.log(b))
            return self.solve(f, sp.log(c) / sp.log(b), p)
        if is_log(K):
            b = K.args[1] if isinstance(K, LogB) else sp.E
            right = sp.simplify(b**plain(c))
            p.step("Nimm beide Seiten als Hochzahl von {b}. Das hebt den Logarithmus auf.", eq(K.args[0], f"{at_least(b, ATOM)}^{{{tx(c)}}}", *([right] if latex(right) != f"{at_least(b, ATOM)}^{{{tx(c)}}}" else [])), b=b)
            return self.solve(K.args[0], right, p)
        if isinstance(K, (sp.sin, sp.cos, sp.tan)) and c.is_number:
            return self.angles(K, c, p)
        raise no_way()

    def angles(self, K, c, p):
        self.note(T("Gleichung mit Winkelfunktion"))
        half = sp.pi / TURN[0]
        f, k = sp.expand(K.args[0] / TURN[0]), sp.Symbol("k", integer=True)
        if not isinstance(K, sp.tan) and abs(c) > 1:
            p.step("Sinus und Kosinus liegen immer zwischen −1 und 1. Es gibt keine Lösung.", f"\\left|{tx(c)}\\right|>1")
            return []
        a, b = sp.Wild("a", exclude=[self.v]), sp.Wild("b", exclude=[self.v])
        m = f.match(a * self.v + b)
        if not m or m[a] == 0:
            raise no_way()
        turn = 2 * half
        if isinstance(K, sp.sin):
            u = sp.asin(c) / TURN[0]
            us = [u, half - u]
            p.step("Finde den ersten Winkel mit der Umkehrfunktion.", eq(f, "\\arcsin" + paren(tx(c)), u) if latex(u) != "\\arcsin" + paren(tx(c)) else eq(f, u))
            p.step("Der Sinus hat denselben Wert auch bei {h} minus diesem Winkel.", eq(f, f"{tx(half)}-{at_least(u, MUL)}", us[1]), h=half)
        elif isinstance(K, sp.cos):
            u = sp.acos(c) / TURN[0]
            us = [u, -u]
            p.step("Finde den ersten Winkel mit der Umkehrfunktion.", eq(f, "\\arccos" + paren(tx(c)), u) if latex(u) != "\\arccos" + paren(tx(c)) else eq(f, u))
            p.step("Der Kosinus hat denselben Wert auch beim negativen Winkel.", eq(f, -u))
        else:
            u = sp.atan(c) / TURN[0]
            us, turn = [u], half
            p.step("Finde den ersten Winkel mit der Umkehrfunktion.", eq(f, "\\arctan" + paren(tx(c)), u) if latex(u) != "\\arctan" + paren(tx(c)) else eq(f, u))
        p.step("Das wiederholt sich immer wieder. k steht für jede ganze Zahl.", ",\\quad ".join(eq(f, x + turn * k) for x in dict.fromkeys(us)))
        out = [sp.expand((x + turn * k - m[b]) / m[a]) for x in dict.fromkeys(us)]
        if f != self.v:
            p.step("Löse nach {v} auf.", self.listing(out), v=self.v)
        return out


def strip(d):
    return d.as_coeff_Mul()[1]


def fits(E, v, s):
    """Erfüllt s die Gleichung, und ist dort alles reell erklärt?"""
    for a in E.atoms(sp.log, LogB, sp.Pow):
        inside = a.args[0]
        if inside.has(v) and (is_log(a) or a.exp.is_Rational and a.exp.q % 2 == 0):
            x = plain(inside).subs(v, s)
            if x.is_number and (sp.re(sp.N(x, 30)) < (sp.Float("1e-25") if is_log(a) else -sp.Float("1e-20"))):
                return False
        if a.is_Pow and a.exp.is_negative and inside.has(v) and sp.simplify(inside.subs(v, s)) == 0:
            return False
    r = plain(E).subs(v, s)
    return not r.has(sp.nan, sp.zoo, sp.oo) and same(r, 0)


def fits_near(E, v, x):
    """Gehört der Näherungswert zum Definitionsbereich der Logarithmen?"""
    return all(plain(g.args[0]).subs(v, x).evalf() > -1e-9 for g in E.atoms(sp.log, LogB) if g.args[0].has(v))


def equation(req):
    core = exact.solve(req)
    b = EqBuilder(req["env"], req["angle"])
    TURN[0] = b.turn
    with distribute(False):
        L, R = b.all(req["sides"])
    names = sorted((L - R).free_symbols, key=lambda s: (s.name != "x", s.name))
    if not names:
        raise exact.CalcError("math", core["text"])
    v = names[0]
    ways, title = [], None
    for way in WAYS:
        p, s = Path(), Solver(v, way)
        typed = eq(*req["sides"])
        found = s.solve(L, R, p)
        title = s.kind or T("Gleichung")
        close_equation(p, s, found, L, R, core, typed, len(names) > 1, req["sides"])
        ways.append({"name": WAYS[way], "steps": p.steps})
        if not s.forked:
            ways = ways[:1]
            break
    out = {"ok": True, "title": title, "steps": ways[0]["steps"], "result": core}
    if len(ways) > 1:
        out["ways"] = ways
    return out


def probe_side(e, x, v, value):
    """Eine Seite mit eingesetzter Lösung ausgeschrieben."""
    r = sp.simplify(plain(x).subs(v, value))
    shown = tx(substitute(e, v.name, value))
    if not x.has(v) or r.has(sp.nan, sp.zoo, sp.I) or len(shown) > 160 or squash(shown) == squash(tx(r)):
        return ""
    return f"{shown}={tx(r)}" if len(latex(r)) < 60 else f"{shown} \\approx {tx(sp.N(r, 6))}"


def close_equation(p, s, found, L, R, core, typed, letters, sides):
    v, E = s.v, L - R
    if found == ALL:
        if not core["text"].startswith("Jede reelle"):
            raise lost()
        if s.banned:
            raise no_way()
        return
    k = sp.Symbol("k", integer=True)
    family = any(k in x.free_symbols for x in found)
    if family:
        if not all(fits(E, v, x.subs(k, i)) for x in found for i in (-2, 0, 1, 3)) or not core["families"]:
            raise lost()
        period = [abs(sp.N(x.coeff(k))) for x in found]
        width = max(period)
        dots = {round(float(x.subs(k, i)), 7) for x in found for i in range(-9, 10)}
        if not covers(E, v, dots, float(width)):
            raise lost()
        p.step("Das sind alle Lösungen.", s.listing(found))
        return
    good = [x for x in found if fits(E, v, x)] if not letters else [x for x in found if same(plain(E).subs(v, x), 0)]
    if s.probe:
        for x in found:
            ok = x in good
            tried = [probe_side(e, s_, v, x) for e, s_ in zip(sides, (L, R))]
            at = f"{latex(v)}={tx(x)}"
            if ok:
                p.step("Probe: {a} passt.", probe_tex(L, R, v, x), *tried, a=at)
            elif x in s.banned:
                p.step("{a} ist ausgeschlossen, weil dort ein Nenner 0 wird.", f"{latex(v)} \\neq {tx(x)}", a=at)
            else:
                p.step("Probe: {a} passt nicht und fällt weg.", probe_tex(L, R, v, x), *tried, a=at)
    elif len(good) != len(found):
        raise lost()
    if letters:
        if len(good) != len(core["solutions"]):
            raise lost()
    else:
        good.sort(key=lambda x: float(x.evalf()))
        if not core["text"].startswith("Keine reelle"):
            # SymPy übersieht bei Logarithmen manchmal, dass das Innere negativ wird.
            core["solutions"] = [a for a in core["solutions"] if a["approx"] and fits_near(E, v, float(a["approx"][0]))]
        real = [] if core["text"].startswith("Keine reelle") else [float(a["approx"][0]) for a in core["solutions"]]
        mine = [float(x.evalf(20)) for x in good]
        near = lambda a, b: abs(a - b) <= 1e-8 * max(1, abs(a))
        if core["set"] or core["families"] or not all(any(near(a, b) for b in mine) for a in real):
            raise lost()
        if len(real) != len(mine) and not core["text"].startswith("Näherungen"):
            raise lost()
        if core["text"].startswith("Näherungen"):
            core["solutions"], core["text"] = [exact.short_answer(x) for x in good], ""
    if not good:
        if core["solutions"] and core["text"].startswith("Keine reelle"):
            p.step("Mit komplexen Zahlen geht es weiter: √−1 heißt i.", ",\\quad ".join(f"{latex(v)}_{{{i + 1}}}={a['latex']}" for i, a in enumerate(core["solutions"]) if a["latex"]) or "i^{2}=-1")
        else:
            p.step("Die Gleichung hat keine reelle Lösung.", typed)
    elif s.probe or not ends_with(p, s.listing(good)):
        p.step("Das sind alle Lösungen." if len(good) > 1 else "Das ist die Lösung.", s.listing(good))


T("Das sind alle Lösungen.")
T("Das ist die Lösung.")


def covers(E, v, dots, width):
    """Hat die Gleichung in einer Periode Nullstellen, die in den Familien fehlen?"""
    f = sp.lambdify(v, plain(E), "math")
    n = 720
    xs = [width * (i + 0.37) / n for i in range(n + 1)]
    for a, b in zip(xs, xs[1:]):
        try:
            ya, yb = f(a), f(b)
        except (ValueError, ZeroDivisionError):
            continue
        if ya * yb < 0 and abs(ya) + abs(yb) < 5 and not any(a - 1e-6 <= d <= b + 1e-6 for d in dots):
            return False
    return True


def probe_tex(L, R, v, x):
    def side(s):
        r = plain(s).subs(v, x)
        if r.has(sp.nan, sp.zoo):
            return None
        r = sp.simplify(r)
        return tx(r) if len(latex(r)) < 60 else tx(sp.N(r, 6))
    for g in L.atoms(sp.log, LogB) | R.atoms(sp.log, LogB):
        inside = tidy(plain(g.args[0]).subs(v, x))
        if inside.is_number and inside.is_positive is False:
            return (eq(g.args[0], inside) if g.args[0] != v else f"{latex(v)}={tx(inside)}") + "\\leq 0"
    a, b = side(L), side(R)
    if a is None or b is None:
        return f"{latex(v)}={tx(x)}"
    return f"{a}={b}" if a == b else f"{a} \\neq {b}"


# ---------------------------------------------------------------- Einstieg

TITLES = {"diff": T("Ableitung"), "int": T("Stammfunktion"), "lim": T("Grenzwert"), "sum": T("Summe"), "prod": T("Produkt")}
FN_TITLES = {"ggT": T("Größter gemeinsamer Teiler"), "kgV": T("Kleinstes gemeinsames Vielfaches"), "faktor": T("Zerlegen in Faktoren"), "ausmult": T("Ausmultiplizieren"), "vereinfachen": T("Vereinfachen")}


def title_of(e):
    if e["t"] in TITLES:
        return T("Bestimmtes Integral") if e["t"] == "int" and "lo" in e else TITLES[e["t"]]
    if e["t"] == "fn" and e["n"] in FN_TITLES:
        return FN_TITLES[e["n"]]
    kinds = {n["t"] for n, _ in nodes(e)}
    if e["t"] == "root":
        return T("Wurzel ziehen")
    if kinds & {"div", "mixed"} and not kinds & {"fn", "root", "sym"}:
        return T("Bruchrechnung")
    return T("Prozentrechnung") if "pct" in kinds or any(n.get("of") for n, _ in nodes(e)) else T("Rechnung")


def run(req):
    TURN[0] = sp.Integer(1)
    if req.get("sides"):
        return equation(req)
    e = copy.deepcopy(req["expr"])
    if e["t"] == "store":
        e = e["x"]
    core = exact.calculate({**req, "expr": e})
    title = title_of(e)
    whole = e["t"] == "num" and e["v"].isdigit() and 1 < int(e["v"]) < 10**12
    if whole:
        e, title = fn("faktor", e), T("Primfaktoren")
    p = Path()
    raw = B(req["env"], req["angle"]).build(e)
    if raw.has(sp.Float):
        raise no_way()
    if e["t"] in CALCULUS:
        r = calculus(e, req["env"], req["angle"], p)
    else:
        r = Reckoner(req["env"], req["angle"]).run(copy.deepcopy(e), p)["x"]
    if not p.steps:
        raise nothing()
    if not same(r, raw):
        raise lost()
    goal = exact.calculate({**req, "expr": e})["latex"]
    prime = e["t"] == "fn" and e["n"] == "faktor" and r.is_Integer
    # Der Rechenkern lässt Produkte von Wurzelsummen stehen; der ausgerechnete Wert ist hier der bessere Schluss.
    if not prime and goal and (squash(goal) == squash(tx(e)) or not r.free_symbols and sp.count_ops(r) < sp.count_ops(tidy(raw))):
        core["latex"] = latex(r)
    elif not prime and goal and not r.is_Rational and squash(goal) not in squash(p.steps[-1]["math"]):
        p.step("Schreibe das Ergebnis kürzer.", goal)
    if prime:
        core["latex"] = ("-" if r < 0 else "") + factor_tex(abs(int(r)))
    return {"ok": True, "title": title, "steps": p.steps, "result": core}
