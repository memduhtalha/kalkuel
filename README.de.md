<div align="center">

<img src="src-tauri/icons/icon.svg" width="88" alt="">

# Kalkül

**Der wissenschaftliche Taschenrechner für Windows, der auch den Weg zeigt.**

[![CI](https://github.com/memduhtalha/kalkuel/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/memduhtalha/kalkuel/actions/workflows/ci.yml) [![Lizenz: MIT](https://img.shields.io/badge/Lizenz-MIT-2f7d6b)](LICENSE)

[English](README.md) · Deutsch

<img src="docs/de/calculate.webp" width="820" alt="Kalkül mit exakten Ergebnissen für Brüche, Wurzeln, eine Einheit und ein Integral">

</div>

> [!NOTE]
> Kalkül ist noch in Entwicklung, es gibt noch keinen Download. Bis zur ersten Version kannst du es [selbst bauen](#selbst-bauen).

## Warum Kalkül

- **Exakte Ergebnisse.** 1/3 bleibt 1/3 und √2 bleibt √2. Der Dezimalwert steht daneben.
- **Lösungswege.** Kalkül erklärt Gleichungen, Ableitungen, Integrale und Grenzwerte Schritt für Schritt.
- **Rückwärts rechnen.** Gib das gewünschte Ergebnis vor, und Kalkül passt eine Zahl in deiner Rechnung an, bis es stimmt.
- **Einheiten rechnen mit.** `120 km/h → m/s` ist eine ganz normale Rechnung.
- **Funktioniert offline.** Du brauchst kein Konto, und deine Rechnungen bleiben auf deinem Rechner.

<table>
  <tr>
    <td align="center"><img src="docs/de/solve.webp" width="200" alt="Die Gleichung x² = 5x − 6 mit den Lösungen 2 und 3"></td>
    <td align="center"><img src="docs/de/steps.webp" width="200" alt="Schritt 3 von 5 derselben Gleichung mit der p-q-Formel"></td>
    <td align="center"><img src="docs/de/graph.webp" width="200" alt="Graph von x³ − 3x mit dem Cursor auf einem Tiefpunkt"></td>
    <td align="center"><img src="docs/de/formulas.webp" width="200" alt="Satz des Pythagoras mit den Seiten 3 und 4 und dem Ergebnis 5"></td>
  </tr>
  <tr>
    <td align="center"><b>Lösen</b></td>
    <td align="center"><b>Weg verstehen</b></td>
    <td align="center"><b>Zeichnen</b></td>
    <td align="center"><b>Formeln nutzen</b></td>
  </tr>
</table>

## Was drinsteckt

| Bereich | Was er kann |
|---|---|
| **Rechnen** | Brüche, Wurzeln, Logarithmen, Winkelfunktionen, komplexe Zahlen, Ableitungen, Integrale, Grenzwerte und Summen |
| **Einheiten** | 16 Gruppen von Länge bis Datenmenge |
| **Formeln** | 136 Formeln, die die fehlende Größe ausrechnen |
| **Lösen** | Gleichungen und Systeme aus bis zu vier Gleichungen, auch mit Parametern |
| **Graph** | Bis zu vier Funktionen mit Nullstellen, Extrempunkten, Schnittpunkten, Flächen, Tangenten und Reglern |
| **Tabelle** | Werte von bis zu vier Funktionen, kopierbar in Tabellenprogramme |
| **Statistik** | Datenlisten, fünf Arten von Regression und fünf Verteilungen |
| **Matrix** | Determinante, Inverse, Rang und Eigenwerte bis 5 × 5 |
| **Konstanten** | 48 physikalische Konstanten (CODATA 2022) mit Unsicherheit |
| **Zahlensysteme** | Dezimal, hexadezimal, oktal und binär mit 8 bis 64 Bit |
| **Python** | Kleine Programme, SymPy ist dabei |

Du kannst die Tasten auf dem Gehäuse, die PC-Tastatur, Maus, Touchpad oder Touchscreen benutzen. Die Oberfläche gibt es auf Deutsch und Englisch.

## Fünf Gehäuse

<div align="center">
<img src="docs/de/casings.webp" width="860" alt="Kalkül in seinen fünf Gehäusen: Graphit, Hell, Bakelit, Seladon und Leinen">
</div>

## Updates und Datenschutz

Die App ist eine einzelne EXE-Datei ohne Installer. Ins Internet geht sie nur, um bei GitHub nach einer neuen Version zu sehen, höchstens einmal am Tag und abschaltbar. Geladen wird ein Update erst, wenn du es anklickst, und vor dem Einspielen wird die Signatur geprüft.

## Selbst bauen

Nötig sind Windows 11, [Node.js](https://nodejs.org) ab Version 24, [Rust](https://rustup.rs) und die Visual Studio Build Tools mit C++.

```powershell
git clone https://github.com/memduhtalha/kalkuel.git
cd kalkuel
npm ci
npx tauri build --no-bundle
```

Das Programm liegt danach in `src-tauri/target/release/kalkuel.exe`. Beim ersten Mal werden weitere Pakete geladen.

## Mitmachen

Fehlermeldungen und Ideen sind in den [Issues](https://github.com/memduhtalha/kalkuel/issues) willkommen, auf Deutsch oder Englisch. Einrichtung, Tests und Aufbau des Codes stehen in [CONTRIBUTING.md](CONTRIBUTING.md) (englisch), Änderungen im [Changelog](CHANGELOG.md).

Kalkül ist mit [Tauri](https://tauri.app), [Preact](https://preactjs.com) und [MathLive](https://mathlive.io) gebaut. Die exakte Mathematik kommt von [SymPy](https://www.sympy.org), das über [Pyodide](https://pyodide.org) läuft.

## Lizenz

[MIT](LICENSE). Die Lizenzen der enthaltenen Bausteine stehen in [public/licenses.txt](public/licenses.txt) und in der App unter Einstellungen.
