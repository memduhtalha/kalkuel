import { matchRank, toLatex } from './units';

export interface Constant {
  id: string;
  group: string;
  /** Formelzeichen als LaTeX. */
  symbol: string;
  name: string;
  /** Mit Punkt und e, zum Beispiel "6.62607015e-34". */
  value: string;
  /** Standardunsicherheit; null heißt genau festgelegt. */
  uncertainty: string | null;
  unit: string;
  /** Schreibweisen und Suchwörter, mit Komma getrennt. */
  words: string;
  /** Genau festgelegt, aber mit unendlich vielen Stellen, zum Beispiel ħ = h/2π. */
  endless?: true;
}

export const CONSTANT_GROUPS = [
  { id: 'universal', name: 'Universell' }, { id: 'electric', name: 'Elektrisch' }, { id: 'particles', name: 'Teilchen' },
  { id: 'atom', name: 'Atom' }, { id: 'heat', name: 'Wärme' }, { id: 'space', name: 'Norm und Weltall' },
] as const;

type Row = [id: string, symbol: string, name: string, value: string, uncertainty: string | null, unit: string, words: string, endless?: true];
const rows = (group: (typeof CONSTANT_GROUPS)[number]['id'], list: Row[]): Constant[] =>
  list.map(([id, symbol, name, value, uncertainty, unit, words, endless]) => ({ id, group, symbol, name, value, uncertainty, unit, words, ...(endless && { endless }) }));

/**
 * CODATA 2022, https://physics.nist.gov/cuu/Constants/Table/allascii.txt. Endlose Werte sind aus den festgelegten
 * Konstanten auf 16 Stellen gerechnet. Astronomische Einheit nach IAU 2012, Lichtjahr mit 365,25 Tagen.
 */
export const CONSTANTS: Constant[] = [
  ...rows('universal', [
    ['c', 'c', 'Lichtgeschwindigkeit im Vakuum', '299792458', null, 'm/s', 'c, c0, Licht, light'],
    ['h', 'h', 'Planck-Konstante', '6.62607015e-34', null, 'J·s', 'h, Wirkungsquantum, Planck'],
    ['hbar', '\\hbar', 'Reduzierte Planck-Konstante', '1.054571817646156e-34', null, 'J·s', 'ħ, hquer, hbar, h quer, Dirac', true],
    ['G', 'G', 'Gravitationskonstante', '6.67430e-11', '1.5e-15', 'm³/(kg·s²)', 'G, Newton, Gravitation, Schwerkraft, gravity'],
    ['eps0', '\\varepsilon_0', 'Elektrische Feldkonstante', '8.8541878188e-12', '1.4e-21', 'F/m', 'ε0, epsilon0, epsilon, Permittivität, Dielektrizitätskonstante, permittivity'],
    ['mu0', '\\mu_0', 'Magnetische Feldkonstante', '1.25663706127e-6', '2.0e-16', 'N/A²', 'µ0, mu0, my0, Permeabilität, permeability'],
    ['Z0', 'Z_0', 'Wellenwiderstand des Vakuums', '376.730313412', '5.9e-8', 'Ω', 'Z0, Impedanz'],
    ['lP', 'l_{\\mathrm{P}}', 'Planck-Länge', '1.616255e-35', '1.8e-40', 'm', 'lP'],
    ['mP', 'm_{\\mathrm{P}}', 'Planck-Masse', '2.176434e-8', '2.4e-13', 'kg', 'mP'],
    ['tP', 't_{\\mathrm{P}}', 'Planck-Zeit', '5.391247e-44', '6.0e-49', 's', 'tP'],
  ]),
  ...rows('electric', [
    ['e', 'e', 'Elementarladung', '1.602176634e-19', null, 'C', 'e, Ladung, charge, Elektron, Proton'],
    ['F', 'F', 'Faraday-Konstante', '96485.33212331002', null, 'C/mol', 'F, Elektrolyse, electrolysis', true],
    ['Phi0', '\\Phi_0', 'Magnetisches Flussquant', '2.067833848461929e-15', null, 'Wb', 'Φ0, Phi0', true],
    ['KJ', 'K_{\\mathrm{J}}', 'Josephson-Konstante', '4.835978484169836e14', null, 'Hz/V', 'KJ', true],
    ['RK', 'R_{\\mathrm{K}}', 'Von-Klitzing-Konstante', '25812.80745930451', null, 'Ω', 'RK, Klitzing, Quanten-Hall-Effekt', true],
    ['G0', 'G_0', 'Leitwertquantum', '7.748091729863651e-5', null, 'S', 'G0', true],
    ['muB', '\\mu_{\\mathrm{B}}', 'Bohrsches Magneton', '9.2740100657e-24', '2.9e-33', 'J/T', 'µB, muB, Magneton'],
    ['muN', '\\mu_{\\mathrm{N}}', 'Kernmagneton', '5.0507837393e-27', '1.6e-36', 'J/T', 'µN, muN'],
  ]),
  ...rows('particles', [
    ['me', 'm_{\\mathrm{e}}', 'Elektronenmasse', '9.1093837139e-31', '2.8e-40', 'kg', 'me, Elektron, Masse, Ruhemasse'],
    ['mp', 'm_{\\mathrm{p}}', 'Protonenmasse', '1.67262192595e-27', '5.2e-37', 'kg', 'mp, Proton, Masse, Ruhemasse'],
    ['mn', 'm_{\\mathrm{n}}', 'Neutronenmasse', '1.67492750056e-27', '8.5e-37', 'kg', 'mn, Neutron, Masse, Ruhemasse'],
    ['mmu', 'm_{\\mu}', 'Myonenmasse', '1.883531627e-28', '4.2e-36', 'kg', 'mµ, mmu, Myon, Masse'],
    ['u', 'u', 'Atomare Masseneinheit', '1.66053906892e-27', '5.2e-37', 'kg', 'u, Da, Dalton, amu, mu'],
    ['mpme', 'm_{\\mathrm{p}}/m_{\\mathrm{e}}', 'Massenverhältnis Proton zu Elektron', '1836.152673426', '3.2e-8', '', 'mp/me'],
    ['ge', 'g_{\\mathrm{e}}', 'g-Faktor des Elektrons', '-2.00231930436092', '3.6e-13', '', 'ge, Landé'],
    ['re', 'r_{\\mathrm{e}}', 'Klassischer Elektronenradius', '2.8179403205e-15', '1.3e-24', 'm', 're, Elektron'],
    ['rp', 'r_{\\mathrm{p}}', 'Ladungsradius des Protons', '8.4075e-16', '6.4e-19', 'm', 'rp'],
    ['lambdaC', '\\lambda_{\\mathrm{C}}', 'Compton-Wellenlänge des Elektrons', '2.42631023538e-12', '7.6e-22', 'm', 'λC, lambdaC'],
  ]),
  ...rows('atom', [
    ['alpha', '\\alpha', 'Feinstrukturkonstante', '7.2973525643e-3', '1.1e-12', '', 'α, alpha, Sommerfeld'],
    ['alphaInv', '\\alpha^{-1}', 'Kehrwert der Feinstrukturkonstante', '137.035999177', '2.1e-8', '', '1/α, 1/alpha, 137'],
    ['Rinf', 'R_{\\infty}', 'Rydberg-Konstante', '10973731.568157', '1.2e-5', '1/m', 'R∞, Rinf, Wasserstoff, hydrogen'],
    ['a0', 'a_0', 'Bohr-Radius', '5.29177210544e-11', '8.2e-21', 'm', 'a0, Bohr, Wasserstoff, hydrogen'],
    ['Eh', 'E_{\\mathrm{h}}', 'Hartree-Energie', '4.3597447222060e-18', '4.8e-30', 'J', 'Eh'],
    ['eV', '\\mathrm{eV}', 'Elektronenvolt', '1.602176634e-19', null, 'J', 'eV'],
    ['nuCs', '\\Delta\\nu_{\\mathrm{Cs}}', 'Frequenz der Cäsiumuhr', '9192631770', null, 'Hz', 'ΔνCs, Cäsium, Sekunde, caesium, cesium, Atomuhr'],
  ]),
  ...rows('heat', [
    ['k', 'k_{\\mathrm{B}}', 'Boltzmann-Konstante', '1.380649e-23', null, 'J/K', 'k, kB, Boltzmann, Entropie'],
    ['NA', 'N_{\\mathrm{A}}', 'Avogadro-Konstante', '6.02214076e23', null, '1/mol', 'NA, L, Mol, mole, Teilchenzahl, Loschmidtsche Zahl'],
    ['R', 'R', 'Gaskonstante', '8.31446261815324', null, 'J/(mol·K)', 'R, universelle Gaskonstante, ideales Gas, ideal gas', true],
    ['Vm', 'V_{\\mathrm{m}}', 'Molvolumen (0 °C, 101325 Pa)', '0.02241396954501414', null, 'm³/mol', 'Vm, ideales Gas, ideal gas, molares Volumen', true],
    ['sigma', '\\sigma', 'Stefan-Boltzmann-Konstante', '5.670374419184430e-8', null, 'W/(m²·K⁴)', 'σ, sigma, Strahlung, radiation', true],
    ['b', 'b', 'Wien-Konstante (Wellenlänge)', '2.897771955185173e-3', null, 'm·K', 'b, Wiensches Verschiebungsgesetz, Wien displacement', true],
    ['bf', 'b\'', 'Wien-Konstante (Frequenz)', '5.878925757646825e10', null, 'Hz/K', 'b\', Wiensches Verschiebungsgesetz, Wien displacement', true],
  ]),
  ...rows('space', [
    ['gn', 'g', 'Normfallbeschleunigung', '9.80665', null, 'm/s²', 'g, gn, g0, Erdbeschleunigung, Fallbeschleunigung, Schwerkraft, Ortsfaktor, gravity'],
    ['atm', 'p_0', 'Normatmosphäre', '101325', null, 'Pa', 'atm, p0, Luftdruck, air pressure'],
    ['Kcd', 'K_{\\mathrm{cd}}', 'Photometrisches Strahlungsäquivalent', '683', null, 'lm/W', 'Kcd, Candela, Lichtausbeute'],
    ['au', '\\mathrm{AE}', 'Astronomische Einheit', '149597870700', null, 'm', 'AE, au, AU, Sonne, Sun, Erde, Earth'],
    ['ly', '\\mathrm{ly}', 'Lichtjahr', '9460730472580800', null, 'm', 'ly, Lj, light year'],
    ['pc', '\\mathrm{pc}', 'Parsec', '3.085677581491367e16', null, 'm', 'pc', true],
  ]),
];

/** Zum Einsetzen in eine Rechnung, mit allen Stellen. */
export const constantLatex = (c: Constant): string => toLatex(c.value);
/** Zum Lesen: von endlosen Werten zehn Stellen und Punkte. */
export function shownLatex(c: Constant): string {
  if (!c.endless) return toLatex(c.value);
  const [mantissa = '', e] = c.value.split('e');
  let count = 0;
  const cut = [...mantissa].findIndex((ch, i, all) => /\d/.test(ch) && (count > 0 || ch !== '0') && ++count === 10 && i < all.length);
  return toLatex(`${mantissa.slice(0, cut + 1)}@${e ? `e${e}` : ''}`).replace('@', '\\ldots');
}

/** Findet Konstanten in beiden Sprachen, beste Treffer zuerst; ohne Suchwort alle. */
export function searchConstants(query: string, english: Record<string, string>): Constant[] {
  if (!query.trim()) return CONSTANTS;
  return CONSTANTS.map((c) => {
    const words = c.words.split(', ');
    const group = CONSTANT_GROUPS.find((g) => g.id === c.group)!.name;
    return { c, rank: matchRank(query, words, [c.name, english[c.name] ?? '', ...words].filter(Boolean), [group, english[group] ?? '']) };
  }).filter((f) => f.rank !== null).sort((a, b) => a.rank! - b.rank!).map((f) => f.c);
}
