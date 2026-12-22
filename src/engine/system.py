"""Gleichungssysteme: mehrere Gleichungen, mehrere Unbekannte."""
import sympy as sp

from exact import Builder, CalcError, answer, short_answer


def run(req):
    b = Builder(req["env"], req["angle"])
    eqs = [sp.together(left - right) for left, right in (b.all(s) for s in req["systems"])]
    names = sorted(set().union(*(e.free_symbols for e in eqs)), key=lambda s: s.name)
    if not names:
        raise CalcError("math", "In den Gleichungen fehlt eine Unbekannte, zum Beispiel x.")
    out = {"ok": True, "solutions": [], "text": "", "args": {}}
    # Ohne Annahmen an die Buchstaben findet SymPy mehr; reell gefiltert wird danach.
    plain = {s: sp.Symbol(s.name) for s in names}
    eqs = [sp.fraction(e.subs(plain))[0] for e in eqs]
    names = [plain[s] for s in names]
    try:
        found = sp.solve(eqs, names, dict=True)
    except NotImplementedError:
        raise CalcError("noform", "Für dieses System hat Kalkül keine Lösung gefunden.") from None
    if not found:
        out["text"] = "Das System hat keine Lösung."
        return out
    real = [s for s in found if all(is_real(v) for v in s.values())]
    if not real:
        out["text"] = "Keine reelle Lösung."
        return out
    real.sort(key=lambda s: [float(sp.re(v.evalf())) if v.is_number else 0 for v in s.values()])
    out["solutions"] = [[{"name": n.name, "value": show(s[n])} for n in names if n in s] for s in real[:8]]
    free = [n.name for n in names if n not in real[0]]
    if free:
        out["text"] = "Unendlich viele Lösungen, {free} ist frei wählbar."
        out["args"] = {"free": ", ".join(free)}
    return out


def is_real(v):
    return bool(v.free_symbols) or abs(sp.im(v.evalf())) < 1e-12


def show(v):
    v = sp.simplify(v)
    return answer(v) if v.free_symbols else short_answer(v)
