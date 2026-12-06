// Kleine Formeln für Animationsflächen ("200 - 4*h", "abs(wind) > 0.05 ? 1 : 0", "T > 39 ? 'red' : 'blue'").
// Wird einmal übersetzt und dann je Bild ausgewertet; kein eval, nur Rechnen mit Zahlen und Texten.
// Signale (Namen) kommen aus env; ein unbekannter Name ist NaN, damit eine halb fertige Fläche trotzdem zeichnet.

export type Value = number | string;
export type Env = Readonly<Record<string, Value | undefined>>;
export interface Compiled { (env: Env): Value; /** benutzte Namen (Signale) */ names: string[]; /** nur eine Zahl, ohne Namen */ constant?: Value }

const deg = Math.PI / 180;
const num = (v: Value) => (typeof v === 'number' ? v : Number(v));
export const FUNCTIONS: Record<string, (...a: number[]) => number> = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan, atan2: Math.atan2,
  sind: x => Math.sin(x * deg), cosd: x => Math.cos(x * deg), tand: x => Math.tan(x * deg),
  abs: Math.abs, sign: Math.sign, sqrt: Math.sqrt, exp: Math.exp, log: Math.log, log10: Math.log10, pow: Math.pow,
  floor: Math.floor, ceil: Math.ceil, round: (x, n = 0) => Math.round(x * 10 ** n) / 10 ** n, hypot: Math.hypot,
  min: (...a) => Math.min(...a), max: (...a) => Math.max(...a),
  clamp: (x, lo, hi) => Math.min(Math.max(x, lo), hi),
  /** Rest, der wie in MATLAB immer das Vorzeichen des Teilers hat (Muster, die mitlaufen) */
  mod: (x, m) => ((x % m) + m) % m,
  deg: x => x / deg, rad: x => x * deg,
  /** lineare Abbildung von [a, b] auf [c, d] */
  map: (x, a, b, c, d) => c + ((x - a) / (b - a)) * (d - c),
};
// Kein e: so heißt in der Regelungstechnik die Regeldifferenz.
const CONSTANTS: Record<string, number> = { pi: Math.PI, inf: Infinity, true: 1, false: 0 };

export class ExprError extends Error {
  constructor(message: string, readonly source: string, readonly at: number) { super(`${message} (in „${source}“, Zeichen ${at + 1})`); }
}

type Tok = { k: 'num'; v: number; at: number } | { k: 'str'; v: string; at: number } | { k: 'id'; v: string; at: number } | { k: 'op'; v: string; at: number } | { k: 'end'; at: number };

function lex(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    const n = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(src.slice(i));
    if (n) { out.push({ k: 'num', v: Number(n[0]), at: i }); i += n[0].length; continue; }
    const id = /^[\p{L}_][\p{L}\p{N}_.]*/u.exec(src.slice(i));
    if (id) { out.push({ k: 'id', v: id[0], at: i }); i += id[0].length; continue; }
    if (c === '"' || c === "'") {
      const end = src.indexOf(c, i + 1);
      if (end < 0) throw new ExprError('Text ohne schließendes Anführungszeichen', src, i);
      out.push({ k: 'str', v: src.slice(i + 1, end), at: i }); i = end + 1; continue;
    }
    const op = ['<=', '>=', '==', '!=', '&&', '||'].find(o => src.startsWith(o, i)) ?? ('+-*/%^()<>!?:,'.includes(c) ? c : undefined);
    if (!op) throw new ExprError(`Unerwartetes Zeichen „${c}“`, src, i);
    out.push({ k: 'op', v: op, at: i }); i += op.length;
  }
  out.push({ k: 'end', at: src.length });
  return out;
}

type Fn = (env: Env) => Value;

/** Übersetzt eine Formel. Zahlen bleiben Zahlen (schnell); Fehler nennen die Stelle. */
export function compile(source: string | number): Compiled {
  if (typeof source === 'number') { const f = (() => source) as unknown as Compiled; f.names = []; f.constant = source; return f; }
  const toks = lex(source), names = new Set<string>();
  let p = 0;
  const peek = () => toks[p], take = () => toks[p++];
  const isOp = (v: string) => { const t = peek(); return t.k === 'op' && t.v === v; };
  const expect = (v: string) => { if (!isOp(v)) throw new ExprError(`„${v}“ erwartet`, source, peek().at); p++; };
  const bin = (a: Fn, b: Fn, f: (x: Value, y: Value) => Value): Fn => env => f(a(env), b(env));

  function ternary(): Fn {
    const c = or();
    if (!isOp('?')) return c;
    p++;
    const a = ternary(); expect(':'); const b = ternary();
    return env => (num(c(env)) ? a(env) : b(env));
  }
  function or(): Fn { let a = and(); while (isOp('||')) { p++; const l = a, r = and(); a = env => (num(l(env)) || num(r(env)) ? 1 : 0); } return a; }
  function and(): Fn { let a = cmp(); while (isOp('&&')) { p++; const l = a, r = cmp(); a = env => (num(l(env)) && num(r(env)) ? 1 : 0); } return a; }
  function cmp(): Fn {
    const a = add(), t = peek();
    if (t.k !== 'op' || !['<', '<=', '>', '>=', '==', '!='].includes(t.v)) return a;
    p++;
    const b = add();
    switch (t.v) {
      case '<': return bin(a, b, (x, y) => +(num(x) < num(y)));
      case '<=': return bin(a, b, (x, y) => +(num(x) <= num(y)));
      case '>': return bin(a, b, (x, y) => +(num(x) > num(y)));
      case '>=': return bin(a, b, (x, y) => +(num(x) >= num(y)));
      case '==': return bin(a, b, (x, y) => +(x === y));
      default: return bin(a, b, (x, y) => +(x !== y));
    }
  }
  function add(): Fn {
    let a = mul();
    for (;;) {
      if (isOp('+')) { p++; a = bin(a, mul(), (x, y) => (typeof x === 'string' || typeof y === 'string' ? `${x}${y}` : x + y)); }
      else if (isOp('-')) { p++; a = bin(a, mul(), (x, y) => num(x) - num(y)); }
      else return a;
    }
  }
  function mul(): Fn {
    let a = unary();
    for (;;) {
      if (isOp('*')) { p++; a = bin(a, unary(), (x, y) => num(x) * num(y)); }
      else if (isOp('/')) { p++; a = bin(a, unary(), (x, y) => num(x) / num(y)); }
      else if (isOp('%')) { p++; a = bin(a, unary(), (x, y) => num(x) % num(y)); }
      else return a;
    }
  }
  function unary(): Fn {
    if (isOp('-')) { p++; const a = unary(); return env => -num(a(env)); }
    if (isOp('+')) { p++; return unary(); }
    if (isOp('!')) { p++; const a = unary(); return env => +!num(a(env)); }
    return power();
  }
  function power(): Fn {
    const a = primary();
    if (!isOp('^')) return a;
    p++;
    return bin(a, unary(), (x, y) => num(x) ** num(y));
  }
  function primary(): Fn {
    const t = take();
    if (t.k === 'num') { const v = t.v; return () => v; }
    if (t.k === 'str') { const v = t.v; return () => v; }
    if (t.k === 'op' && t.v === '(') { const a = ternary(); expect(')'); return a; }
    if (t.k === 'id') {
      if (isOp('(')) {
        p++;
        const f = FUNCTIONS[t.v];
        if (!f) throw new ExprError(`Unbekannte Funktion ${t.v}`, String(source), t.at);
        const args: Fn[] = [];
        if (!isOp(')')) { args.push(ternary()); while (isOp(',')) { p++; args.push(ternary()); } }
        expect(')');
        return env => f(...args.map(a => num(a(env))));
      }
      if (t.v in CONSTANTS) { const v = CONSTANTS[t.v]; return () => v; }
      const name = t.v;
      names.add(name);
      return env => env[name] ?? NaN;
    }
    throw new ExprError(t.k === 'end' ? 'Formel endet zu früh' : `Unerwartet: ${'v' in t ? t.v : ''}`, String(source), t.at);
  }

  const root = ternary();
  if (peek().k !== 'end') throw new ExprError('Unerwartet nach dem Ende der Formel', source, peek().at);
  const f = root as Compiled;
  f.names = [...names];
  if (!names.size) { const v = root({}); f.constant = v; }
  return f;
}

/** Text mit eingebetteten Formeln: "Kurs {psi:0} °" (nach dem Doppelpunkt die Nachkommastellen). */
export function template(source: string): Compiled {
  const parts: (string | { f: Compiled; digits?: number })[] = [];
  let i = 0;
  while (i < source.length) {
    const a = source.indexOf('{', i);
    if (a < 0) { parts.push(source.slice(i)); break; }
    const b = source.indexOf('}', a);
    if (b < 0) throw new ExprError('„}“ fehlt', source, a);
    parts.push(source.slice(i, a));
    const inner = source.slice(a + 1, b), m = /:(\d+)\s*$/.exec(inner);
    parts.push({ f: compile(m ? inner.slice(0, m.index) : inner), digits: m ? Number(m[1]) : undefined });
    i = b + 1;
  }
  const f = ((env: Env) => parts.map(q => {
    if (typeof q === 'string') return q;
    const v = q.f(env);
    if (typeof v === 'string') return v;
    if (!Number.isFinite(v)) return '—';
    return (q.digits === undefined ? String(+v.toPrecision(6)) : v.toFixed(q.digits)).replace('-', '−');
  }).join('')) as Compiled;
  f.names = [...new Set(parts.flatMap(q => (typeof q === 'string' ? [] : q.f.names)))];
  if (!f.names.length) f.constant = f({});
  return f;
}

/** Wert als Zahl (für Lage, Größe, Winkel) */
export const asNumber = num;
