<div align="center">

<img src="src-tauri/icons/icon.svg" width="88" alt="">

# Kalkül

**The scientific calculator for Windows that shows how it got there.**

[![CI](https://github.com/memduhtalha/kalkuel/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/memduhtalha/kalkuel/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/license-MIT-2f7d6b)](LICENSE)

English · [Deutsch](README.de.md)

<img src="docs/en/calculate.webp" width="820" alt="Kalkül showing exact results for fractions, roots, a unit conversion and an integral">

</div>

> [!NOTE]
> Kalkül is still in development and has no download yet. Until the first release, you can [build it yourself](#build-it-yourself).

## Why Kalkül

- **Exact results.** 1/3 stays 1/3 and √2 stays √2. The decimal value is shown next to it.
- **Step-by-step solutions.** Kalkül explains equations, derivatives, integrals and limits one step at a time.
- **Calculating backwards.** Enter the result you want, and Kalkül adjusts a number in your calculation until it fits.
- **Units included.** `120 km/h → m/s` is a normal calculation.
- **Works offline.** There is no account, and your calculations stay on your computer.

<table>
  <tr>
    <td align="center"><img src="docs/en/solve.webp" width="200" alt="The equation x² = 5x − 6 with its solutions 2 and 3"></td>
    <td align="center"><img src="docs/en/steps.webp" width="200" alt="Step 3 of 5 of the same equation, using the p-q formula"></td>
    <td align="center"><img src="docs/en/graph.webp" width="200" alt="Graph of x³ − 3x with the cursor on a minimum"></td>
    <td align="center"><img src="docs/en/formulas.webp" width="200" alt="Pythagorean theorem with sides 3 and 4 and the result 5"></td>
  </tr>
  <tr>
    <td align="center"><b>Solve</b></td>
    <td align="center"><b>Follow the steps</b></td>
    <td align="center"><b>Plot</b></td>
    <td align="center"><b>Use formulas</b></td>
  </tr>
</table>

## What's inside

| Area | What it does |
|---|---|
| **Calculate** | Fractions, roots, logarithms, trigonometry, complex numbers, derivatives, integrals, limits and sums |
| **Units** | 16 groups, from length to data size |
| **Formulas** | 136 formulas that work out the missing quantity |
| **Solve** | Equations and systems of up to four equations, also with parameters |
| **Graph** | Up to four functions with zeros, extrema, intersections, areas, tangents and sliders |
| **Table** | Values of up to four functions, ready to copy into a spreadsheet |
| **Statistics** | Data lists, five kinds of regression and five distributions |
| **Matrix** | Determinant, inverse, rank and eigenvalues up to 5 × 5 |
| **Constants** | 48 physical constants (CODATA 2022) with their uncertainty |
| **Number bases** | Decimal, hexadecimal, octal and binary with 8 to 64 bits |
| **Python** | Small programs, with SymPy included |

You can use the keys on the casing, the PC keyboard, a mouse, a touchpad or a touchscreen. The interface is available in English and German.

## Five casings

<div align="center">
<img src="docs/en/casings.webp" width="860" alt="Kalkül in its five casings: graphite, light, Bakelite, celadon and linen">
</div>

## Updates and privacy

The app is a single EXE file without an installer. It connects to the internet only to check GitHub for a new version, at most once a day, and you can turn that off. It downloads an update only when you click it, and checks the signature before installing it.

## Build it yourself

You need Windows 11, [Node.js](https://nodejs.org) 24 or newer, [Rust](https://rustup.rs) and the Visual Studio Build Tools with the C++ workload.

```powershell
git clone https://github.com/memduhtalha/kalkuel.git
cd kalkuel
npm ci
npx tauri build --no-bundle
```

The program is then at `src-tauri/target/release/kalkuel.exe`. The first build downloads additional packages.

## Contributing

Bug reports and ideas are welcome in the [issues](https://github.com/memduhtalha/kalkuel/issues), in English or German. [CONTRIBUTING.md](CONTRIBUTING.md) covers the setup, the tests and how the code is organized. Changes are listed in the [changelog](CHANGELOG.md).

Kalkül is built with [Tauri](https://tauri.app), [Preact](https://preactjs.com) and [MathLive](https://mathlive.io). The exact math comes from [SymPy](https://www.sympy.org), running on [Pyodide](https://pyodide.org).

## License

[MIT](LICENSE). The licenses of the included components are listed in [public/licenses.txt](public/licenses.txt) and in the app's settings.
