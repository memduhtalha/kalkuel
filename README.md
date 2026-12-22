# Kalkül

[Deutsch](README.de.md)

> **Work in progress.** There is no version to download yet.

Kalkül is a scientific calculator for Windows. It works with exact values, so 1/3 stays 1/3 and √2 stays √2, and it shows the decimal value next to the result. It is meant for anyone who calculates: at school, at university or at work.

![Kalkül with a calculation on the display](docs/screenshot.png)

## What it does

| Area | What it is for |
|---|---|
| Calculate | Fractions, roots, powers, logarithms, trigonometry and complex numbers, plus derivatives, integrals, limits, sums and products. Units are part of the calculation: 120 km/h → m/s. With history and variables. |
| Graph | Up to four functions in one plot. Trace a curve, read off exact zeros, extrema and intersections, measure areas, draw tangents, and move sliders for letters such as a in a·sin(x). |
| Solve | Equations and systems with up to four equations, also with parameters, and a plot of both sides. If there is no exact solution, Kalkül looks for approximate ones and says so. |
| Table | Values of up to four functions in an endless table. Type an x to jump there. Copies to spreadsheets. |
| Statistics | Mean, median, quartiles and spread of your data, five kinds of regression, and normal, binomial, Poisson, t and χ² distributions |
| Units | 16 groups from length to data size, metric and imperial, on two scales that slide against each other |
| Constants | 48 constants (CODATA 2022) with their uncertainty, ready to insert into a calculation |
| Formulas | 131 formulas that calculate: fill in what you know and get the missing quantity, with units and a sketch where it helps |
| Matrix | Determinant, inverse, rank, eigenvalues and transpose for up to 5 × 5, and calculations with two matrices |
| Number bases | Decimal, hexadecimal, octal and binary with 8 to 64 bits, signed or unsigned. Every bit can be clicked. |
| Python | Small programs, with SymPy included |

For a result, Kalkül can do more than show a number:

- **Steps** shows the solution step by step, for equations in several ways.
- **Insight** tells you what is special about it, such as prime factors, divisors or a known closed form, and checks whether an equation holds always, never or only for certain values.
- **Dial** turns any number in the calculation while the result follows.

Everything can be operated with the keys on the casing alone. Mouse, touchpad, touch and the PC keyboard work as well.

Kalkül runs entirely on your own computer, without internet access and without an account. The interface is available in English and German, and the decimal separator and number format can be set.

## Build from source

You need Windows 11, [Node.js](https://nodejs.org) 24 or newer, [Rust](https://rustup.rs) and the Visual Studio Build Tools with the C++ workload.

```powershell
git clone https://github.com/memduhtalha/kalkuel.git
cd kalkuel
npm ci
npx tauri build --no-bundle
```

The program is then at `src-tauri/target/release/kalkuel.exe`. The first build downloads Python packages and Rust crates, so it needs an internet connection.

Without `--no-bundle`, the command also creates an installer in `src-tauri/target/release/bundle/nsis`. For this, Tauri downloads the NSIS packaging tool.

## Development

| Command | Purpose |
|---|---|
| `npm run vendor` | puts Pyodide and SymPy into `public/pyodide`, needed once after `npm ci` |
| `npm run dev` | interface in the browser at http://localhost:1420 |
| `npm run tauri dev` | the app in its own window |
| `npm test` | automated tests |
| `npm run test:usage` | operates the interface in Microsoft Edge, while `npm run dev` is running |
| `npm run licenses` | regenerates the license list and fails on licenses that are not allowed |

Kalkül is built with [Tauri](https://tauri.app), [Preact](https://preactjs.com) and [MathLive](https://mathlive.io). The exact math comes from [SymPy](https://www.sympy.org), which runs through [Pyodide](https://pyodide.org).

[CONTRIBUTING.md](CONTRIBUTING.md) explains how the code is organized. Changes are listed in [CHANGELOG.md](CHANGELOG.md), and [SECURITY.md](SECURITY.md) describes how to report a vulnerability.

## License

Kalkül is available under the [MIT License](LICENSE). The licenses of the included components are in [public/licenses.txt](public/licenses.txt) and in the app's settings.
