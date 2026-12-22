# Kalkül

> **In Arbeit.** Es gibt noch keine fertige Version zum Herunterladen.

Ein wissenschaftlicher Taschenrechner für Windows, der exakt rechnet und sich wie ein echtes Gerät anfühlt.

- **Rechnen:** Brüche, Wurzeln, Ableitungen, Integrale und Grenzwerte exakt, mit Vorschau beim Tippen
- **Graph:** bis zu vier Funktionen, ziehen und zoomen mit Maus, Touchpad oder Finger, dazu Nullstellen, Extrempunkte und Schnittpunkte
- **Lösen:** Gleichungen, auch mit Parametern
- **Matrix:** Determinante, Inverse, Rang und Eigenwerte
- **Hex:** 8 bis 64 Bit, jedes Bit lässt sich anklicken
- **Python:** kleine Programme, SymPy ist dabei

Alles läuft auf dem eigenen Rechner, ohne Internet und ohne Konto.

## Selbst bauen

Nötig sind Windows 11, [Node.js](https://nodejs.org) ab Version 24, [Rust](https://rustup.rs) und die Visual Studio Build Tools mit C++.

```powershell
npm ci
npm run vendor
npm run tauri build
```

Das fertige Programm liegt danach in `src-tauri/target/release/kalkuel.exe`.

| Befehl | Zweck |
|---|---|
| `npm run dev` | Oberfläche im Browser unter http://localhost:1420 |
| `npm test` | automatische Tests |
| `npm run licenses` | Lizenzliste neu erzeugen, bricht bei unerlaubten Lizenzen ab |

## Lizenzen

Kalkül selbst steht unter der [MIT-Lizenz](LICENSE). Die Lizenzen der enthaltenen Bausteine stehen in [public/licenses.txt](public/licenses.txt) und in der App unter Einstellungen.
