"""Exakte Form der gesuchten Größe einer Formel. Welche Lösungen gelten, hat die Oberfläche schon entschieden."""
import sympy as sp

from exact import Builder, CalcError, answer, latex, log_base, power, tidy


class Filled(Builder):
    """Setzt die Angaben schon beim Bauen ein, damit die Schutzgrenzen für riesige Potenzen greifen."""

    def __init__(self, values):
        super().__init__({"vars": {}, "ans": None}, "rad")
        self.values = values

    def on_sym(self, e):
        return self.values.get(e["n"]) if e["n"] in self.values else super().on_sym(e)

    def on_pow(self, e):
        b, n = self.build(e["b"]), self.build(e["e"])
        if b.is_Rational and n.is_Rational and abs(float(n)) * len(str(max(abs(b.p), b.q))) > 3000:
            raise CalcError("toolarge", "Das Ergebnis ist zu groß.")
        return power(b, n)


def unwieldy(x):
    """Zahlen mit so vielen Stellen zeigt niemand als Bruch, und beim Wurzelziehen würde SymPy sie endlos zerlegen."""
    return any(max(abs(q.p), q.q) > 10**24 for q in x.atoms(sp.Rational)) or x.has(sp.Float)


def undo(e, y, v):
    """Für welche v ist e = y? v kommt in e genau einmal vor."""
    if unwieldy(y):
        return []
    if e == v:
        return [y]
    if e.is_Add or e.is_Mul:
        rest, own = e.as_independent(v, as_Add=e.is_Add)
        if e.is_Mul and rest == 0:
            return []
        return undo(own, y - rest if e.is_Add else y / rest, v)
    if e.is_Pow or isinstance(e, sp.exp):
        base, n = e.as_base_exp()
        if n.has(v):
            return undo(n, log_base(y, base), v) if y.is_positive and base.is_positive and base != 1 else []
        if n.is_Integer and n.p % 2:
            return undo(base, sp.sign(y) * sp.Abs(y) ** (1 / n), v) if y != 0 or n > 0 else []
        if y.is_negative or (y == 0 and n.is_negative):
            return []
        root = y ** (1 / n)
        return [x for r in ([root, -root] if n.is_Integer else [root]) for x in undo(base, r, v)]
    inverse = {sp.sin: lambda: [sp.asin(y), sp.pi - sp.asin(y)], sp.cos: lambda: [sp.acos(y), -sp.acos(y)], sp.tan: lambda: [sp.atan(y), sp.atan(y) + sp.pi]}.get(e.func)
    return [x for r in inverse() for x in undo(e.args[0], r, v)] if inverse else []


def candidates(left, right, v):
    if left.count(v) + right.count(v) == 1:
        return undo(left, right, v) if left.has(v) else undo(right, left, v)
    if not (left - right).is_polynomial(v):
        return []
    poly = sp.Poly(left - right, v)
    simple = poly.degree() <= 2 or (poly.degree() == 4 and not poly.nth(1) and not poly.nth(3))
    return list(sp.roots(poly)) if simple else []


def shown(r):
    """Eine Wurzel mit π bleibt eine Wurzel: √(30/π) statt √30·√π/π."""
    out = answer(tidy(r))
    n = max((p.exp.q for p in r.atoms(sp.Pow) if p.base == sp.pi and p.exp.is_Rational), default=1)
    if n > 1 and r.is_positive:
        inner = sp.powsimp(sp.expand(r**n))
        if inner.subs(sp.pi, 1).is_Rational:
            out["latex"] = latex(sp.Pow(inner, sp.Rational(1, n), evaluate=False))
    return out


def run(req):
    own = Builder(req["env"], req["angle"])
    b = Filled({k: own.build(e) for k, e in req["values"].items()})
    left, right = b.all(req["sides"])
    v = b.build({"t": "sym", "n": req["find"]})
    out = []
    for r in candidates(left, right, v):
        if not r.is_real or r.has(sp.zoo, sp.nan, sp.oo) or unwieldy(r):
            continue
        try:
            b.values = {req["find"]: r}
            out.append(shown(b.build(req["shown"])))
        except CalcError:
            continue
    return {"ok": True, "solutions": out}
