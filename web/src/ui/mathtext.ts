// Formelsatz für Diagrammbeschriftungen wie in MATLAB (Eigenschaft Interpreter): "tex" (Vorgabe), "latex" und "none".
// Eigener kleiner Setzer: Text wird in Boxen (Breite, Höhe über und Tiefe unter der Grundlinie) zerlegt und mit den
// Befehlen von Ctx2D gezeichnet. Darum sehen Canvas und SVG-Export gleich aus (KaTeX setzt HTML, nicht Canvas).
//
// tex:   griechische Buchstaben und Zeichen (\alpha, \omega, \cdot, \infty, \leq …), x^2, x_{max}, Gruppen {…},
//        \bf, \it, \rm, \color{red}. Wie MATLAB: ^ und _ ohne Klammern gelten für ein Zeichen.
// latex: Text, Formeln zwischen $…$ (auch $$…$$). In Formeln zusätzlich \frac{a}{b}, \sqrt{x}, \sqrt[n]{x},
//        \dot, \ddot, \hat, \bar, \vec, \tilde, \mathrm/\text/\mathbf, \sin, \cos …, Abstände \, \; \quad;
//        Buchstaben kursiv, verschachtelte Indizes.
// Unbekannte Befehle bleiben als Text stehen (\foo), damit Tippfehler sichtbar sind.
import type { Ctx2D } from './scope';

/** "name": TeX für Signalnamen im Modell (Scope, Daten-Inspektor): ^ und _ ohne Klammern gelten für das ganze folgende
 *  Wort (q_zu → q mit Index zu), weil Signalnamen so gemeint sind. Skripte bleiben bei MATLABs "tex" (ein Zeichen). */
export type Interpreter = 'tex' | 'latex' | 'none' | 'name';

interface Style { size: number; italic: boolean; bold: boolean; weight?: string; family: string; color?: string; upright?: boolean }

type Node =
  | { k: 'text'; s: string; st: Style }
  | { k: 'row'; items: Node[] }
  | { k: 'script'; base: Node; sup?: Node; sub?: Node; size: number }
  | { k: 'frac'; num: Node; den: Node; st: Style }
  | { k: 'sqrt'; body: Node; index?: Node; st: Style }
  | { k: 'accent'; body: Node; acc: string; st: Style }
  | { k: 'space'; em: number; size: number };

/** Gesetzter Text: Breite, Höhe über (a) und Tiefe unter (d) der Grundlinie, Zeichnen mit Grundlinie bei (x, y) */
export interface Box { w: number; a: number; d: number; draw(g: Ctx2D, x: number, y: number): void }

const GREEK: Record<string, string> = {
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ϵ', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', vartheta: 'ϑ',
  iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', varpi: 'ϖ', rho: 'ρ', varrho: 'ϱ', sigma: 'σ',
  varsigma: 'ς', tau: 'τ', upsilon: 'υ', phi: 'ϕ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
  Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Upsilon: 'Υ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
};
const SYMBOLS: Record<string, string> = {
  cdot: '·', times: '×', div: '÷', pm: '±', mp: '∓', infty: '∞', leq: '≤', le: '≤', geq: '≥', ge: '≥', neq: '≠', ne: '≠',
  approx: '≈', sim: '∼', simeq: '≃', cong: '≅', equiv: '≡', propto: '∝', ll: '≪', gg: '≫', circ: '∘', bullet: '•', deg: '°',
  partial: '∂', nabla: '∇', int: '∫', oint: '∮', sum: '∑', prod: '∏', surd: '√', in: '∈', notin: '∉', subset: '⊂', supset: '⊃',
  subseteq: '⊆', supseteq: '⊇', cap: '∩', cup: '∪', forall: '∀', exists: '∃', neg: '¬', wedge: '∧', vee: '∨', angle: '∠',
  perp: '⊥', parallel: '∥', mid: '∣', ldots: '…', cdots: '⋯', dots: '…', prime: '′', emptyset: '∅', Re: 'ℜ', Im: 'ℑ', aleph: 'ℵ',
  hbar: 'ℏ', ell: 'ℓ', rightarrow: '→', to: '→', leftarrow: '←', gets: '←', leftrightarrow: '↔', Rightarrow: '⇒',
  Leftarrow: '⇐', Leftrightarrow: '⇔', uparrow: '↑', downarrow: '↓', mapsto: '↦', langle: '⟨', rangle: '⟩', lfloor: '⌊',
  rfloor: '⌋', lceil: '⌈', rceil: '⌉', copyright: '©', clubsuit: '♣', diamondsuit: '♦', heartsuit: '♥', spadesuit: '♠',
  otimes: '⊗', oplus: '⊕', ast: '∗', star: '⋆', lbrace: '{', rbrace: '}', vert: '|', Vert: '‖', backslash: '\\',
};
/** Funktionsnamen, in Formeln aufrecht */
const FUNCS = new Set(['sin', 'cos', 'tan', 'cot', 'sinh', 'cosh', 'tanh', 'arcsin', 'arccos', 'arctan', 'exp', 'log', 'ln', 'lg',
  'max', 'min', 'sup', 'inf', 'lim', 'arg', 'det', 'dim', 'ker', 'deg', 'sgn', 'Re', 'Im']);
const SPACES: Record<string, number> = { ',': 0.17, ':': 0.22, ';': 0.28, ' ': 0.33, '!': -0.17, quad: 1, qquad: 2 };
const ACCENTS = new Set(['dot', 'ddot', 'hat', 'bar', 'vec', 'tilde', 'overline', 'widehat', 'widetilde']);
const NAMED_COLORS: Record<string, string> = {
  red: '#ff0000', green: '#00a000', blue: '#0000ff', black: '#000000', white: '#ffffff', cyan: '#00bcd4', magenta: '#ff00ff',
  yellow: '#d4b000', gray: '#808080', orange: '#ff8c00', darkGreen: '#006400', lightBlue: '#5fa8ff',
};
const SCRIPT = 0.7, FRAC = 0.85, MIN_SIZE = 6;
const BINARY = new Set(['+', '−', '=', '<', '>', '±', '×', '·', '≤', '≥', '≠', '≈', '→', '∓', '÷', '≡', '∼', '∝']);

/** Grundschrift aus g.font ("600 12px system-ui", "italic 11px serif") */
function baseStyle(font: string): Style {
  const m = /^\s*(italic\s+)?(?:(\d{3}|bold)\s+)?([\d.]+)px\s+(.+)$/.exec(font);
  if (!m) return { size: 10, italic: false, bold: false, family: 'sans-serif' };
  return { size: Number(m[3]), italic: !!m[1], bold: m[2] === 'bold' || Number(m[2]) >= 600, weight: m[2], family: m[4] };
}
const fontOf = (st: Style) =>
  `${st.italic ? 'italic ' : ''}${st.bold ? (st.weight && st.weight !== 'bold' && Number(st.weight) >= 600 ? st.weight : '600') + ' ' : ''}${Math.round(st.size * 100) / 100}px ${st.family}`;
const scaled = (st: Style, f: number): Style => ({ ...st, size: Math.max(MIN_SIZE, st.size * f) });

class Parser {
  private i = 0;
  constructor(private s: string, private interp: Interpreter) {}

  parse(st: Style): Node {
    if (this.interp === 'latex') return this.seq(st, 'text', 'end');
    return this.seq(st, 'tex', 'end');
  }

  /** Folge bis zum Ende, zur schließenden Klammer oder zum Ende der Formel ($) */
  private seq(st: Style, mode: 'tex' | 'text' | 'math', until: 'end' | '}' | '$'): Node {
    st = { ...st };
    const items: Node[] = [];
    const push = (s: string, style: Style) => {
      const last = items[items.length - 1];
      if (last?.k === 'text' && sameStyle(last.st, style) && !(mode === 'math' && (BINARY.has(s) || BINARY.has(last.s.slice(-1))))) last.s += s;
      else if (mode === 'math' && BINARY.has(s) && items.length) {
        items.push({ k: 'space', em: 0.22, size: style.size }, { k: 'text', s, st: { ...style, italic: false } }, { k: 'space', em: 0.22, size: style.size });
      } else items.push({ k: 'text', s, st: style });
    };
    while (this.i < this.s.length) {
      const c = this.s[this.i];
      if (c === '}' && until === '}') { this.i++; break; }
      if (c === '$' && this.interp === 'latex') {
        if (mode === 'math') { break; }   // Ende der Formel, der Aufrufer überspringt das $
        const double = this.s[this.i + 1] === '$';
        this.i += double ? 2 : 1;
        items.push(this.seq(st, 'math', '$'));
        if (this.s[this.i] === '$') this.i += double && this.s[this.i + 1] === '$' ? 2 : 1;
        continue;
      }
      if (c === '{' && mode !== 'text') { this.i++; items.push(this.seq(st, mode, '}')); continue; }
      if ((c === '^' || c === '_') && mode !== 'text') {
        this.i++;
        const arg = this.arg(scaled(st, SCRIPT), mode);
        let last = items.pop();
        if (last?.k === 'space') { items.push(last); last = undefined; }
        const base: Node = last ?? { k: 'text', s: '', st };
        const key = c === '^' ? 'sup' : 'sub';
        if (base.k === 'script' && !base[key]) { base[key] = arg; items.push(base); }
        else items.push({ k: 'script', base, [key]: arg, size: st.size });
        continue;
      }
      if (c === '\\') {
        const cmd = this.command();
        // Schriftwechsel gelten bis zum Ende der Gruppe
        // wie in TeX schluckt ein Schriftwechsel das folgende Leerzeichen
        const eat = () => { if (this.s[this.i] === ' ') this.i++; };
        if (cmd === 'bf') { st.bold = true; eat(); continue; }
        if (cmd === 'it') { st.italic = true; st.upright = false; eat(); continue; }
        if (cmd === 'rm') { st.italic = false; st.bold = false; st.upright = true; eat(); continue; }
        if (cmd === 'sl') { st.italic = true; eat(); continue; }
        if (cmd === 'color') { const name = this.braced(); if (name !== null) { st.color = NAMED_COLORS[name] ?? name; continue; } }
        const node = this.commandNode(cmd, st, mode);
        if (node) {
          if (node.k === 'text') push(node.s, node.st); else items.push(node);
        }
        continue;
      }
      this.i++;
      if (mode === 'math') {
        if (c === ' ' || c === '\t') continue;           // Leerzeichen zählen in Formeln nicht
        const ch = c === '-' ? '−' : c === '*' ? '∗' : c === "'" ? '′' : c;
        const letter = /\p{L}/u.test(c);
        push(ch, { ...st, italic: letter && !st.upright ? true : st.italic && !/[0-9]/.test(c) && letter });
      } else push(c, st);
    }
    return items.length === 1 ? items[0] : { k: 'row', items };
  }

  /** Argument von ^, _, \frac …: {Gruppe}, ein Befehl oder ein Zeichen */
  private arg(st: Style, mode: 'tex' | 'text' | 'math'): Node {
    while (mode === 'math' && this.s[this.i] === ' ') this.i++;
    const c = this.s[this.i];
    if (c === undefined) return { k: 'text', s: '', st };
    if (c === '{') { this.i++; return this.seq(st, mode, '}'); }
    if (c === '\\') { const cmd = this.command(); return this.commandNode(cmd, st, mode) ?? { k: 'text', s: '', st }; }
    if (this.interp === 'name') {
      const m = /^[\p{L}\p{N}]+/u.exec(this.s.slice(this.i));
      if (m) { this.i += m[0].length; return { k: 'text', s: m[0], st }; }
    }
    this.i++;
    const ch = mode === 'math' && c === '-' ? '−' : c;
    return { k: 'text', s: ch, st: mode === 'math' && /\p{L}/u.test(c) && !st.upright ? { ...st, italic: true } : st };
  }

  /** Name nach dem Backslash: Buchstabenfolge oder ein einzelnes Zeichen */
  private command(): string {
    this.i++;
    const m = /^[A-Za-z]+/.exec(this.s.slice(this.i));
    if (m) { this.i += m[0].length; return m[0]; }
    const c = this.s[this.i] ?? '';
    this.i++;
    return c;
  }

  /** {Inhalt} als roher Text (für \color) */
  private braced(): string | null {
    if (this.s[this.i] !== '{') return null;
    const end = this.s.indexOf('}', this.i);
    if (end < 0) return null;
    const v = this.s.slice(this.i + 1, end);
    this.i = end + 1;
    return v;
  }

  private commandNode(cmd: string, st: Style, mode: 'tex' | 'text' | 'math'): Node | null {
    if (cmd === '') return { k: 'text', s: '\\', st };
    if (cmd.length === 1 && !/[A-Za-z]/.test(cmd)) {
      if (cmd in SPACES && mode !== 'tex') return { k: 'space', em: SPACES[cmd], size: st.size };
      if (cmd === '\\') return { k: 'text', s: '\\', st };
      return { k: 'text', s: cmd, st: { ...st, italic: false } };   // \{ \} \_ \^ \$ \% \&
    }
    const g = mode === 'text' ? undefined : GREEK[cmd] ?? SYMBOLS[cmd];   // im Text außerhalb $…$ wie LaTeX nicht
    if (g !== undefined) return { k: 'text', s: g, st: { ...st, italic: false } };
    if (mode === 'math' || (mode === 'text' && /^(text|textbf|textit|textrm|mathrm)$/.test(cmd))) {
      if (cmd in SPACES) return { k: 'space', em: SPACES[cmd], size: st.size };
      if (FUNCS.has(cmd) && mode === 'math') return { k: 'row', items: [{ k: 'text', s: cmd, st: { ...st, italic: false } }, { k: 'space', em: 0.17, size: st.size }] };
      if (cmd === 'frac' || cmd === 'dfrac' || cmd === 'tfrac') {
        const fs = scaled(st, FRAC);
        return { k: 'frac', num: this.arg(fs, 'math'), den: this.arg(fs, 'math'), st };
      }
      if (cmd === 'sqrt') {
        let index: Node | undefined;
        if (this.s[this.i] === '[') {
          const end = this.s.indexOf(']', this.i);
          if (end > 0) { index = new Parser(this.s.slice(this.i + 1, end), 'latex').mathOf(scaled(st, 0.6)); this.i = end + 1; }
        }
        return { k: 'sqrt', body: this.arg(st, 'math'), index, st };
      }
      if (ACCENTS.has(cmd)) return { k: 'accent', acc: cmd, body: this.arg(st, 'math'), st };
      if (cmd === 'mathrm' || cmd === 'text' || cmd === 'textrm' || cmd === 'operatorname') return this.arg({ ...st, italic: false, upright: true }, cmd === 'mathrm' || cmd === 'operatorname' ? 'math' : 'text');
      if (cmd === 'mathbf' || cmd === 'textbf' || cmd === 'boldsymbol') return this.arg({ ...st, bold: true, italic: cmd === 'boldsymbol' }, 'math');
      if (cmd === 'mathit' || cmd === 'textit') return this.arg({ ...st, italic: true }, 'math');
      if (cmd === 'left' || cmd === 'right' || cmd === 'big' || cmd === 'Big' || cmd === 'displaystyle') {
        if (this.s[this.i] === '.') this.i++;    // \left. ist unsichtbar
        return null;
      }
    }
    return { k: 'text', s: '\\' + cmd, st: { ...st, italic: false } };
  }

  /** Inhalt als Formel (für den Index von \sqrt[n]) */
  mathOf(st: Style): Node { return this.seq(st, 'math', 'end'); }
}

const sameStyle = (a: Style, b: Style) => a.size === b.size && a.italic === b.italic && a.bold === b.bold && a.color === b.color && a.family === b.family && a.weight === b.weight;

function layout(g: Ctx2D, n: Node): Box {
  switch (n.k) {
    case 'text': {
      g.font = fontOf(n.st);
      const w = g.measureText(n.s).width + (n.st.italic && n.s ? n.st.size * 0.04 : 0);
      const st = n.st;
      return {
        w, a: n.s ? st.size * 0.74 : 0, d: n.s ? st.size * 0.22 : 0,
        draw(g, x, y) { if (!n.s) return; g.font = fontOf(st); if (st.color) g.fillStyle = st.color; g.fillText(n.s, x, y); },
      };
    }
    case 'space': return { w: n.em * n.size, a: 0, d: 0, draw() {} };
    case 'row': {
      const boxes = n.items.map(i => layout(g, i));
      return {
        w: boxes.reduce((s, b) => s + b.w, 0), a: Math.max(0, ...boxes.map(b => b.a)), d: Math.max(0, ...boxes.map(b => b.d)),
        draw(g, x, y) { const fill = g.fillStyle; for (const b of boxes) { b.draw(g, x, y); g.fillStyle = fill; x += b.w; } },
      };
    }
    case 'script': {
      const base = layout(g, n.base), sup = n.sup && layout(g, n.sup), sub = n.sub && layout(g, n.sub), s = n.size;
      const up = sup ? Math.max(base.a - sup.a * 0.55, s * 0.38) : 0;
      const down = sub ? Math.max(s * 0.18, base.d + (sub.a * 0.5 - s * 0.12)) : 0;
      const gap = s * 0.05;
      return {
        w: base.w + gap + Math.max(sup?.w ?? 0, sub?.w ?? 0),
        a: Math.max(base.a, sup ? up + sup.a : 0), d: Math.max(base.d, sub ? down + sub.d : 0),
        draw(g, x, y) {
          const fill = g.fillStyle;
          base.draw(g, x, y); g.fillStyle = fill;
          if (sup) { sup.draw(g, x + base.w + gap, y - up); g.fillStyle = fill; }
          if (sub) { sub.draw(g, x + base.w + gap, y + down); g.fillStyle = fill; }
        },
      };
    }
    case 'frac': {
      const num = layout(g, n.num), den = layout(g, n.den), s = n.st.size;
      const axis = s * 0.3, gap = Math.max(1.5, s * 0.14), lw = Math.max(0.8, s / 14), pad = s * 0.12;
      const w = Math.max(num.w, den.w) + 2 * pad;
      return {
        w, a: axis + lw / 2 + gap + num.d + num.a, d: Math.max(0, gap + lw / 2 + den.a + den.d - axis),
        draw(g, x, y) {
          const fill = g.fillStyle;
          num.draw(g, x + (w - num.w) / 2, y - axis - lw / 2 - gap - num.d); g.fillStyle = fill;
          den.draw(g, x + (w - den.w) / 2, y - axis + lw / 2 + gap + den.a); g.fillStyle = fill;
          g.save(); g.strokeStyle = String(fill); g.lineWidth = lw; g.setLineDash([]);
          g.beginPath(); g.moveTo(x + pad / 2, y - axis); g.lineTo(x + w - pad / 2, y - axis); g.stroke(); g.restore();
        },
      };
    }
    case 'sqrt': {
      const body = layout(g, n.body), index = n.index && layout(g, n.index), s = n.st.size;
      const pad = s * 0.14, lw = Math.max(0.8, s / 16), rw = s * 0.55, lead = index ? Math.max(0, index.w - rw * 0.45) : 0;
      const a = Math.max(body.a, s * 0.7) + pad + lw, d = Math.max(body.d, s * 0.2);
      return {
        w: lead + rw + body.w + s * 0.1, a: index ? Math.max(a, s * 0.4 + index.a + index.d) : a, d,
        draw(g, x, y) {
          const fill = g.fillStyle, top = y - a + lw / 2, bottom = y + d, x0 = x + lead;
          if (index) { index.draw(g, x0 + rw * 0.45 - index.w, y - s * 0.4 - index.d); g.fillStyle = fill; }
          g.save(); g.strokeStyle = String(fill); g.lineWidth = lw; g.setLineDash([]); g.beginPath();
          g.moveTo(x0 + s * 0.02, y - s * 0.28); g.lineTo(x0 + s * 0.14, y - s * 0.36); g.lineTo(x0 + rw * 0.48, bottom - lw);
          g.lineTo(x0 + rw - s * 0.06, top); g.lineTo(x0 + rw + body.w + s * 0.08, top); g.stroke(); g.restore();
          body.draw(g, x0 + rw, y); g.fillStyle = fill;
        },
      };
    }
    case 'accent': {
      const body = layout(g, n.body), s = n.st.size, h = s * 0.22, lw = Math.max(0.8, s / 14);
      const italicShift = n.body.k === 'text' && n.body.st.italic ? s * 0.08 : 0;
      // Kleinbuchstaben ohne Oberlänge (x, y, ω …): Akzent auf Höhe des x, sonst über der Box
      const top = n.body.k === 'text' && /^[acegmnopqrsuvwxyzıȷαγεϵικμνοπρστυφχψω]$/u.test(n.body.s) ? s * 0.5 : Math.max(body.a, s * 0.62);
      return {
        w: body.w, a: Math.max(body.a, top + h + s * 0.06), d: body.d,
        draw(g, x, y) {
          const fill = g.fillStyle;
          body.draw(g, x, y); g.fillStyle = fill;
          const cx = x + body.w / 2 + italicShift, base = y - top - s * 0.06, wide = n.acc === 'overline' || n.acc.startsWith('wide');
          const half = wide ? body.w / 2 : Math.min(body.w / 2, s * 0.24);
          g.save(); g.strokeStyle = String(fill); g.fillStyle = fill; g.lineWidth = lw; g.setLineDash([]); g.beginPath();
          switch (n.acc) {
            case 'dot': g.arc(cx, base - h / 2, lw * 0.9, 0, 2 * Math.PI); g.fill(); break;
            case 'ddot': g.arc(cx - s * 0.12, base - h / 2, lw * 0.9, 0, 2 * Math.PI); g.fill(); g.beginPath(); g.arc(cx + s * 0.12, base - h / 2, lw * 0.9, 0, 2 * Math.PI); g.fill(); break;
            case 'hat': case 'widehat': g.moveTo(cx - half, base); g.lineTo(cx, base - h); g.lineTo(cx + half, base); g.stroke(); break;
            case 'tilde': case 'widetilde':
              g.moveTo(cx - half, base - h * 0.3); g.lineTo(cx - half / 3, base - h); g.lineTo(cx + half / 3, base - h * 0.3); g.lineTo(cx + half, base - h); g.stroke(); break;
            case 'vec': g.moveTo(cx - half, base - h / 2); g.lineTo(cx + half, base - h / 2); g.moveTo(cx + half - h * 0.6, base - h); g.lineTo(cx + half, base - h / 2); g.lineTo(cx + half - h * 0.6, base); g.stroke(); break;
            default: g.moveTo(cx - half, base - h / 2); g.lineTo(cx + half, base - h / 2); g.stroke();   // bar, overline
          }
          g.restore();
        },
      };
    }
  }
}

/** Braucht der Text den Setzer? Sonst zeichnen die Aufrufer wie bisher mit fillText (gleiche Bilder wie vorher). */
export const isPlain = (text: string, interp: Interpreter = 'tex') =>
  interp === 'none' || !(interp === 'latex' ? /[\\$]/ : /[\\_^{}]/).test(text);

/** Setzt text in der aktuellen Schrift von g (g.font) */
export function richBox(g: Ctx2D, text: string, interp: Interpreter = 'tex'): Box {
  const st = baseStyle(g.font);
  if (isPlain(text, interp)) {
    const w = g.measureText(text).width;
    return { w, a: st.size * 0.74, d: st.size * 0.22, draw(g, x, y) { g.fillText(text, x, y); } };
  }
  const font = g.font, align = g.textAlign;
  const box = layout(g, new Parser(text, interp).parse(st));
  g.font = font;
  return {
    w: box.w, a: box.a, d: box.d,
    draw(g, x, y) {
      g.save(); g.textAlign = 'left';
      box.draw(g, align === 'right' || align === 'end' ? x - box.w : align === 'center' ? x - box.w / 2 : x, y);
      g.restore();
    },
  };
}

/** Wie fillText, aber mit Formelsatz; gibt die Box zurück (Breite, Höhe) */
export function fillRich(g: Ctx2D, text: string, x: number, y: number, interp: Interpreter = 'tex'): Box {
  const b = richBox(g, text, interp);
  b.draw(g, x, y);
  return b;
}
