/** Einheit mit allem, was der Kern braucht: f Faktor zu SI, d Größenart nach m, kg, s, A, K, mol, bit, rad, o Nullpunkt vor dem Faktor. */
export interface Unit { t: 'unit'; n: string; f: string; d: number[]; o?: string }
/** Formelbaum: einzige Darstellung einer Formel zwischen Eingabe und Rechenkernen. */
export type Expr =
  | { t: 'num'; v: string } // exakt, mit Punkt: "0.1"
  | { t: 'mixed'; w: string; n: string; d: string }
  | { t: 'sym'; n: string } // a–z, frei
  | { t: 'var'; n: string } // A–Z, Speicher
  | { t: 'const'; n: 'e' | 'i' | 'pi' | 'inf' }
  | { t: 'ans' }
  | Unit
  | { t: 'to'; x: Expr; u: Expr } // umrechnen, nur ganz außen oder in store
  | { t: 'add'; a: Expr[] }
  | { t: 'mul'; a: Expr[]; of?: true } // of: Prozent vom Wert davor, 200+19%
  | { t: 'neg' | 'pct' | 'fact' | 'deg'; x: Expr }
  | { t: 'div'; n: Expr; d: Expr }
  | { t: 'pow'; b: Expr; e: Expr }
  | { t: 'root'; x: Expr; n: Expr }
  | { t: 'fn'; n: FnName; a: Expr[] }
  | { t: 'diff'; x: Expr; v: string; k: number; at?: Expr }
  | { t: 'int'; x: Expr; v: string; lo?: Expr; hi?: Expr }
  | { t: 'sum' | 'prod'; x: Expr; v: string; lo: Expr; hi: Expr }
  | { t: 'lim'; x: Expr; v: string; to: Expr; dir: '+' | '-' | 'both' }
  | { t: 'store'; x: Expr; to: string }; // nur ganz außen

/** Wertezahl je Funktion: [mindestens, höchstens]. */
export const ARITY = {
  sin: [1, 1], cos: [1, 1], tan: [1, 1], arcsin: [1, 1], arccos: [1, 1], arctan: [1, 1],
  sinh: [1, 1], cosh: [1, 1], tanh: [1, 1], ln: [1, 1], log: [1, 2], abs: [1, 1], ganz: [1, 1], runden: [1, 2],
  ggT: [2, 9], kgV: [2, 9], mod: [2, 2], nCr: [2, 2], nPr: [2, 2], Re: [1, 1], Im: [1, 1], Arg: [1, 1], konj: [1, 1],
  vereinfachen: [1, 1], ausmult: [1, 1], faktor: [1, 1],
  arsinh: [1, 1], arcosh: [1, 1], artanh: [1, 1], cot: [1, 1], sec: [1, 1], csc: [1, 1],
  abrunden: [1, 1], aufrunden: [1, 1], sgn: [1, 1], min: [1, 20], max: [1, 20], zufall: [0, 2], istprim: [1, 1],
} as const satisfies Record<string, readonly [number, number]>;

export type FnName = keyof typeof ARITY;
export type ErrorKind = 'empty' | 'syntax' | 'args' | 'math' | 'noform' | 'toolarge' | 'timeout' | 'aborted' | 'engine';
export interface CalcError { kind: ErrorKind; message: string; offset?: number; args?: Record<string, string> }
export type Result<T> = { ok: true; value: T } | { ok: false; error: CalcError };
