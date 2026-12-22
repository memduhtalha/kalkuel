import { describe, expect, test } from 'vitest';
import { CONSTANTS, CONSTANT_GROUPS, constantLatex, searchConstants, shownLatex } from '../../src/core/constants';
import { evalFast } from '../../src/core/fast';
import { parse } from '../../src/core/parse';
import en from '../../src/i18n/en/constants';

/** Zeilen aus https://physics.nist.gov/cuu/Constants/Table/allascii.txt (CODATA 2022), abgerufen am 22.12.2026; nur Leerzeichen in Zahlen entfernt. */
const NIST: [id: string, quantity: string, value: string, uncertainty: string, unit: string][] = [
  ['c', 'speed of light in vacuum', '299792458', '(exact)', 'm s^-1'],
  ['h', 'Planck constant', '6.62607015e-34', '(exact)', 'J Hz^-1'],
  ['hbar', 'reduced Planck constant', '1.054571817...e-34', '(exact)', 'J s'],
  ['G', 'Newtonian constant of gravitation', '6.67430e-11', '0.00015e-11', 'm^3 kg^-1 s^-2'],
  ['eps0', 'vacuum electric permittivity', '8.8541878188e-12', '0.0000000014e-12', 'F m^-1'],
  ['mu0', 'vacuum mag. permeability', '1.25663706127e-6', '0.00000000020e-6', 'N A^-2'],
  ['Z0', 'characteristic impedance of vacuum', '376.730313412', '0.000000059', 'ohm'],
  ['lP', 'Planck length', '1.616255e-35', '0.000018e-35', 'm'],
  ['mP', 'Planck mass', '2.176434e-8', '0.000024e-8', 'kg'],
  ['tP', 'Planck time', '5.391247e-44', '0.000060e-44', 's'],
  ['e', 'elementary charge', '1.602176634e-19', '(exact)', 'C'],
  ['eV', 'electron volt', '1.602176634e-19', '(exact)', 'J'],
  ['Phi0', 'mag. flux quantum', '2.067833848...e-15', '(exact)', 'Wb'],
  ['KJ', 'Josephson constant', '483597.8484...e9', '(exact)', 'Hz V^-1'],
  ['RK', 'von Klitzing constant', '25812.80745...', '(exact)', 'ohm'],
  ['G0', 'conductance quantum', '7.748091729...e-5', '(exact)', 'S'],
  ['muB', 'Bohr magneton', '9.2740100657e-24', '0.0000000029e-24', 'J T^-1'],
  ['muN', 'nuclear magneton', '5.0507837393e-27', '0.0000000016e-27', 'J T^-1'],
  ['me', 'electron mass', '9.1093837139e-31', '0.0000000028e-31', 'kg'],
  ['mp', 'proton mass', '1.67262192595e-27', '0.00000000052e-27', 'kg'],
  ['mn', 'neutron mass', '1.67492750056e-27', '0.00000000085e-27', 'kg'],
  ['mmu', 'muon mass', '1.883531627e-28', '0.000000042e-28', 'kg'],
  ['u', 'atomic mass constant', '1.66053906892e-27', '0.00000000052e-27', 'kg'],
  ['mpme', 'proton-electron mass ratio', '1836.152673426', '0.000000032', ''],
  ['alpha', 'fine-structure constant', '7.2973525643e-3', '0.0000000011e-3', ''],
  ['alphaInv', 'inverse fine-structure constant', '137.035999177', '0.000000021', ''],
  ['Rinf', 'Rydberg constant', '10973731.568157', '0.000012', 'm^-1'],
  ['a0', 'Bohr radius', '5.29177210544e-11', '0.00000000082e-11', 'm'],
  ['Eh', 'Hartree energy', '4.3597447222060e-18', '0.0000000000048e-18', 'J'],
  ['re', 'classical electron radius', '2.8179403205e-15', '0.0000000013e-15', 'm'],
  ['lambdaC', 'Compton wavelength', '2.42631023538e-12', '0.00000000076e-12', 'm'],
  ['ge', 'electron g factor', '-2.00231930436092', '0.00000000000036', ''],
  ['rp', 'proton rms charge radius', '8.4075e-16', '0.0064e-16', 'm'],
  ['NA', 'Avogadro constant', '6.02214076e23', '(exact)', 'mol^-1'],
  ['k', 'Boltzmann constant', '1.380649e-23', '(exact)', 'J K^-1'],
  ['R', 'molar gas constant', '8.314462618...', '(exact)', 'J mol^-1 K^-1'],
  ['F', 'Faraday constant', '96485.33212...', '(exact)', 'C mol^-1'],
  ['Vm', 'molar volume of ideal gas (273.15 K, 101.325 kPa)', '22.41396954...e-3', '(exact)', 'm^3 mol^-1'],
  ['sigma', 'Stefan-Boltzmann constant', '5.670374419...e-8', '(exact)', 'W m^-2 K^-4'],
  ['b', 'Wien wavelength displacement law constant', '2.897771955...e-3', '(exact)', 'm K'],
  ['bf', 'Wien frequency displacement law constant', '5.878925757...e10', '(exact)', 'Hz K^-1'],
  ['gn', 'standard acceleration of gravity', '9.80665', '(exact)', 'm s^-2'],
  ['atm', 'standard atmosphere', '101325', '(exact)', 'Pa'],
  ['nuCs', 'hyperfine transition frequency of Cs-133', '9192631770', '(exact)', 'Hz'],
  ['Kcd', 'luminous efficacy', '683', '(exact)', 'lm W^-1'],
];
/** Nicht in der NIST-Tabelle, sondern durch die IAU (Beschluss B2, 2012) und das julianische Jahr festgelegt. */
const ASTRO = ['au', 'ly', 'pc'];

const by = (id: string) => {
  const c = CONSTANTS.find((x) => x.id === id);
  if (!c) throw new Error(`${id} fehlt`);
  return c;
};
/** Ziffern und Zehnerpotenz, unabhängig von der Schreibweise. */
function digits(text: string): { digits: string; exp: number; sign: boolean } {
  const [, sign, a, b = '', e = '0'] = /^(-?)(\d+)\.?(\d*)(?:e([+-]?\d+))?$/.exec(text.replace('...', ''))!;
  const all = a! + b;
  const lead = all.search(/[1-9]/);
  return { digits: all.slice(lead), exp: Number(e) + a!.length - 1 - lead, sign: !!sign };
}
const UP: Record<string, number> = { '²': 2, '³': 3, '⁴': 4 };
/** J/(mol·K) wird zu J mol^-1 K^-1, wie NIST es schreibt. */
function nistUnit(text: string): string {
  const [top = '', bottom = ''] = text.split('/');
  const part = (s: string, sign: number) => s.replace(/[()]/g, '').split('·').filter((x) => x && x !== '1').map((x) => {
    const n = (UP[x.at(-1)!] ?? 1) * sign;
    return `${x.replace(/[²³⁴]/, '').replace('Ω', 'ohm')}${n === 1 ? '' : `^${n}`}`;
  });
  return [...part(top, 1), ...part(bottom, -1)].join(' ');
}

test('genau diese Konstanten, jede einmal', () => expect(CONSTANTS.map((c) => c.id).sort()).toEqual([...NIST.map((n) => n[0]), ...ASTRO].sort()));

describe('stimmt mit NIST überein', () => {
  test.each(NIST)('%s: %s', (id, _, value, uncertainty, unit) => {
    const c = by(id);
    const [mine, theirs] = [digits(c.value), digits(value)];
    expect([mine.exp, mine.sign]).toEqual([theirs.exp, theirs.sign]);
    if (value.includes('...')) {
      expect(c.endless).toBe(true);
      expect(mine.digits.startsWith(theirs.digits)).toBe(true);
      expect(mine.digits.length).toBeGreaterThanOrEqual(15);
    } else {
      expect(c.endless).toBeUndefined();
      expect(mine.digits.replace(/0+$/, '')).toBe(theirs.digits.replace(/0+$/, ''));
    }
    if (uncertainty === '(exact)') expect(c.uncertainty).toBeNull();
    else expect(Number(c.uncertainty)).toBeCloseTo(Number(uncertainty), Math.min(100, 3 - digits(uncertainty).exp));
    // h steht bei NIST in J/Hz, das ist dasselbe wie J·s.
    expect(nistUnit(c.unit)).toBe(id === 'h' ? 'J s' : unit);
  });
});

test('abgeleitete genaue Werte folgen aus den Festlegungen', () => {
  const v = (id: string) => Number(by(id).value);
  const [c, h, e, k, NA] = [299792458, 6.62607015e-34, 1.602176634e-19, 1.380649e-23, 6.02214076e23];
  const hbar = h / (2 * Math.PI);
  const near = (id: string, value: number) => expect(v(id) / value, id).toBeCloseTo(1, 13);
  near('hbar', hbar); near('R', k * NA); near('F', e * NA); near('Phi0', h / (2 * e)); near('KJ', (2 * e) / h); near('RK', h / e ** 2); near('G0', (2 * e ** 2) / h);
  near('Vm', (k * NA * 273.15) / 101325); near('sigma', (Math.PI ** 2 / 60) * (k / hbar) ** 3 * k / c ** 2);
  // Wien: x = 5(1 − e^−x) und x = 3(1 − e^−x)
  near('b', (h * c) / (k * 4.965114231744276)); near('bf', (2.8214393721220787 * k) / h);
  near('au', 149597870700); near('ly', c * 86400 * 365.25); near('pc', (149597870700 * 648000) / Math.PI);
});

test('jede Gruppe ist belegt, alles ist übersetzt', () => {
  for (const g of CONSTANT_GROUPS) expect(CONSTANTS.some((c) => c.group === g.id), g.id).toBe(true);
  const words = en as Record<string, string>;
  expect([...CONSTANT_GROUPS.map((g) => g.name), ...CONSTANTS.map((c) => c.name)].filter((n) => !words[n])).toEqual([]);
});

test('Einsetzen als LaTeX, das der Rechner genau liest', () => {
  expect(constantLatex(by('h'))).toBe('6{,}62607015\\cdot10^{-34}');
  expect(constantLatex(by('c'))).toBe('299792458');
  for (const c of CONSTANTS) {
    const r = parse(constantLatex(c));
    expect(r.ok && evalFast(r.value, { vars: {}, ans: null }, 'rad') / Number(c.value), c.id).toBeCloseTo(1, 14);
  }
});
test('unendlich viele Stellen werden mit … gezeigt', () => {
  expect(shownLatex(by('hbar'))).toBe('1{,}054571817\\ldots\\cdot10^{-34}');
  expect(shownLatex(by('R'))).toBe('8{,}314462618\\ldots');
  expect(shownLatex(by('mp'))).toBe('1{,}67262192595\\cdot10^{-27}');
});

test.each<[string, string]>([
  ['Lichtgeschwindigkeit', 'c'], ['speed of light', 'c'], ['Planck', 'h'], ['Avogadro', 'NA'], ['Elektron Masse', 'me'], ['electron mass', 'me'], ['Gravitation', 'G'], ['g', 'gn'], ['G', 'G'], ['Boltzmann', 'k'],
  ['Erdbeschleunigung', 'gn'], ['Lichtjahr', 'ly'], ['light year', 'ly'], ['epsilon', 'eps0'], ['µ0', 'mu0'], ['Feinstruktur', 'alpha'], ['Bohr', 'a0'], ['Magneton', 'muB'], ['Gaskonstante', 'R'], ['Stefan', 'sigma'], ['hquer', 'hbar'],
])('Suche „%s“', (q, id) => expect(searchConstants(q, en)[0]?.id).toBe(id));
test('Suche ohne Treffer und ohne Text', () => { expect(searchConstants('qwertz', en)).toEqual([]); expect(searchConstants('', en)).toHaveLength(CONSTANTS.length); });
