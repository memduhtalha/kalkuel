# Kalkül

[Deutsch](README.de.md)

> **Work in progress.** There is no version to download yet.

Kalkül is a scientific calculator for Windows. It works with exact values, so 1/3 stays 1/3 and √2 stays √2, and it shows the decimal value next to the result. It is meant for anyone who calculates: at school, at university or at work.

<!-- Screenshot, once docs/screenshot.png exists:
![Kalkül with a calculation on the display](docs/screenshot.png)
-->

## What it does

| Area | What it is for |
|---|---|
| Calculate | Fractions, roots, powers, logarithms, trigonometry and complex numbers, plus derivatives, integrals, limits, sums and products. With history and variables. |
| Graph | Up to four functions in one plot, with zeros, extrema and intersections. Drag and zoom with mouse, touchpad or finger. |
| Solve | Equations with one unknown, also with parameters. If there is no exact solution, Kalkül looks for approximate ones and says so. |
| Table | Values of two functions as a table, with your own start, end and step. Copies to spreadsheets. |
| Statistics | Mean, median, quartiles and spread of your data, five kinds of regression, and normal, binomial, Poisson, t and χ² distributions |
| Units | 16 groups from length to data size, metric and imperial, with a search |
| Constants | 48 constants (CODATA 2022) with their uncertainty, ready to insert into a calculation |
| Matrix | Determinant, inverse, rank, eigenvalues and transpose for up to 5 × 5 |
| Number bases | Decimal, hexadecimal, octal and binary with 8 to 64 bits, signed or unsigned. Every bit can be clicked. |
| Python | Small programs, with SymPy included |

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
