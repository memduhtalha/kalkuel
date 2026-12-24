# Contributing

Bug reports, ideas and pull requests are welcome, in English or German. For larger changes, please open an issue first so we can agree on the direction.

## Setup

The [README](README.md#build-it-yourself) lists what you need. Then run:

```powershell
npm ci
npm run vendor
npm run dev
```

| Command | Purpose |
|---|---|
| `npm run vendor` | puts Pyodide and SymPy into `public/pyodide`, needed once after `npm ci` |
| `npm run dev` | interface in the browser at http://localhost:1420 |
| `npm run tauri dev` | the app in its own window |
| `npm test` | automated tests |
| `npm run test:usage` | operates the interface in Microsoft Edge, while `npm run dev` is running |
| `npm run licenses` | regenerates the license list and fails on licenses that are not allowed |

## Layout

| Path | Contents |
|---|---|
| `src/core` | reading formulas, fast numeric evaluation, number formatting. No interface code. |
| `src/engine` | exact math: `exact.py` and the modules next to it use SymPy and run in a web worker through Pyodide |
| `src/ui` | interface. `areas.ts` lists the areas, `screens/` has one file per area, `views/` the sheets that open on top. |
| `src/i18n` | translations |
| `src-tauri` | the Windows app around the interface, and the updater in `src/update.rs` |
| `tests` | `*.test.ts` run in Vitest, `usage.mjs` operates the interface in Edge |

Code comments are in German. English comments are fine too.

## Tests

Before you open a pull request:

```powershell
npm test
npm run build
npm run licenses:check
```

If you changed the interface, keep `npm run dev` running and also run `npm run test:usage`. Fixes and new features should come with a test.

## Languages

Interface text is written in German directly in the code and wrapped in `t()`. The German text is also the key for the translation:

```ts
t('In {n} gespeichert', { n: 'A' })
```

The English text goes into a file in `src/i18n/en`:

```ts
export default {
  'In {n} gespeichert': 'Saved in {n}',
};
```

All files in that folder are loaded automatically. If a translation is missing, the German text appears. If you change a German text, change its key as well.

## Dependencies

Kalkül only uses packages with permissive licenses such as MIT, Apache-2.0, BSD, ISC or Zlib. Packages that are only available under the GPL, LGPL or AGPL cannot be added. The one exception is MPL-2.0, which Pyodide uses.

After changing a dependency, run `npm run licenses` and commit the updated `public/licenses.txt`. The script stops if it finds a license that is not allowed.

Your contributions are published under the [MIT License](LICENSE).
