"""Einblick: alles Wissenswerte über einen Wert, der Wert mit vielen Stellen und die Gleichheitsprüfung."""
import json
import math
import sys
import time
from contextlib import contextmanager
from itertools import count, islice, product

import mpmath
import sympy as sp

import exact
from exact import Builder, CalcError, answer, latex, short_answer, symbol, tidy

MOST = 12
TOTAL = 5.0
ROMAN = [(1000, "M"), (900, "CM"), (500, "D"), (400, "CD"), (100, "C"), (90, "XC"), (50, "L"), (40, "XL"), (10, "X"), (9, "IX"), (5, "V"), (4, "IV"), (1, "I")]


def de(text):
    """Kennzeichnet Texte für die Oberfläche; der Test prüft, ob sie übersetzt sind."""
    return text


# Zeitlimits ---------------------------------------------------------------------------------------------------------

class Late(BaseException):
    """Kein Exception, damit SymPy es nicht unterwegs verschluckt."""


@contextmanager
def limit(seconds):
    """Bricht auch mitten in SymPy ab: Die Laufzeit meldet jeden Funktionsaufruf und jeden Schleifendurchgang."""
    watch, end, calls = sys.monitoring, time.monotonic() + seconds, count(1)

    def tick(*_):
        if next(calls) % 64 == 0 and time.monotonic() > end:
            raise Late

    tool = watch.PROFILER_ID
    watch.use_tool_id(tool, "einblick")
    for event in (watch.events.PY_START, watch.events.JUMP):
        watch.register_callback(tool, event, tick)
    try:
        watch.set_events(tool, watch.events.PY_START | watch.events.JUMP)
        yield
    finally:
        watch.set_events(tool, 0)
        watch.free_tool_id(tool)


def part(seconds, f, *a):
    """Ergebnis oder None. Zu langsam und nicht machbar ist hier dasselbe: Der Eintrag fehlt dann."""
    try:
        with limit(seconds):
            return f(*a)
    except (Late, Exception):  # noqa: BLE001
        return None


def neat(r):
    # Brüche bleiben, wie sie sind: tidy macht aus 0,7071067812 stillschweigend √2/2.
    if r.is_Rational:
        return r
    short = part(1.0, tidy, r)
    return r if short is None else short


# Einträge -----------------------------------------------------------------------------------------------------------

def fact(id, name, tex=None, **more):
    return {k: v for k, v in {"id": id, "name": name, "latex": tex, **more}.items() if v is not None}


def value(id, name, r, **more):
    """Eintrag mit einem Wert: exakt und als Näherung, zum Einsetzen."""
    a = short_answer(r)
    return fact(id, name, a["latex"], **{"approx": a["approx"], "use": a["latex"], **more})


def near(v):
    """Zahl für die Oberfläche, die das Format selbst einstellt."""
    return [str(sp.N(v, 16)), "0"]


def listed(items, most):
    return ";\\;".join(items[:most]) + (";\\;\\dots" if len(items) > most else "")


def emit(row):
    if exact.emit:
        exact.emit(json.dumps(row))


# Ganze Zahlen -------------------------------------------------------------------------------------------------------

def is_square(n):
    return n >= 0 and math.isqrt(n) ** 2 == n


def factor_facts(n):
    m = abs(n)
    if sp.isprime(m):
        if m < 1_000_000:
            yield fact("prime", de("Primzahl"), text=de("Ja, die {n}. in der Reihe"), args={"n": str(sp.primepi(m))})
        else:
            yield fact("prime", de("Primzahl"), text=de("Ja, nur durch 1 und sich selbst teilbar"))
        return
    parts = part(1.2, sp.factorint, m)
    if parts is None:
        yield fact("prime", de("Primzahl"), text=de("Nein"))
        return
    tex = " \\cdot ".join(f"{p}^{{{e}}}" if e > 1 else str(p) for p, e in parts.items())
    yield fact("factors", de("Primfaktoren"), ("-" if n < 0 else "") + tex, use=("-" if n < 0 else "") + tex)
    many = math.prod(e + 1 for e in parts.values())
    if many > 5000:
        yield fact("divisors", de("Anzahl der Teiler"), str(many), use=str(many))
        return
    every = [str(d) for d in sp.divisors(m)]
    yield fact("divisors", de("{n} Teiler"), ";\\;".join(every if many <= 24 else [*every[:10], "\\dots", every[-1]]), args={"n": str(many)})


def special_facts(n):
    if n < 2:
        return
    root = math.isqrt(n)
    if root * root == n:
        yield fact("square", de("Quadratzahl"), f"{root}^{{2}}", use=f"{root}^{{2}}")
    cube = int(sp.integer_nthroot(n, 3)[0])
    if cube**3 == n:
        yield fact("cube", de("Kubikzahl"), f"{cube}^{{3}}", use=f"{cube}^{{3}}")
    high = sp.perfect_power(n)
    if high and high[1] > 3:
        yield fact("power", de("Potenz"), f"{high[0]}^{{{high[1]}}}", use=f"{high[0]}^{{{high[1]}}}")
    if n in (6, 28, 496, 8128):
        yield fact("perfect", de("Vollkommene Zahl"), "+".join(map(str, sp.divisors(n)[:-1])), note=de("Summe der eigenen Teiler"))
    k = next(k for k in count(1) if math.factorial(k) >= n)
    if k > 2 and math.factorial(k) == n:
        yield fact("factorial", de("Fakultät"), f"{k}!", use=f"{k}!")
    if n > 2 and (is_square(5 * n * n + 4) or is_square(5 * n * n - 4)):
        k = next(k for k in count(3) if sp.fibonacci(k) >= n)
        yield fact("fibonacci", de("Fibonacci-Zahl"), text=de("Die {n}. in der Reihe"), args={"n": str(k)})
    if n > 5 and is_square(8 * n + 1):
        k = (math.isqrt(8 * n + 1) - 1) // 2
        yield fact("triangle", de("Dreieckszahl"), f"1+2+\\dots+{k}")


def near_primes(n):
    if 2 < n < 10**24:
        yield fact("next", de("Nächste Primzahl"), str(sp.nextprime(n)), note=de("davor {n}"), args={"n": str(sp.prevprime(n))}, use=str(sp.nextprime(n)))


def written_facts(n):
    if n < 0:
        return
    if 1 < n < 2**64:
        yield fact("hex", de("Hexadezimal"), text=f"{n:X}")
    if 1 < n < 2**20:
        yield fact("binary", de("Binär"), text=f"{n:b}")
    if 0 < n < 4000:
        out, rest = "", n
        for v, letters in ROMAN:
            out, rest = out + letters * (rest // v), rest % v
        yield fact("roman", de("Römisch"), text=out)
    if n > 9:
        total = str(sum(map(int, str(n))))
        yield fact("digitsum", de("Quersumme"), total, use=total)


def root_fact(n):
    if n > 1 and not is_square(n) and n < 10**12:
        yield value("root", de("Wurzel"), sp.sqrt(n))


def tiny_facts(n):
    if n == 0:
        yield fact("add", de("Beim Addieren"), "x+0=x")
        yield fact("multiply", de("Beim Malnehmen"), "x\\cdot0=0")
        yield fact("power", de("Als Hochzahl"), "x^{0}=1")
    elif n == 1:
        yield fact("multiply", de("Beim Malnehmen"), "x\\cdot1=x")
        yield fact("prime", de("Primzahl"), text=de("Nein, die kleinste ist 2"))


def big_facts(n):
    size = len(str(abs(n)))
    if size > 10:
        yield fact("length", de("Länge"), text=de("{n} Ziffern"), args={"n": str(size)})
        zeros = size - len(str(abs(n)).rstrip("0"))
        if zeros > 5:
            yield fact("zeros", de("Nullen am Ende"), str(zeros), use=str(zeros))


def radians_fact(r, turn):
    x = r * turn
    if turn != 1 and r != 0 and (x / sp.pi).q <= 24 and abs(r) <= 720:
        yield value("radians", de("Im Bogenmaß"), x)


# Brüche und Dezimalzahlen -------------------------------------------------------------------------------------------

def decimal_tex(text):
    return text.replace(".", "{,}")


def period_fact(r):
    q = r.q
    for p in (2, 5):
        while q % p == 0:
            q //= p
    if q == 1:
        return
    size = sp.n_order(10, q) if q > 1 else 0
    if size > 40:
        yield fact("period", de("Periode"), text=de("{n} Stellen wiederholen sich"), args={"n": str(size)})
        return
    rest, seen, out = abs(r.p) % r.q, {}, ""
    while rest not in seen:
        seen[rest] = len(out)
        out, rest = out + str(rest * 10 // r.q), rest * 10 % r.q
    at = seen[rest]
    yield fact("period", de("Periode"), f"{'-' if r < 0 else ''}{abs(r.p) // r.q}{{,}}{out[:at]}\\overline{{{out[at:]}}}", use=latex(r))


def convergents(r, most=1000):
    """Kettenbruch und Näherungsbrüche einer positiven Zahl."""
    terms = list(islice(sp.continued_fraction_iterator(r), 14))
    return terms, [c for c in sp.continued_fraction_convergents(terms) if 1 < c.q <= most]


def near_fractions(r):
    """Höchstens zwei einfache Brüche: der erste brauchbare und der beste mit kleinem Nenner."""
    size = abs(r)
    if r.is_Rational and r.q <= 20 or r != sp.pi and (r / sp.pi).is_Rational:
        return
    found = [c for c in convergents(size)[1] if c != size and abs(sp.N(c / size - 1, 20)) < sp.Rational(1, 100)]
    if r.is_Rational:
        found = [c for c in found if c.q * 3 < r.q]
    for i, c in enumerate(dict.fromkeys(found[:1] + found[-1:])):
        c = c if r > 0 else -c
        yield fact(f"near{i + 1}", de("Einfacher Bruch"), latex(c), note=de("{e} daneben"), args={"e": near(sp.N(abs(c - r), 6))}, use=latex(c))


def continued_fact(r):
    if r.is_Rational:
        terms = list(sp.continued_fraction_iterator(abs(r)))
        if 2 < len(terms) <= 12:
            yield fact("continued", de("Kettenbruch"), text=f"{'−' if r < 0 else ''}[{terms[0]}; {', '.join(map(str, terms[1:]))}]")
    elif r > 0:
        terms = convergents(r)[0][:8]
        yield fact("continued", de("Kettenbruch"), text=f"[{terms[0]}; {', '.join(map(str, terms[1:]))}, …]")


def scientific_fact(r):
    size = abs(r)
    if sp.Rational(1, 1000) <= size < 10**6:
        return
    e = int(sp.floor(sp.log(size, 10)))
    digits = str(sp.N(r / sp.Integer(10) ** e, 10)).rstrip("0").rstrip(".")
    tex = f"{decimal_tex(digits)}\\cdot10^{{{e}}}"
    exactly = sp.Rational(digits) * sp.Integer(10) ** e == r
    yield fact("scientific", de("Zehnerpotenz"), tex if exactly else f"\\approx {tex}", use=tex if exactly else latex(r))


def ratio_facts(r, typed):
    # 16180339887/10000000000 sagt niemandem etwas.
    if typed and r.q <= 100_000:
        yield fact("fraction", de("Als Bruch"), latex(r), use=latex(r))
    if abs(r.p) > r.q and r.q <= 1000:
        w, p = divmod(abs(r.p), r.q)
        tex = f"{'-' if r < 0 else ''}{w}\\!\\frac{{{p}}}{{{r.q}}}"
        yield fact("mixed", de("Gemischte Zahl"), tex, use=tex)
    if abs(r) <= 10:
        yield fact("percent", de("In Prozent"), approx=near(100 * r), unit="\\,\\%", use=f"{latex(100 * r)}\\%")


def reciprocal_fact(r):
    if r.is_Rational and abs(r.p) > 100_000:
        yield fact("reciprocal", de("Kehrwert"), approx=near(1 / r), use=latex(1 / r))
    else:
        yield value("reciprocal", de("Kehrwert"), sp.radsimp(1 / r))


def time_fact(r):
    seconds = r * 3600
    if 0 < r < 100 and seconds.is_Integer:
        h, m, s = int(seconds) // 3600, int(seconds) // 60 % 60, int(seconds) % 60
        yield fact("time", de("Stunden und Minuten"), text=de("{h} h {m} min {s} s") if s else de("{h} h {m} min"), args={"h": str(h), "m": str(m), "s": str(s)})


# Erkennen -----------------------------------------------------------------------------------------------------------

def simplest(lo, hi):
    """Der Bruch mit dem kleinsten Nenner zwischen lo und hi (0 < lo ≤ hi)."""
    whole_ = int(mpmath.floor(lo))
    if whole_ == lo:
        return sp.Integer(whole_)
    if whole_ + 1 <= hi:
        return sp.Integer(whole_ + 1)
    return whole_ + 1 / simplest(1 / (hi - whole_), 1 / (lo - whole_))


def families():
    """Formen als (hin, zurück): Ist hin(Zahl) ein einfacher Bruch r, dann ist die Zahl zurück(r)."""
    mp = mpmath
    for c in (sp.Integer(1), sp.pi, sp.pi**2, 1 / sp.pi, sp.E, sp.E**2, 1 / sp.E, sp.log(2), sp.log(3), sp.log(10)):
        yield (lambda v, k=mp.mpf(sp.N(c, 60)): v / k), (lambda r, c=c: r * c)
    yield (lambda v: v**2), sp.sqrt
    yield (lambda v: v**3), sp.cbrt
    yield (lambda v: v**2 / mp.pi), (lambda r: sp.sqrt(r * sp.pi))
    yield (lambda v: v**2 * mp.pi), (lambda r: sp.sqrt(r / sp.pi))
    yield (lambda v: mp.exp(v) if v < 12 else None), sp.log
    yield (lambda v: mp.exp(-v) if v < 12 else None), (lambda r: -sp.log(r))
    yield (lambda v: mp.power(10, v) if v < 5 else None), (lambda r: sp.log(r) / sp.log(10))
    yield (lambda v: mp.log(v) if v > 1 else None), sp.exp
    yield (lambda v: -mp.log(v) if v < 1 else None), (lambda r: sp.exp(-r))
    yield (lambda v: mp.log(v, 2) if v > 1 else None), (lambda r: sp.Integer(2) ** r)
    yield (lambda v: mp.asin(v) / mp.pi if v < 1 else None), (lambda r: sp.sin(r * sp.pi, evaluate=r.q <= 12))
    yield (lambda v: mp.atan(v) / mp.pi), (lambda r: sp.tan(r * sp.pi, evaluate=r.q <= 12))
    yield (lambda v: mp.tan(v) if v < 1.5 else None), sp.atan
    yield (lambda v: mp.sin(v) if v < 1.5 else None), sp.asin
    for c in (sp.pi, sp.E, sp.log(2)):
        for a in (-3, -2, -1, 1, 2, 3):
            k = mp.mpf(sp.N(c, 60))
            yield (lambda v, a=a, k=k: (v - a) / k), (lambda r, a=a, c=c: a + r * c)


# So viele Zufallstreffer sind je Form und Zahl höchstens zu erwarten.
CHANCE = 1.5e-6


def rational_guess(lo, hi):
    for there, back in families():
        try:
            a, b = there(lo), there(hi)
        except (ValueError, ZeroDivisionError, OverflowError):
            continue
        if a is None or b is None:
            continue
        a, b = min(a, b), max(a, b)
        if a <= 0 <= b:
            continue
        sign = 1 if a > 0 else -1
        r = simplest(*sorted((abs(a), abs(b))))
        chance = float((b - a) * r.q**2)
        if chance < CHANCE:
            yield chance, lambda back=back, r=sign * r: back(r)


def quadratic_guess(lo, hi, squared):
    """Lösung einer Gleichung a·z² + b·z + c = 0 mit kleinen ganzen Zahlen; z ist die Zahl selbst oder ihr Quadrat."""
    lo, hi = (lo**2, hi**2) if squared else (lo, hi)
    mid, most = (lo + hi) / 2, 12
    for a in range(1, most + 1):
        for b in range(-most, most + 1):
            y = a * mid**2 + b * mid
            c = -int(mpmath.nint(y))
            wide = abs(2 * a * mid + b) * (hi - lo) / 2
            if b == 0 or abs(c) > most or abs(y + c) > wide * mpmath.mpf(1.01) or is_square(b * b - 4 * a * c):
                continue
            chance = float(4 * wide * a * abs(b))
            if chance >= CHANCE:
                continue
            roots = [(-b + s * sp.sqrt(b * b - 4 * a * c)) / (2 * a) for s in (1, -1)]
            z = min(roots, key=lambda r: abs(float(r) - float(mid)))
            yield chance, lambda z=z: sp.sqrtdenest(sp.sqrt(z)) if squared else sp.radsimp(z)


def recognize(v, ulp):
    """Wahrscheinliche exakte Form einer Dezimalzahl, deren letzte Stelle `ulp` wert ist; sonst None."""
    with mpmath.workdps(60):
        size = mpmath.mpf(abs(v).p) / abs(v).q
        # Die letzte Stelle kann gerundet oder abgeschnitten sein.
        lo, hi = size - mpmath.mpf(ulp.p) / ulp.q / 2, size + mpmath.mpf(ulp.p) / ulp.q
        if lo <= 0 or (hi - lo) / size > 1e-5:
            return None
        found = sorted([*rational_guess(lo, hi), *quadratic_guess(lo, hi, False), *quadratic_guess(lo, hi, True)], key=lambda g: g[0])
        for _, make in found[:4]:
            form = make()
            if form != abs(v) and lo <= mpmath.mpf(sp.N(form, 50)) <= hi:
                return form if v > 0 else -form
    return None


def typed_number(e, env):
    """Die eingetippte Dezimalzahl samt Wert ihrer letzten Stelle, auch hinter Ans, einer Variablen oder einem Minus."""
    if e["t"] == "neg":
        got = typed_number(e["x"], env)
        return got and (-got[0], got[1])
    if e["t"] in ("ans", "var"):
        stored = env.get("ans") if e["t"] == "ans" else env["vars"].get(e["n"])
        return typed_number(stored, {"vars": {}, "ans": None}) if stored else None
    if e["t"] == "num" and "." in e["v"]:
        return sp.Rational(e["v"]), sp.Rational(1, 10 ** len(e["v"].split(".")[1]))
    return None


def guess_fact(typed):
    form = typed and recognize(*typed)
    if form:
        form = min((form, sp.together(form)), key=lambda f: len(latex(f)))
        yield fact("guess", de("Vermutlich"), latex(form), guess=True, use=latex(form), note=de("passt auf alle Stellen"))


# Wurzeln, π und komplexe Zahlen --------------------------------------------------------------------------------------

def form_fact(r):
    forms = [f(r) for f in (sp.sqrtdenest, sp.simplify, sp.logcombine)]
    best = min(forms, key=sp.count_ops)
    if best != r and sp.count_ops(best) <= sp.count_ops(r) and latex(best) != latex(r):
        yield value("form", de("Andere Form"), best)


def degrees_fact(r, e, turn):
    share = r / sp.pi
    if turn == 1 and share.is_Rational and share.q <= 360:
        yield fact("degrees", de("In Grad"), latex(180 * share) + "^{\\circ}", use=latex(180 * share) + "^{\\circ}")
        if share.q in (1, 2, 3, 4, 5, 6, 12):
            yield fact("trig", de("Sinus und Kosinus"), f"{latex(sp.sin(r))};\\;{latex(sp.cos(r))}")
    elif turn == 1 and e["t"] == "fn" and e["n"].startswith("arc"):
        yield fact("degrees", de("In Grad"), approx=near(180 * share), unit="^{\\circ}", use=latex(180 * share) + "^{\\circ}")
    elif turn != 1 and e["t"] == "fn" and e["n"].startswith("arc"):
        yield value("radians", de("Im Bogenmaß"), sp.simplify(r * turn))


def squared_fact(r):
    square = sp.expand(r**2)
    if square.is_Rational:
        yield value("squared", de("Zum Quadrat"), square)


def polynomial_fact(r):
    x = sp.Symbol("x")
    if r.is_algebraic:
        p = sp.minimal_polynomial(r, x)
        if sp.degree(p, x) <= 8 and len(latex(p)) < 80:
            yield fact("polynomial", de("Löst die Gleichung"), latex(p) + "=0")


def nature_fact(r):
    if r.is_transcendental or r.atoms(sp.NumberSymbol) == {sp.pi} and (r / sp.pi).is_Rational:
        yield fact("nature", de("Art der Zahl"), text=de("Transzendent, löst keine Gleichung mit ganzen Zahlen"))
    elif r.is_irrational or r.is_algebraic:
        yield fact("nature", de("Art der Zahl"), text=de("Irrational, die Stellen wiederholen sich nie"))


def complex_facts(r, turn):
    re, im = r.as_real_imag()
    size, angle = tidy(sp.simplify(sp.Abs(r))), sp.arg(r)
    yield value("modulus", de("Betrag"), size)
    unit = {sp.pi / 180: "^{\\circ}", sp.pi / 200: "\\,\\text{gon}"}.get(turn, "")
    share = sp.simplify(angle / turn)
    simple = (angle / sp.pi).is_Rational
    if simple:
        yield fact("argument", de("Winkel"), latex(share) + unit, use=latex(share))
        yield fact("polar", de("Polarform"), latex(size * sp.exp(sp.I * angle, evaluate=False)), use=latex(size * sp.exp(sp.I * angle, evaluate=False)))
    else:
        yield fact("argument", de("Winkel"), approx=near(share), unit=unit or None, use=latex(share))
        shown = str(sp.N(angle, 6)).rstrip("0")
        yield fact("polar", de("Polarform"), f"{'' if size == 1 else latex(size)}e^{{{decimal_tex(shown)}i}}", use=latex(r))
    yield value("conjugate", de("Konjugiert"), sp.conjugate(r))
    if re != 0:
        yield value("realpart", de("Realteil"), re)
    yield value("imaginary", de("Imaginärteil"), im)
    yield value("squared", de("Zum Quadrat"), sp.expand(r**2))


# Terme --------------------------------------------------------------------------------------------------------------

def differs(new, old):
    return new != old and len(latex(new)) < 160


def factored(f, _x):
    g = sp.factor(f)
    if differs(g, f):
        yield fact("factored", de("Faktorisiert"), latex(g), use=latex(g))


def expanded(f, _x):
    # Erst die Größe abschätzen: (x+1)^60 will niemand lesen.
    if f.is_polynomial() and sp.total_degree(f) > 24 or sp.fraction(sp.together(f))[1].free_symbols:
        return
    g = sp.expand(f)
    if differs(g, f):
        yield fact("expanded", de("Ausmultipliziert"), latex(g), use=latex(g))


def simplified(f, _x):
    g = sp.simplify(f)
    if differs(g, f) and differs(g, sp.factor(f)) and differs(g, sp.expand(f)) and sp.count_ops(g) < sp.count_ops(f):
        yield fact("simplified", de("Einfacher"), latex(g), use=latex(g))


def solutions(eq, x):
    """Gleichung = 0 über den Löser des Rechenkerns, der schon alle Sonderfälle kennt."""
    top, bottom = sp.fraction(sp.together(eq))
    if top.is_polynomial(x) and all(c.is_Rational for c in sp.Poly(top, x).coeffs()):
        if not sp.Poly(top, x).degree():
            return []
        return [r for r in dict.fromkeys(sp.real_roots(sp.Poly(top, x))) if sp.simplify(bottom.subs(x, r)) != 0]
    found = sp.solveset(eq, x, sp.S.Reals)
    if isinstance(found, sp.FiniteSet):
        return sorted((sp.simplify(r) for r in found), key=float)
    if found is sp.S.EmptySet:
        return []
    return found


def shown(r):
    """Zahl in einer Liste oder einem Punkt: exakt, wenn das kurz ist."""
    r = sp.simplify(r)
    if r.has(sp.CRootOf) or len(latex(r)) > 30:
        return decimal_tex("\\approx " + str(sp.N(r, 6)).rstrip("0").rstrip("."))
    return latex(r)


def family(found, name=""):
    """Unendlich viele Lösungen wie x = π/2 + kπ."""
    k = sp.Symbol("k", integer=True)
    parts = list(found.args) if isinstance(found, sp.Union) else [found]
    if not all(isinstance(p, sp.ImageSet) and p.base_set is sp.S.Integers for p in parts):
        return None
    terms = [sp.expand(p.lamda(k)) for p in parts]
    if len(terms) == 2:
        # 2πk und 2πk + π ist einfach πk.
        turn, offset = terms[0].coeff(k), sorted((t.subs(k, 0) for t in terms), key=float)
        if turn == terms[1].coeff(k) and sp.simplify(offset[1] - offset[0] - turn / 2) == 0:
            terms = [turn / 2 * k + offset[0]]
    return listed([name + latex(t) for t in terms], 6)


def zeros(f, x):
    if len(f.free_symbols) > 1:
        plain = {s: sp.Symbol(s.name) for s in f.free_symbols}
        found = sp.solve(f.subs(plain), plain[x])
        if found and len(found) < 4 and all(len(latex(r)) < 90 for r in found):
            yield fact("zeros", de("Null für"), listed([f"{x.name}={latex(r)}" for r in found], 3))
        return
    found = solutions(f, x)
    if isinstance(found, list):
        if not found:
            yield fact("zeros", de("Nullstellen"), text=de("Keine"))
        else:
            yield fact("zeros", de("Nullstellen") if len(found) > 1 else de("Nullstelle"), listed([shown(r) for r in found], 8), use=short_answer(found[0])["latex"] if len(found) == 1 else None)
    elif tex := family(found):
        yield fact("zeros", de("Nullstellen"), tex, note=de("k ist jede ganze Zahl"))


def turning(f, x):
    """Hoch-, Tief- und Wendepunkte: Stellen, an denen die Ableitung das Vorzeichen wechselt."""
    if len(f.free_symbols) > 1:
        return
    kinds = {"maximum": [], "minimum": [], "inflection": []}
    for order in (1, 2):
        d = sp.diff(f, x, order)
        spots = solutions(d, x)
        if not isinstance(spots, list) or len(spots) > 12:
            continue
        flat = [float(s) for s in spots]
        step = min([b - a for a, b in zip(flat, flat[1:])] + [1e-2]) / 4
        slope = sp.lambdify(x, d, "mpmath")
        for r, at in zip(spots, flat):
            try:
                before, after = slope(at - step), slope(at + step)
            except (ValueError, ZeroDivisionError):
                continue
            if mpmath.im(before) or mpmath.im(after) or before * after >= 0:
                continue
            kind = "inflection" if order == 2 else "maximum" if before > 0 else "minimum"
            kinds[kind].append(f"({shown(r)} \\mid {shown(f.subs(x, r))})")
    names = {"maximum": (de("Hochpunkt"), de("Hochpunkte")), "minimum": (de("Tiefpunkt"), de("Tiefpunkte")), "inflection": (de("Wendepunkt"), de("Wendepunkte"))}
    for kind, spots in kinds.items():
        if spots:
            yield fact(kind, names[kind][len(spots) > 1], listed(spots, 4))


def derivative(f, x):
    d = sp.diff(f, x)
    d = min((d, sp.factor_terms(d), sp.factor(d) if f.is_rational_function(x) and not f.is_polynomial(x) else d), key=sp.count_ops)
    if len(latex(d)) < 200:
        yield fact("derivative", de("Ableitung"), latex(d), use=latex(d))


# Was man ins Rechenfeld einsetzen kann; erf und Ähnliches kennt es nicht.
KNOWN = (sp.log, sp.exp, sp.Abs, sp.functions.elementary.trigonometric.TrigonometricFunction, sp.functions.elementary.trigonometric.InverseTrigonometricFunction,
         sp.functions.elementary.hyperbolic.HyperbolicFunction, sp.functions.elementary.hyperbolic.InverseHyperbolicFunction)


def integral(f, x):
    g, old = sp.integrate(f, x), f.atoms(sp.log)
    g = g.replace(lambda n: isinstance(n, sp.log) and n not in old and not n.args[0].is_positive, lambda n: sp.log(sp.Abs(n.args[0])))
    if not g.has(sp.Integral, sp.Piecewise) and len(latex(g)) < 200:
        yield fact("integral", de("Stammfunktion"), latex(g) + "+C", use=latex(g) if all(isinstance(h, KNOWN) for h in g.atoms(sp.Function)) else None)


def region(s, x):
    """Zahlenbereich so, wie man ihn schreibt: x ≠ 2 oder x ≥ 1."""
    rest = sp.S.Reals - s
    if isinstance(rest, sp.FiniteSet):
        return ";\\;".join(f"{x.name} \\neq {latex(r)}" for r in rest)
    if isinstance(s, sp.Interval) and s.start.is_finite and s.end.is_finite:
        return f"{latex(s.start)} {'<' if s.left_open else '\\leq'} {x.name} {'<' if s.right_open else '\\leq'} {latex(s.end)}"
    if isinstance(s, sp.Interval):
        if s.start.is_finite:
            return f"{x.name} {'>' if s.left_open else '\\geq'} {latex(s.start)}"
        return f"{x.name} {'<' if s.right_open else '\\leq'} {latex(s.end)}"
    return latex(s)


def domain(f, x):
    s = sp.calculus.util.continuous_domain(f, x, sp.S.Reals)
    if s != sp.S.Reals and s is not sp.S.EmptySet and not s.has(sp.ConditionSet, sp.ImageSet):
        yield fact("domain", de("Definiert für"), region(s, x))


def ends(f, x):
    for id, name, to in (("right", de("Für große {x}"), sp.oo), ("left", de("Für sehr negative {x}"), -sp.oo)):
        if real_value(f, {x: 10_000 if to is sp.oo else -10_000}) is None:
            continue
        r = sp.limit(f, x, to)
        if not r.has(sp.AccumBounds, sp.Limit, sp.nan, sp.I, sp.zoo):
            yield fact(id, name, latex(r), args={"x": x.name}, note=de("Grenzwert"), use=latex(r) if r.is_finite else None)


def symmetry(f, x):
    if f.is_polynomial(x) or f.has(sp.sin, sp.cos, sp.tan, sp.exp, sp.Abs) or f.is_rational_function(x):
        if sp.simplify(f.subs(x, -x) - f) == 0:
            yield fact("symmetry", de("Symmetrie"), text=de("Gespiegelt an der y-Achse, gerade"))
        elif sp.simplify(f.subs(x, -x) + f) == 0:
            yield fact("symmetry", de("Symmetrie"), text=de("Gedreht um den Ursprung, ungerade"))


def period(f, x):
    p = sp.periodicity(f, x)
    if p:
        yield value("period", de("Wiederholt sich alle"), p)
        s = sp.calculus.util.function_range(f, x, sp.Interval(0, p))
        if isinstance(s, sp.Interval) and s != sp.S.Reals:
            yield fact("range", de("Wertebereich"), region(s, sp.Symbol("y")))


def main_symbol(names):
    return sorted(names, key=lambda s: (s.name != "x", s.name))[0]


# Ablauf -------------------------------------------------------------------------------------------------------------

def plan(r, req, turn):
    """Art des Werts und die Teile, die ihn erklären, das Wichtigste zuerst: (Sekunden, Funktion, Werte)."""
    e = req["expr"]
    if r.free_symbols:
        x = main_symbol(r.free_symbols)
        steps = [(0.7, factored), (0.6, expanded), (0.6, simplified), (0.9, zeros), (0.9, turning), (0.5, derivative), (0.9, integral),
                 (0.6, domain), (0.8, period), (0.7, ends), (0.4, symmetry)]
        return "term", [(s, f, r, x) for s, f in steps]
    if not r.is_finite:
        return "infinite", [(0.1, lambda: [fact("infinite", de("Unendlich"), text=de("Keine Zahl, sondern: wächst über jede Grenze"))])]
    typed = typed_number(e, req["env"])
    if r.has(sp.Float):
        known = sp.Rational(str(sp.N(r, 13))) if r.is_real else None
        rows = [(1.0, guess_fact, (known, sp.Rational(1, 10**11) * sp.Integer(10) ** max(0, int(sp.floor(sp.log(abs(known), 10)))))), (0.4, near_fractions, known), (0.4, scientific_fact, known)] if known else []
        return ("real" if r.is_real else "complex"), rows
    if r.is_Integer:
        n = int(r)
        if abs(n) < 2:
            return "integer", [(0.4, tiny_facts, abs(n)), (0.4, written_facts, n)]
        return "integer", [(0.4, big_facts, n), (0.5, radians_fact, r, turn), (1.8, factor_facts, n), (0.4, special_facts, n), (0.4, near_primes, n), (0.3, root_fact, n), (0.4, written_facts, n)]
    if r.is_Rational:
        return "rational", [(1.2, guess_fact, typed), (0.4, ratio_facts, r, typed is not None), (0.3, period_fact, r), (0.4, near_fractions, r), (0.3, time_fact, r),
                            (0.4, scientific_fact, r), (0.5, radians_fact, r, turn), (0.4, reciprocal_fact, r), (0.4, continued_fact, r)]
    if r.is_real or sp.im(r) == 0:
        return "real", [(0.6, form_fact, r), (0.3, degrees_fact, r, e, turn), (0.3, squared_fact, r), (0.8, polynomial_fact, r), (0.5, near_fractions, r),
                        (0.4, reciprocal_fact, r), (0.5, continued_fact, r), (0.3, scientific_fact, r), (0.3, nature_fact, r)]
    return "complex", [(1.2, complex_facts, r, turn), (0.8, polynomial_fact, r), (0.4, reciprocal_fact, r)]


def collect(steps, out):
    """Führt die Teile nacheinander aus und meldet jeden Eintrag sofort. Was fertig ist, bleibt auch bei einem Abbruch."""
    end = time.monotonic() + TOTAL
    for seconds, f, *a in steps:
        left = min(seconds, end - time.monotonic())
        if left <= 0:
            break
        rows = []

        def fill(rows=rows, f=f, a=a):
            for row in f(*a):
                rows.append(row)

        # factorint hat sein eigenes Limit, Limits lassen sich nicht schachteln.
        if f is factor_facts:
            fill()
        else:
            part(left, fill)
        for row in rows[: MOST - len(out["facts"])]:
            out["facts"].append(row)
            emit({"fact": row})
    return out


def facts(req):
    b = Builder(req["env"], req["angle"])
    r = b.build(req["expr"])
    r = neat(r)
    if r in (sp.zoo, sp.nan) or r.has(sp.nan, sp.zoo):
        raise CalcError("math", "Das Ergebnis ist nicht definiert.")
    kind, steps = plan(r, req, b.turn)
    out = {"ok": True, "kind": kind, "value": answer(r), "decimal": typed_number(req["expr"], req["env"]) is not None, "facts": []}
    if kind == "term":
        out["variable"] = main_symbol(r.free_symbols).name
    emit(out)
    collect(steps, out)
    if not out["facts"]:
        row = fact("none", de("Besonderes"), text=de("Dazu hat Kalkül nichts Einfaches gefunden"))
        out["facts"].append(row)
        emit({"fact": row})
    return out


# Viele Stellen ------------------------------------------------------------------------------------------------------

def cut(r, places):
    """Zahl mit `places` Nachkommastellen, abgeschnitten statt gerundet: Jede gezeigte Stelle stimmt."""
    size = abs(r)
    ends_ = False
    if r.is_Rational:
        scaled, rest = divmod(size.p * 10**places, size.q)
        ends_ = rest == 0
    else:
        before = max(0, int(sp.floor(sp.log(sp.N(size, 15), 10)))) + 1
        need = before + places + 12
        with mpmath.workdps(need + 5):
            scaled = int(mpmath.floor(mpmath.mpf(sp.N(size, need, maxn=need + 60)._mpf_) * mpmath.mpf(10) ** places))
    text = str(scaled).rjust(places + 1, "0")
    after = text[len(text) - places:]
    return {"sign": "-" if r < 0 else "", "whole": text[: len(text) - places], "digits": after.rstrip("0") if ends_ else after, "ends": ends_}


def digits(req):
    r = neat(Builder(req["env"], req["angle"]).build(req["expr"]))
    if r.free_symbols:
        raise CalcError("math", "Viele Stellen gibt es nur für eine Zahl, nicht für einen Term.")
    if not r.is_finite:
        raise CalcError("math", "Unendlich hat keine Stellen.")
    if r.has(sp.Float):
        raise CalcError("math", "Diesen Wert kennt Kalkül nur als Näherung, mehr Stellen gibt es nicht.")
    places = max(1, min(5000, int(req["count"])))
    old = sys.get_int_max_str_digits()
    sys.set_int_max_str_digits(0)
    try:
        re, im = (r, sp.S.Zero) if r.is_real else r.as_real_imag()
        return {"ok": True, "count": places, "parts": [cut(re, places)] + ([cut(im, places)] if im != 0 else [])}
    finally:
        sys.set_int_max_str_digits(old)


# Gleichheitsprüfung -------------------------------------------------------------------------------------------------

def check(req):
    b = Builder(req["env"], req["angle"])
    left, right = b.all(req["sides"])
    names = sorted(left.free_symbols | right.free_symbols, key=lambda s: (s.name != "x", s.name))
    return check_terms(left, right, names) if names else check_numbers(left, right)


def verdict(kind, title, rows, **more):
    return {"ok": True, "kind": "check", "verdict": kind, "title": title, "facts": [r for r in rows if r], **more}


def sides(left, right):
    return [value("leftside", de("Linke Seite"), left), value("rightside", de("Rechte Seite"), right)]


def check_numbers(left, right):
    left, right = neat(left), neat(right)
    for s in (left, right):
        answer(s)  # meldet nicht definierte Werte
    if left.has(sp.oo, -sp.oo) or right.has(sp.oo, -sp.oo):
        return verdict("true" if left == right else "false", de("Stimmt") if left == right else de("Stimmt nicht"), sides(left, right))
    gap = left - right
    size = abs(sp.N(gap, 20))
    scale = max(abs(sp.N(left, 15)), abs(sp.N(right, 15)), 1e-30)
    rough = gap.has(sp.Float)
    if size > scale * (1e-11 if rough else 1e-17):
        gap = neat(gap)
        rows = sides(left, right) + [value("difference", de("Unterschied"), gap)]
        places = next((n for n in range(9, 0, -1) if size < scale and round(float(size), n) == 0 and near_equal(left, right, n)), 0) if gap.is_real else 0
        if places:
            rows.append(fact("rounded", de("Gerundet gleich"), text=de("bis {n} Stellen nach dem Komma"), args={"n": str(places)}))
        return verdict("false", de("Stimmt nicht"), rows)
    if not rough and (gap == 0 or part(1.5, lambda: sp.simplify(gap) == 0 or gap.equals(0) or sp.expand_log(gap, force=True) == 0)):
        return verdict("true", de("Stimmt"), sides(left, right))
    return verdict("likely", de("Stimmt vermutlich"), [*sides(left, right), fact("tested", de("Geprüft"), text=de("gleich, so weit Kalkül die Stellen kennt"))])


def near_equal(a, b, n):
    """Gleich, wenn beide auf n Stellen kaufmännisch gerundet werden?"""
    return sp.floor(sp.N(a, 25) * 10**n + sp.Rational(1, 2)) == sp.floor(sp.N(b, 25) * 10**n + sp.Rational(1, 2))


SIMPLE = [sp.Integer(1), sp.Integer(2), sp.Integer(-1), sp.Integer(3), sp.Rational(1, 2), sp.Integer(0), sp.Integer(-2), sp.Integer(5)]
# Krumme Werte, damit etwas wie sin(πx) = 0 nicht durch lauter ganze Zahlen als immer wahr gilt.
ODD = [sp.Rational(739, 1000), sp.Rational(-1613, 1000), sp.Rational(2718, 997), sp.Rational(-317, 1009), sp.Rational(5501, 613), sp.Rational(71, 1013)]


def real_value(e, at):
    try:
        v = sp.N(e.subs(at), 20)
    except (ArithmeticError, ValueError, TypeError):
        return None
    return v if v.is_number and v.is_finite and v.is_real else None


def trials(left, right, names):
    """Setzt Zahlen ein: (gleich, verschieden, nur eine Seite definiert), verschieden mit der einfachsten Belegung zuerst."""
    simple = sorted(product(range(len(SIMPLE)), repeat=len(names)), key=lambda c: (sum(c), max(c)))[:24] if len(names) < 5 else [(0,) * len(names), (1,) * len(names)]
    spots = [[SIMPLE[i] for i in c] for c in simple] + [[ODD[(i * (k + 1) + k) % len(ODD)] for k in range(len(names))] for i in range(len(ODD))]
    same, other, half = [], [], []
    for spot in spots:
        at = dict(zip(names, spot))
        a, b = real_value(left, at), real_value(right, at)
        if a is None and b is None:
            continue
        if a is None or b is None:
            half.append(at)
        elif abs(a - b) <= max(abs(a), abs(b), sp.Float(1e-30)) * 1e-13:
            same.append(at)
        else:
            other.append(at)
        if len(other) > 2:
            break
    return same, other, half


def proven(left, right, positive):
    gap = left - right
    if positive:
        gap = gap.subs({s: sp.Symbol(s.name, positive=True) for s in gap.free_symbols})
    return any(f(gap) == 0 for f in (sp.expand, sp.simplify, sp.trigsimp, lambda g: sp.simplify(sp.expand(sp.expand_log(sp.expand_trig(g), force=positive)))))


def where(left, right, names):
    """Für welche Zahlen beide Seiten überhaupt einen Wert haben."""
    if len(names) == 1:
        s = sp.calculus.util.continuous_domain(left, names[0], sp.S.Reals) & sp.calculus.util.continuous_domain(right, names[0], sp.S.Reals)
        return None if s == sp.S.Reals or s.has(sp.ConditionSet, sp.ImageSet, sp.Complement) else region(s, names[0])
    bottoms = [f for e in (left, right) for f in sp.factor_list(sp.fraction(sp.together(e))[1])[1]]
    return ";\\;".join(dict.fromkeys(f"{latex(f)} \\neq 0" for f, _ in bottoms if f.free_symbols)) or None


def check_terms(left, right, names):
    tried = part(1.5, trials, left, right, names)
    if tried is None:
        raise CalcError("noform", "Diese Gleichung konnte Kalkül nicht prüfen.")
    same, other, half = tried
    if other:
        return check_open(left, right, names, other[0])
    if len(same) < 3:
        return check_open(left, right, names, None)
    spot = part(0.8, where, left, right, names)
    rows = [spot and fact("where", de("Wo beides definiert ist"), spot)]
    short = part(0.8, lambda: min((sp.expand(left), sp.factor(left), sp.simplify(left), right), key=lambda e: len(latex(e))))
    if short is not None:
        rows.append(fact("common", de("Beide Seiten sind"), latex(short), use=latex(short)))
    at = next((a for a in same[1:] if real_value(left, a)), same[0])
    rows.append(fact("probe", de("Probe mit"), places(at), note=de("beide Seiten {v}"), args={"v": near(real_value(left, at))}))
    if part(2.0, proven, left, right, bool(half)):
        return verdict("always", de("Stimmt immer"), rows)
    return verdict("likely", de("Stimmt vermutlich immer"), [*rows, fact("tested", de("Geprüft"), text=de("mit {n} verschiedenen Zahlen"), args={"n": str(len(same))})])


def places(at):
    return ";\\;".join(f"{s.name}={latex(v)}" for s, v in at.items())


def counter(left, right, at):
    if not at:
        return []
    a, b = (part(0.5, lambda e=e: sp.simplify(e.subs(at))) for e in (left, right))
    if a is None or b is None:
        return []
    return [fact("counter", de("Gegenbeispiel"), places(at)), *sides(a, b)]


NEVER = de("Keine reelle Lösung")


def isolated(left, gap, free):
    """y = 2x + 1: Eine Unbekannte, die nur einfach und mit fester Zahl davor vorkommt, lässt sich ohne Einschränkung auflösen."""
    order = sorted(free, key=lambda s: (s != left, s.name != "y", s.name))
    if left not in free and not any(s.name == "y" for s in free):
        order.reverse()
    for s in order:
        c = sp.diff(gap, s)
        if c.is_number and c != 0:
            return s.name, latex(sp.expand(s - gap / c))
    return None


def check_open(left, right, names, at):
    """Nicht immer wahr: Für welche Zahlen dann?"""
    against = counter(left, right, at)
    gap = part(0.8, lambda: sp.factor(sp.expand(left - right)))
    rest = [fact("gap", de("Linke minus rechte Seite"), latex(gap), use=latex(gap))] if gap is not None and len(latex(gap)) < 120 else []
    if len(names) > 1:
        plain = part(0.8, lambda: sp.expand(left - right))
        free = plain.free_symbols if plain is not None and at else set(names)
        if not free:
            return verdict("never", NEVER, against + rest)
        if len(free) > 1:
            goal = isolated(left, plain, free) if at else None
            if goal is None:
                return verdict("false", de("Stimmt nicht immer"), against + rest)
            s, tex = goal
            return verdict("some", de("Gilt nur für"), [fact("solution", de("Aufgelöst"), f"{s}={tex}", use=tex), *against, *rest], latex=f"{s}={tex}")
        names = sorted(free, key=lambda s: s.name)
        left, right = plain, sp.Integer(0)
    x = names[0]
    found = part(2.0, solutions, left - right, x)
    if isinstance(found, list):
        found = [r for r in found if real_value(left, {x: r}) is not None]
        if not found:
            return verdict("never", NEVER, [*against, *rest, fact("reals", de("Lösungen"), text=de("Keine reelle Zahl passt"))])
        rows = [value("solution", de("Lösung"), r) for r in found[:4]]
        return verdict("some", de("Gilt nur für"), rows + against + rest, latex=listed([f"{x.name}={shown(r)}" if "approx" not in shown(r) else f"{x.name}{shown(r)}" for r in found], 4))
    if found is not None:
        tex = part(0.5, family, found, f"{x.name}=")
        if tex:
            return verdict("some", de("Gilt nur für"), [fact("whole", de("Dabei gilt"), text=de("k ist jede ganze Zahl")), *against, *rest], latex=tex)
        if not found.has(sp.ConditionSet, sp.ImageSet):
            return verdict("some", de("Gilt nur für"), against + rest, latex=region(found, x))
    near_ = part(1.5, exact.search_roots, left - right, x)
    if near_:
        rows = [fact("solution", de("Lösung"), approx=near(r), use=decimal_tex(f"{r:.10f}".rstrip("0").rstrip("."))) for r in near_[:4]]
        note = fact("more", de("Hinweis"), text=de("Näherungen, es kann weitere Lösungen geben"))
        return verdict("some", de("Gilt nur für"), [*rows, *against, note], latex=listed([decimal_tex(f"{x.name}\\approx {r:.6g}") for r in near_], 4))
    return verdict("false", de("Stimmt nicht"), against + rest)


def guess(req):
    return {"ok": True, "facts": list(guess_fact(typed_number(req["expr"], req["env"])))}


def run(req):
    return {"facts": facts, "digits": digits, "check": check, "guess": guess}[req["what"]](req)
