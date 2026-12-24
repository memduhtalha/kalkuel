import { t } from '../i18n';
import { numberFormat } from './format';
import { DEGREE, findUnit, unitName } from './quantity';
import { ARITY, type CalcError, type ErrorKind, type Expr, type FnName, type Result } from './ast';

/** Ein Zeichen, ein Befehl (mit \) oder ein ausgeschriebener Name aus \operatorname, \mathrm, \text. */
interface Token { v: string; at: number; name?: boolean; unit?: boolean }

class ParseError extends Error {
  readonly info: CalcError;
  constructor(message: string, offset: number, kind: ErrorKind = 'syntax') {
    super(message);
    this.info = { kind, message, offset };
  }
}

const D = '\\differentialD';
const SPACES = new Set(['\\,', '\\;', '\\:', '\\ ', '\\quad', '\\qquad', '\\displaystyle', '\\limits']);
const SIZERS = new Set(['\\left', '\\right', '\\mleft', '\\mright']);
const NAMED = new Set(['\\operatorname', '\\mathrm', '\\text', '\\mathop']);
const ALIAS: Record<string, string> = {
  '−': '-', '·': '\\cdot', '×': '\\times', '÷': '\\div', '*': '\\cdot', '\\ast': '\\cdot', ':': '\\div',
  '%': '\\%', '°': '\\degree', 'π': '\\pi', '∞': '\\infty', '\\rightarrow': '\\to', '→': '\\to', '\\lparen': '(', '\\rparen': ')',
  '\\dfrac': '\\frac', '\\tfrac': '\\frac', '\\mid': '|', '\\vert': '|', '\\lvert': '\\lbar', '\\rvert': '\\rbar',
};
const COMMAND_FN: Record<string, FnName> = {
  '\\sin': 'sin', '\\cos': 'cos', '\\tan': 'tan', '\\arcsin': 'arcsin', '\\arccos': 'arccos', '\\arctan': 'arctan',
  '\\sinh': 'sinh', '\\cosh': 'cosh', '\\tanh': 'tanh', '\\ln': 'ln', '\\log': 'log', '\\lg': 'log',
  '\\gcd': 'ggT', '\\lcm': 'kgV', '\\arg': 'Arg', '\\cot': 'cot', '\\sec': 'sec', '\\csc': 'csc', '\\min': 'min', '\\max': 'max', '\\arsinh': 'arsinh', '\\arcosh': 'arcosh', '\\artanh': 'artanh', '\\sgn': 'sgn', '\\Re': 'Re', '\\Im': 'Im',
};
/** SymPy schreibt manche Funktionen anders als wir. */
const NAME_ALIAS: Record<string, FnName> = { asin: 'arcsin', acos: 'arccos', atan: 'arctan', re: 'Re', im: 'Im', sign: 'sgn',
  asinh: 'arsinh', acosh: 'arcosh', atanh: 'artanh', arcsinh: 'arsinh', arccosh: 'arcosh', arctanh: 'artanh',
  // Englische Namen gehen immer, auch auf Deutsch.
  gcd: 'ggT', lcm: 'kgV', round: 'runden', trunc: 'ganz', floor: 'abrunden', ceil: 'aufrunden', random: 'zufall', isprime: 'istprim',
  simplify: 'vereinfachen', expand: 'ausmult', factor: 'faktor', conj: 'konj', arg: 'Arg',
};
const INVERSE: Partial<Record<FnName, FnName>> = { sin: 'arcsin', cos: 'arccos', tan: 'arctan' };
const PRIMARY = new Set([
  '\\imaginaryI', '\\exponentialE', '\\pi', '\\infty', '\\exp', '\\frac', '\\sqrt', '\\int', '\\sum', '\\prod', '\\lim', '\\placeholder',
]);
const INEQUALITY = new Set(['<', '>', '\\lt', '\\gt', '\\le', '\\ge', '\\leq', '\\geq', '\\ne', '\\neq']);
const OPERATORS = new Set(['\\cdot', '\\times', '\\div', '/', '+', '!', '\\%', '^']);
const NO_DX = 'Am Ende des Integrals fehlt die Variable, zum Beispiel dx.';

const isDigit = (v: string) => /^[0-9]$/.test(v);
const isLetter = (v: string) => /^[a-zA-Z]$/.test(v);
const isSeparator = (v: string) => v === ',' || v === '.';

function tokenize(src: string): Token[] {
  const out: Token[] = [];
  const pattern = /\\[a-zA-Z]+|\\.|\s+|[^]/gu;
  for (let m = pattern.exec(src); m; m = pattern.exec(src)) {
    const raw = m[0];
    const at = m.index;
    if (/^\s/.test(raw) || SPACES.has(raw)) continue;
    if (SIZERS.has(raw)) {
      const rest = src.slice(pattern.lastIndex);
      const bar = /^\s*(\||\\vert(?![a-zA-Z]))/.exec(rest);
      const dot = /^\s*\./.exec(rest);
      if (bar) out.push({ v: raw.endsWith('left') ? '\\lbar' : '\\rbar', at });
      pattern.lastIndex += (bar ?? dot)?.[0].length ?? 0;
      continue;
    }
    if (raw === '{' && src.startsWith('{,}', at)) {
      out.push({ v: ',', at });
      pattern.lastIndex = at + 3;
      continue;
    }
    if (NAMED.has(raw)) {
      // MathLive verschachtelt eigene Namen: \operatorname{\mathrm{ggT}}
      const rest = src.slice(pattern.lastIndex);
      const group = /^\s*\{\\(?:mathrm|text)\{([^{}]*)\}\}/.exec(rest) ?? /^\s*\{([^{}]*)\}/.exec(rest);
      if (group) {
        pattern.lastIndex += group[0].length;
        const name = unitName(group[1]!);
        if (name === 'd') out.push({ v: D, at });
        else if (name === 'e') out.push({ v: '\\exponentialE', at });
        else if (name === 'i') out.push({ v: '\\imaginaryI', at });
        // min ist beides: \operatorname{min} und min( sind die Funktion, sonst ist es die Minute.
        else if (findUnit(name) && !(name === 'min' && (raw === '\\operatorname' || /^\s*(\\m?left\s*)?\(/.test(src.slice(pattern.lastIndex))))) out.push({ v: name, at, name: true, unit: true });
        else out.push({ v: name, at, name: true });
        continue;
      }
    }
    // Mit Dezimalpunkt trennt das Komma die Werte einer Funktion.
    out.push({ v: raw === ',' && numberFormat.value.decimal === '.' ? ';' : (ALIAS[raw] ?? raw), at });
  }
  return out;
}

/** Divisionen, hinter deren ÷ ein Malzeichen fehlt, mit der Stelle des Nenners im gelesenen Text. */
export const tight = new WeakMap<Expr, [from: number, to: number]>();

class Parser {
  private p = 0;
  private bound: string[] = [];
  private bars = 0;
  private openIntegrals = 0;
  /** Stelle direkt hinter der zuletzt gelesenen Einheit. */
  private unitEnd = -1;

  constructor(private readonly toks: Token[], private readonly end: number) {}

  formula(): Expr {
    if (this.toks.length === 0) throw new ParseError(t('Gib zuerst eine Rechnung ein.'), 0, 'empty');
    let e = this.sum();
    while (this.eat('\\to')) {
      const target = this.toks[this.p];
      if (target && (this.unitAt(this.p) || ['\\degree', '\\frac', '('].includes(target.v))) {
        e = { t: 'to', x: e, u: this.target() };
        continue;
      }
      if (!target || !/^[A-Z]$/.test(target.v)) throw new ParseError(t('Speichern geht nur in die Variablen A bis Z.'), this.offset());
      this.p++;
      e = { t: 'store', x: e, to: target.v };
      break;
    }
    const rest = this.peek();
    if (rest === undefined) return e;
    if (rest === ')') throw new ParseError(t('Hier steht eine Klammer zu viel.'), this.offset());
    if (rest === '=') throw new ParseError(t('Gleichungen löst du mit der Taste „Lösen“.'), this.offset());
    if (rest === ';' || rest === ',') throw this.separatorError();
    if (INEQUALITY.has(rest)) throw new ParseError(t('Ungleichungen kann Kalkül noch nicht lösen.'), this.offset());
    throw new ParseError(t('Das passt an dieser Stelle nicht.'), this.offset());
  }

  private peek(n = 0): string | undefined { return this.toks[this.p + n]?.v; }
  private offset(): number { return this.toks[this.p]?.at ?? this.end; }
  private eat(v: string): boolean {
    if (this.peek() !== v || this.toks[this.p]!.name) return false;
    this.p++;
    return true;
  }
  private missing(): ParseError { return new ParseError(t('Hier fehlt noch etwas.'), this.offset()); }
  private separatorError(): ParseError {
    return new ParseError(this.peek() === ';' ? t('Mehrere Werte gehen nur in Funktionen wie max(3;4).') : t('Trenne mehrere Werte mit ; statt mit einem Komma.'), this.offset(), 'args');
  }

  /** \mathrm{d} ist außerhalb von Integral und Ableitung der Tag. */
  private unitAt(i: number): boolean {
    const tok = this.toks[i];
    const next = this.toks[i + 1];
    return !!tok?.unit || (tok?.v === D && this.openIntegrals === 0 && !(next && !next.name && isLetter(next.v)));
  }

  private target(): Expr {
    if (this.eat('\\degree')) return DEGREE();
    return this.unitAt(this.p) ? this.units() : this.product();
  }

  private unitPower(): Expr {
    const tok = this.toks[this.p++]!;
    let e: Expr = { ...findUnit(tok.v === D ? 'd' : tok.v)! };
    while (this.eat('^')) e = { t: 'pow', b: e, e: this.arg() };
    return e;
  }

  /** Einheiten mit · und / dazwischen gehören fest zusammen: 1 GB/50 Mbit/s teilt durch 50 Mbit/s. */
  private units(): Expr {
    let e = this.unitPower();
    for (;;) {
      if (this.peek() === '\\cdot' && this.unitAt(this.p + 1)) {
        this.p++;
        e = times(e, this.unitPower());
      } else if (this.peek() === '/' && this.unitAt(this.p + 1)) {
        this.p++;
        e = { t: 'div', n: e, d: this.unitPower() };
      } else if (this.peek() === '/' && this.peek(1) === '(' && this.unitAt(this.p + 2)) {
        this.p++;
        e = { t: 'div', n: e, d: this.parenthesis() };
      } else break;
    }
    this.unitEnd = this.p;
    return e;
  }

  /** Schließende Klammern darf man am Ende der Formel oder eines Kästchens weglassen. */
  private close(v: string): void {
    if (this.eat(v)) return;
    const next = this.peek();
    if (next === undefined || next === '}' || next === '\\to') return;
    if (next === ',') throw this.separatorError();
    throw new ParseError(t('Hier fehlt eine schließende Klammer.'), this.offset());
  }

  /** Inhalt von {…} oder ein einzelnes Zeichen wie in \frac38. */
  private arg(): Expr {
    if (this.eat('{')) {
      const e = this.sum();
      if (!this.eat('}')) throw new ParseError(t('Das passt an dieser Stelle nicht.'), this.offset());
      return e;
    }
    const v = this.peek();
    if (v !== undefined && isDigit(v)) {
      this.p++;
      return { t: 'num', v };
    }
    if (v === undefined || v === '}') throw this.missing();
    return this.primary();
  }

  private within<T>(variable: string, read: () => T): T {
    this.bound.push(variable);
    const bars = this.bars;
    this.bars = 0;
    try {
      return read();
    } finally {
      this.bound.pop();
      this.bars = bars;
    }
  }

  private variable(): string {
    const v = this.peek();
    const name = v === '\\imaginaryI' ? 'i' : v === '\\exponentialE' ? 'e' : v;
    if (name === undefined || !isLetter(name)) throw new ParseError(t('Hier muss ein Buchstabe als Variable stehen.'), this.offset());
    this.p++;
    return name;
  }

  private sum(): Expr {
    const terms = [this.term()];
    for (;;) {
      const plus = this.eat('+');
      if (plus || this.eat('-')) {
        const next = this.term();
        const signed: Expr = plus ? next : { t: 'neg', x: next };
        // 200+19% meint 19 % von 200. Nur 10%+5% bleibt eine einfache Summe.
        if (next.t === 'pct' && !(terms.length === 1 && terms[0]!.t === 'pct')) {
          const before: Expr = terms.length === 1 ? terms[0]! : { t: 'add', a: [...terms] };
          terms.splice(0, terms.length, { t: 'mul', a: [before, { t: 'add', a: [{ t: 'num', v: '1' }, signed] }], of: true });
        } else terms.push(signed);
      } else return terms.length === 1 ? terms[0]! : { t: 'add', a: terms };
    }
  }

  private term(): Expr {
    if (this.eat('-')) return { t: 'neg', x: this.term() };
    if (this.eat('+')) return this.term();
    return this.product();
  }

  /** Das unsichtbare Mal bindet stärker als ÷: 6÷2(1+2) ist 6÷(2·3). */
  private product(): Expr {
    let left = this.juxtaposed(() => true);
    for (;;) {
      if (this.eat('\\cdot') || this.eat('\\times')) left = times(left, this.signed());
      else if (this.eat('\\div') || this.eat('/')) {
        const from = this.toks[this.p]?.at ?? 0;
        const d = this.signed();
        left = { t: 'div', n: left, d };
        if (this.implied) tight.set(left, [from, this.toks[this.p]?.at ?? this.end]);
      }
      else return left;
    }
  }

  private signed(): Expr {
    if (this.eat('-')) return { t: 'neg', x: this.signed() };
    if (this.eat('+')) return this.signed();
    return this.juxtaposed(() => true);
  }

  /** Hatte das zuletzt gelesene Produkt ein unsichtbares Mal? */
  private implied = false;

  private juxtaposed(allow: () => boolean): Expr {
    let implied = false;
    let e = this.postfix();
    const parts: Expr[] = [];
    while (this.startsFactor() && allow()) {
      if (this.unitEnd === this.p && (isDigit(this.peek()!) || isSeparator(this.peek()!))) {
        // 1 h 30 min und 5 ft 11 in sind Summen.
        parts.push(e);
        e = this.numberOrMixed();
        if (!this.unitAt(this.p)) throw new ParseError(t('Zwischen Einheit und Zahl fehlt ein Rechenzeichen.'), this.offset());
      }
      e = times(e, this.postfix());
      implied = true;
    }
    this.implied = implied;
    return parts.length ? { t: 'add', a: [...parts, e] } : e;
  }

  private startsFactor(): boolean {
    const tok = this.toks[this.p];
    if (!tok) return false;
    const { v } = tok;
    if (tok.name || this.unitAt(this.p)) return true;
    if (this.differentialAt(this.p)) return false;
    if (isDigit(v) || isLetter(v) || v === '(' || v === '{' || v === '\\lbar') return true;
    if (isSeparator(v)) return isDigit(this.peek(1) ?? '');
    if (v === '|') return this.bars === 0 && this.peek(1) !== '_';
    return v in COMMAND_FN || PRIMARY.has(v);
  }

  private postfix(): Expr {
    let e = this.primary();
    for (;;) {
      if (this.eat('\\degree') || this.circle()) e = { t: 'deg', x: e };
      else if (this.eat('^')) e = { t: 'pow', b: e, e: this.arg() };
      else if (this.eat('!')) e = { t: 'fact', x: e };
      else if (this.eat('\\%')) e = { t: 'pct', x: e };
      else if (this.peek() === '_') throw new ParseError(t('Ein tiefgestelltes Zeichen geht hier nicht.'), this.offset());
      else return e;
    }
  }

  /** 30^{\circ} ist die LaTeX-Schreibweise von 30°. */
  private circle(): boolean {
    if (this.peek() !== '^') return false;
    const n = this.peek(1) === '\\circ' ? 2 : this.peek(1) === '{' && this.peek(2) === '\\circ' && this.peek(3) === '}' ? 4 : 0;
    this.p += n;
    return n > 0;
  }

  private primary(): Expr {
    const tok = this.toks[this.p];
    if (!tok || tok.v === '}' || tok.v === ')' || tok.v === '\\to') throw this.missing();
    const { v } = tok;
    if (this.unitAt(this.p)) return this.units();
    if (tok.name) return this.named(v);
    if (isDigit(v) || isSeparator(v)) return this.numberOrMixed();
    if (isLetter(v)) {
      this.p++;
      return this.letter(v);
    }
    const command = COMMAND_FN[v];
    if (command) {
      this.p++;
      return this.call(command);
    }
    switch (v) {
      case '\\imaginaryI': this.p++; return this.letter('i');
      case '\\exponentialE': this.p++; return this.letter('e');
      case '\\pi': this.p++; return { t: 'const', n: 'pi' };
      case '\\infty': this.p++; return { t: 'const', n: 'inf' };
      case '{': return this.arg();
      case '(': return this.parenthesis();
      case '|': case '\\lbar': return this.absolute();
      case '\\exp': this.p++; return { t: 'pow', b: { t: 'const', n: 'e' }, e: this.peek() === '(' ? this.parenthesis() : this.arg() };
      case '\\frac': return this.fraction();
      case '\\sqrt': return this.root();
      case '\\int': return this.integral();
      case '\\sum': case '\\prod': return this.series(v === '\\sum' ? 'sum' : 'prod');
      case '\\lim': return this.limit();
      case D: throw new ParseError(t('dx gehört ans Ende eines Integrals.'), tok.at);
      case '=': throw new ParseError(t('Gleichungen löst du mit der Taste „Lösen“.'), tok.at);
    }
    if (OPERATORS.has(v)) throw new ParseError(t('Vor diesem Rechenzeichen fehlt etwas.'), tok.at);
    if (v.startsWith('\\') && v !== '\\placeholder') throw new ParseError(t('Dieses Zeichen kennt Kalkül nicht.'), tok.at);
    throw this.missing();
  }

  private letter(n: string): Expr {
    if (this.bound.includes(n)) return { t: 'sym', n };
    if (n === 'e' || n === 'i') return { t: 'const', n };
    return /[A-Z]/.test(n) ? { t: 'var', n } : { t: 'sym', n };
  }

  private number(): Expr & { t: 'num' } {
    let whole = '';
    while (isDigit(this.peek() ?? '')) whole += this.toks[this.p++]!.v;
    if (!isSeparator(this.peek() ?? '')) return { t: 'num', v: whole };
    if (!isDigit(this.peek(1) ?? '')) {
      if (this.peek() === ',' && this.peek(1) !== undefined) throw this.separatorError();
      throw new ParseError(t('Nach dem Komma fehlt eine Ziffer.'), this.offset());
    }
    this.p++;
    let digits = '';
    while (isDigit(this.peek() ?? '')) digits += this.toks[this.p++]!.v;
    if (isSeparator(this.peek() ?? '')) {
      throw new ParseError(t('Eine Zahl darf nur ein Komma haben. Lass Tausenderpunkte weg.'), this.offset());
    }
    return { t: 'num', v: `${whole || '0'}.${digits}` };
  }

  private numberOrMixed(): Expr {
    const w = this.number();
    if (this.peek() !== '\\!') return w;
    this.p++;
    if (this.peek() !== '\\frac') return w;
    const at = this.offset();
    const f = this.fraction();
    if (f.t === 'div' && f.n.t === 'num' && f.d.t === 'num' && [w.v, f.n.v, f.d.v].every((s) => /^\d+$/.test(s))) {
      return { t: 'mixed', w: w.v, n: f.n.v, d: f.d.v };
    }
    throw new ParseError(t('Eine gemischte Zahl besteht aus drei ganzen Zahlen.'), at);
  }

  private parenthesis(): Expr {
    this.p++;
    const bars = this.bars;
    this.bars = 0;
    const e = this.sum();
    this.close(')');
    this.bars = bars;
    return e;
  }

  private absolute(): Expr {
    const closing = this.peek() === '|' ? '|' : '\\rbar';
    this.p++;
    if (closing === '|') this.bars++;
    const x = this.sum();
    if (closing === '|') this.bars--;
    this.close(closing);
    return { t: 'fn', n: 'abs', a: [x] };
  }

  private root(): Expr {
    this.p++;
    let n: Expr = { t: 'num', v: '2' };
    if (this.eat('[')) {
      n = this.sum();
      if (!this.eat(']')) throw this.missing();
    }
    return { t: 'root', x: this.arg(), n };
  }

  private named(name: string): Expr {
    const at = this.offset();
    this.p++;
    if (name === 'Ans') return { t: 'ans' };
    const fn = NAME_ALIAS[name] ?? name;
    if (!Object.hasOwn(ARITY, fn)) throw new ParseError(t('Die Funktion „{name}“ gibt es nicht.', { name }), at);
    return this.call(fn as FnName);
  }

  private call(fn: FnName): Expr {
    const at = this.toks[this.p - 1]!.at;
    let name = fn;
    let base: Expr | undefined;
    let power: Expr | undefined;
    for (;;) {
      if (fn === 'log' && this.eat('_')) base = this.arg();
      else if (this.eat('^')) power = this.arg();
      else break;
    }
    const inverse = INVERSE[fn];
    if (inverse && power?.t === 'neg' && power.x.t === 'num' && power.x.v === '1') {
      name = inverse;
      power = undefined;
    }
    const a = this.args();
    if (base) a.push(base);
    const [min, max] = ARITY[name];
    if (a.length < min || a.length > max) {
      throw new ParseError(t(min > 1 ? '{name} braucht zwei Werte, getrennt mit {sep}.' : '{name} braucht einen Wert.', { name: t(name), sep: numberFormat.value.decimal === '.' ? ',' : ';' }), at, 'args');
    }
    const e: Expr = { t: 'fn', n: name, a };
    return power ? { t: 'pow', b: e, e: power } : e;
  }

  private args(): Expr[] {
    if (this.peek() !== '(') {
      // sin 2x cos x: das Argument endet vor der nächsten Funktion.
      return [this.juxtaposed(() => !((this.peek() ?? '') in COMMAND_FN) && !this.toks[this.p]!.name)];
    }
    this.p++;
    const bars = this.bars;
    this.bars = 0;
    const a: Expr[] = [];
    if (!this.eat(')')) {
      do a.push(this.sum()); while (this.eat(';'));
      this.close(')');
    }
    this.bars = bars;
    return a;
  }

  private fraction(): Expr {
    this.p++;
    const order = this.differentialOperator();
    if (order) return this.derivative(order);
    const n = this.arg();
    return { t: 'div', n, d: this.arg() };
  }

  /** Erkennt {d^k}{dx^k} und liest es. */
  private differentialOperator(): { v: string; k: number } | null {
    const rest = this.toks.slice(this.p, this.p + 16).map((t) => t.v);
    const isD = (v: string | undefined) => v === D || v === 'd';
    if (rest[0] !== '{' || !isD(rest[1])) return null;
    let q = 2;
    const exponent = (): number | null => {
      if (rest[q] !== '^') return 1;
      const braced = rest[q + 1] === '{';
      const digit = rest[q + (braced ? 2 : 1)] ?? '';
      if (!/^[1-9]$/.test(digit)) return null;
      q += braced ? 4 : 2;
      return Number(digit);
    };
    const top = exponent();
    if (rest[q] !== '}' || rest[q + 1] !== '{' || !isD(rest[q + 2])) return null;
    const start = this.p;
    this.p += q + 3;
    const v = this.variable();
    q += 4;
    const bottom = exponent();
    this.p = start;
    if (rest[q] !== '}' || top === null || top !== bottom) {
      throw new ParseError(t('Oben und unten muss dieselbe Ordnung der Ableitung stehen.'), this.offset());
    }
    this.p = start + q + 1;
    return { v, k: top };
  }

  private derivative({ v, k }: { v: string; k: number }): Expr {
    const x = this.within(v, () => this.juxtaposed(() => true));
    if ((this.peek() !== '|' && this.peek() !== '\\rbar') || this.peek(1) !== '_') return { t: 'diff', x, v, k };
    this.p += 2;
    if (!this.eat('{')) throw this.missing();
    const at = this.offset();
    if (this.variable() !== v || !this.eat('=')) throw new ParseError(t('Schreibe die Stelle als {v}=…', { v }), at);
    const point = this.sum();
    if (!this.eat('}')) throw this.missing();
    return { t: 'diff', x, v, k, at: point };
  }

  private differentialAt(i: number): boolean {
    const v = this.toks[i]?.v;
    if (v === D) return true;
    const next = this.toks[i + 1]?.v ?? '';
    return v === 'd' && this.openIntegrals > 0 && (isLetter(next) || next === '\\imaginaryI' || next === '\\exponentialE');
  }

  private integral(): Expr {
    const at = this.offset();
    this.p++;
    let lo: Expr | undefined;
    let hi: Expr | undefined;
    for (;;) {
      if (this.eat('_')) lo = this.arg();
      else if (this.eat('^')) hi = this.arg();
      else break;
    }
    if (!lo !== !hi) throw new ParseError(t('Das Integral braucht beide Grenzen oder keine.'), at);
    this.openIntegrals++;
    const v = this.integrationVariable();
    const x = this.within(v, () => (this.differentialAt(this.p) ? ({ t: 'num', v: '1' } as const) : this.sum()));
    if (!this.differentialAt(this.p)) throw new ParseError(t(NO_DX), this.offset());
    this.p += 2;
    this.openIntegrals--;
    return lo && hi ? { t: 'int', x, v, lo, hi } : { t: 'int', x, v };
  }

  /** Die Variable steht erst hinter dem Integranden, bestimmt aber schon, wie er gelesen wird. */
  private integrationVariable(): string {
    let depth = 0;
    let inner = 0;
    for (let i = this.p; i < this.toks.length && depth >= 0; i++) {
      const { v } = this.toks[i]!;
      if (v === '{' || v === '(') depth++;
      else if (v === '}' || v === ')') depth--;
      else if (v === '\\int') inner++;
      else if (depth === 0 && this.differentialAt(i) && inner-- <= 0) {
        const start = this.p;
        this.p = i + 1;
        const name = this.variable();
        this.p = start;
        return name;
      }
    }
    throw new ParseError(t(NO_DX), this.end);
  }

  private series(kind: 'sum' | 'prod'): Expr {
    const at = this.offset();
    this.p++;
    let v: string | undefined;
    let lo: Expr | undefined;
    let hi: Expr | undefined;
    for (;;) {
      if (this.eat('_')) {
        if (!this.eat('{')) throw this.missing();
        v = this.variable();
        if (!this.eat('=')) throw new ParseError(t('Schreibe unten die Laufvariable mit Startwert, zum Beispiel k=1.'), this.offset());
        lo = this.sum();
        if (!this.eat('}')) throw this.missing();
      } else if (this.eat('^')) hi = this.arg();
      else break;
    }
    if (!v || !lo || !hi) throw new ParseError(t('Hier fehlen Startwert oder Endwert.'), at);
    return { t: kind, x: this.within(v, () => this.term()), v, lo, hi };
  }

  private limit(): Expr {
    this.p++;
    if (!this.eat('_') || !this.eat('{')) throw this.missing();
    const v = this.variable();
    if (!this.eat('\\to')) throw new ParseError(t('Schreibe unten zum Beispiel x→0.'), this.offset());
    const to = this.limitPoint();
    return { t: 'lim', x: this.within(v, () => this.term()), v, ...to };
  }

  /** Liest bis zur schließenden Klammer; ein + oder − als letzte Hochzahl ist die Richtung. */
  private limitPoint(): { to: Expr; dir: '+' | '-' | 'both' } {
    let depth = 0;
    let end = this.p;
    while (end < this.toks.length && (depth > 0 || this.toks[end]!.v !== '}')) {
      if (this.toks[end]!.v === '{') depth++;
      if (this.toks[end]!.v === '}') depth--;
      end++;
    }
    const tail = this.toks.slice(this.p, end).map((t) => t.v);
    const braced = tail.at(-1) === '}' && tail.at(-3) === '{' && tail.at(-4) === '^';
    const sign = braced ? tail.at(-2) : tail.at(-2) === '^' ? tail.at(-1) : undefined;
    const dir = sign === '+' || sign === '-' ? sign : 'both';
    const stop = dir === 'both' ? end : end - (braced ? 4 : 2);
    const inner = new Parser(this.toks.slice(this.p, stop), this.toks[stop]?.at ?? this.end);
    inner.bound = [...this.bound];
    const to = inner.sum();
    if (inner.p < inner.toks.length) throw new ParseError(t('Das passt an dieser Stelle nicht.'), inner.offset());
    this.p = end + 1;
    return { to, dir };
  }
}

function times(a: Expr, b: Expr): Expr {
  const factors = (e: Expr) => (e.t === 'mul' && !e.of ? e.a : [e]);
  return { t: 'mul', a: [...factors(a), ...factors(b)] };
}

/** Liest LaTeX aus dem Eingabefeld oder der Zwischenablage als Formelbaum. */
export function parse(latex: string): Result<Expr> {
  try {
    return { ok: true, value: new Parser(tokenize(latex), latex.length).formula() };
  } catch (error) {
    if (error instanceof ParseError) return { ok: false, error: error.info };
    throw error;
  }
}

/** Steht ein Gleichheitszeichen da, das nicht nur zur unteren Grenze einer Summe gehört? */
export const isEquation = (latex: string): boolean => latex.replace(/_\{\w=/g, '').includes('=');

/** Zerlegt eine Gleichung in linke und rechte Seite; ohne = ist die rechte Seite 0. */
export function parseEquation(latex: string): Result<[Expr, Expr]> {
  const sides = latex.split('=');
  if (sides.length > 2) return { ok: false, error: { kind: 'syntax', message: t('Schreibe nur ein Gleichheitszeichen.') } };
  if (sides.length === 2 && sides.some((s) => !s.trim()) && latex.trim() !== '=') {
    return { ok: false, error: { kind: 'syntax', message: t('Eine Seite der Gleichung ist leer.') } };
  }
  const left = parse(sides[0]!);
  if (!left.ok) return left;
  const right = parse(sides[1] ?? '0');
  return right.ok ? { ok: true, value: [left.value, right.value] } : right;
}

/** Schreibweise zum Speichern: Komma als Dezimalzeichen, Semikolon zwischen Werten, unabhängig von der Einstellung. */
export function canonical(latex: string): string {
  const point = numberFormat.value.decimal === '.';
  return latex.replace(/\{,\}|\\,|,|\\(?:left|right)\.|\.(?=\d)/g, (m) => (m === '.' ? '{,}' : m === ',' ? (point ? ';' : '{,}') : m));
}
