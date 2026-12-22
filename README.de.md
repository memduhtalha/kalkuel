# Kalkül

[English](README.md)

> **In Arbeit.** Es gibt noch keine Version zum Herunterladen.

Kalkül ist ein wissenschaftlicher Taschenrechner für Windows. Er rechnet mit exakten Werten: 1/3 bleibt 1/3 und √2 bleibt √2, der Dezimalwert steht daneben. Gedacht ist er für alle, die rechnen, in der Schule, im Studium oder im Beruf.

![Kalkül mit einer Rechnung in der Anzeige](docs/screenshot.png)

## Was er kann

| Bereich | Wofür |
|---|---|
| Rechnen | Brüche, Wurzeln, Potenzen, Logarithmen, Winkelfunktionen und komplexe Zahlen, dazu Ableitungen, Integrale, Grenzwerte, Summen und Produkte. Einheiten rechnen mit: 120 km/h → m/s. Mit Verlauf und Variablen. |
| Graph | Bis zu vier Funktionen in einem Bild. Kurven abfahren, Nullstellen, Extrempunkte und Schnittpunkte exakt ablesen, Flächen messen, Tangenten zeichnen und Buchstaben wie a in a·sin(x) mit Reglern verstellen. |
| Lösen | Gleichungen und Systeme aus bis zu vier Gleichungen, auch mit Parametern, dazu ein Bild beider Seiten. Gibt es keine exakte Lösung, sucht Kalkül Näherungen und sagt das dazu. |
| Tabelle | Werte von bis zu vier Funktionen in einer endlosen Tabelle. Ein getipptes x springt direkt dorthin. Lässt sich in Tabellenprogramme kopieren. |
| Statistik | Mittelwert, Median, Quartile und Streuung eigener Daten, fünf Arten von Regression, dazu Normal-, Binomial-, Poisson-, t- und χ²-Verteilung |
| Einheiten | 16 Gruppen von Länge bis Datenmenge, metrisch und angloamerikanisch, auf zwei Skalen, die gegeneinander gleiten |
| Konstanten | 48 Konstanten (CODATA 2022) mit Unsicherheit, direkt in eine Rechnung einsetzbar |
| Formeln | 131 Formeln, die mitrechnen: Bekanntes eintragen, die fehlende Größe erscheint, mit Einheiten und wo es hilft mit Skizze |
| Matrix | Determinante, Inverse, Rang, Eigenwerte und Transponierte bis 5 × 5, dazu Rechnen mit zwei Matrizen |
| Zahlensysteme | Dezimal, hexadezimal, oktal und binär mit 8 bis 64 Bit, mit oder ohne Vorzeichen. Jedes Bit lässt sich anklicken. |
| Python | Kleine Programme, SymPy ist dabei |

Zu einem Ergebnis zeigt Kalkül mehr als eine Zahl:

- **Weg** zeigt die Lösung Schritt für Schritt, bei Gleichungen auf mehrere Arten.
- **Einblick** zeigt, was daran besonders ist, zum Beispiel Primfaktoren, Teiler oder eine bekannte exakte Form, und prüft, ob eine Gleichung immer, nie oder nur für bestimmte Werte stimmt.
- **Drehen** verstellt eine Zahl in der Rechnung, das Ergebnis läuft mit.

Alles lässt sich allein mit den Tasten auf dem Gehäuse bedienen. Maus, Touchpad, Touch und die PC-Tastatur gehen genauso.

Kalkül läuft vollständig auf dem eigenen Rechner, ohne Internet und ohne Konto. Die Oberfläche gibt es auf Deutsch und Englisch, Dezimalzeichen und Zahlenformat sind einstellbar.

## Aus dem Quelltext bauen

Nötig sind Windows 11, [Node.js](https://nodejs.org) ab Version 24, [Rust](https://rustup.rs) und die Visual Studio Build Tools mit C++.

```powershell
git clone https://github.com/memduhtalha/kalkuel.git
cd kalkuel
npm ci
npx tauri build --no-bundle
```

Das Programm liegt danach in `src-tauri/target/release/kalkuel.exe`. Beim ersten Mal werden Python- und Rust-Pakete geladen, dafür ist Internet nötig.

Ohne `--no-bundle` entsteht zusätzlich ein Installationsprogramm in `src-tauri/target/release/bundle/nsis`. Dafür lädt Tauri das Werkzeug NSIS herunter.

## Entwicklung

| Befehl | Zweck |
|---|---|
| `npm run vendor` | legt Pyodide und SymPy nach `public/pyodide`, einmal nach `npm ci` nötig |
| `npm run dev` | Oberfläche im Browser unter http://localhost:1420 |
| `npm run tauri dev` | die App in ihrem eigenen Fenster |
| `npm test` | automatische Tests |
| `npm run test:usage` | bedient die Oberfläche in Microsoft Edge, während `npm run dev` läuft |
| `npm run licenses` | erzeugt die Lizenzliste neu und bricht bei unerlaubten Lizenzen ab |

Kalkül ist mit [Tauri](https://tauri.app), [Preact](https://preactjs.com) und [MathLive](https://mathlive.io) gebaut. Die exakte Mathematik kommt von [SymPy](https://www.sympy.org), das über [Pyodide](https://pyodide.org) läuft.

Wie der Code aufgebaut ist, steht in [CONTRIBUTING.md](CONTRIBUTING.md) (englisch). Änderungen stehen in [CHANGELOG.md](CHANGELOG.md), und [SECURITY.md](SECURITY.md) beschreibt, wie man eine Sicherheitslücke meldet.

## Lizenz

Kalkül steht unter der [MIT-Lizenz](LICENSE). Die Lizenzen der enthaltenen Bausteine stehen in [public/licenses.txt](public/licenses.txt) und in der App unter Einstellungen.
