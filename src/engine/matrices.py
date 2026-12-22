"""Rechnen mit zwei Matrizen."""
import sympy as sp

from exact import CalcError, rows


def read(cells):
    try:
        return sp.Matrix([[sp.Rational(c) for c in row] for row in cells])
    except (TypeError, ValueError, ZeroDivisionError):
        raise CalcError("syntax", "In jedes Feld gehört eine Zahl, zum Beispiel 3, -0,5 oder 2/3.") from None


def run(req):
    op, a = req["op"], read(req["a"])
    if op == "rref":
        return {"ok": True, "rows": rows(a.rref()[0])}
    b = read(req["b"])
    if op in ("add", "sub"):
        if a.shape != b.shape:
            raise CalcError("math", "Dafür müssen A und B gleich groß sein.")
        r = a + b if op == "add" else a - b
    elif op == "mul":
        if a.cols != b.rows:
            raise CalcError("math", "Dafür braucht B so viele Zeilen, wie A Spalten hat.")
        r = a * b
    else:
        if a.rows != a.cols or a.rows != b.rows:
            raise CalcError("math", "Dafür muss A quadratisch sein und B gleich viele Zeilen haben.")
        if a.det() == 0:
            raise CalcError("math", "Nicht eindeutig lösbar, die Determinante von A ist 0.")
        r = a.LUsolve(b)
    return {"ok": True, "rows": rows(r)}
