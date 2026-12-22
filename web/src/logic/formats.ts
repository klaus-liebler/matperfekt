// Dateien für Logikaufnahmen: sigrok-Sitzung (.sr, lesen und schreiben, nach sigrok.org/wiki/File_format:Sigrok/v2),
// VCD (lesen und schreiben, IEEE 1364), rohe Bytes (lesen und schreiben), CSV (schreiben).
import { unzip } from '../paper/unzip';
import { zipStore } from '../project/zip';
import { Capture, MAX_SAMPLES } from './capture';

const enc = new TextEncoder(), dec = new TextDecoder();
const defaults = () => Array.from({ length: 8 }, (_, k) => `D${k}`);

export function rateText(r: number): string { return r >= 1e6 ? `${r / 1e6} MHz` : r >= 1e3 ? `${r / 1e3} kHz` : `${r} Hz`; }
export function parseRate(s: string): number {
  const m = /^\s*([\d.]+)\s*([kMG]?)(?:Hz)?\s*$/i.exec(s);
  if (!m) throw new Error(`Abtastrate „${s}“ nicht lesbar`);
  return Number(m[1]) * ({ '': 1, k: 1e3, m: 1e6, g: 1e9 } as Record<string, number>)[m[2].toLowerCase()];
}

export function writeSr(cap: Capture): Uint8Array {
  const meta = `[global]\nsigrok version=0.5.2\n\n[device 1]\ncapturefile=logic-1\ntotal probes=8\nsamplerate=${rateText(cap.rate)}\ntotal analog=0\n${defaults().map((d, k) => `probe${k + 1}=${cap.names[k] || d}\n`).join('')}unitsize=1\n`;
  const entries = [{ path: 'version', data: enc.encode('2') }, { path: 'metadata', data: enc.encode(meta) }], PART = 4 << 20;
  for (let a = 0, k = 1; a < cap.n; a += PART, k++) entries.push({ path: `logic-1-${k}`, data: cap.slice(a, a + PART) });
  return zipStore(entries);
}

export async function readSr(file: Uint8Array): Promise<{ cap: Capture; note: string }> {
  const files = new Map((await unzip(file)).map(e => [e.path, e.data])), text = files.get('metadata');
  if (!text) throw new Error('Keine sigrok-Datei: „metadata“ fehlt');
  const kv = new Map<string, string>();
  for (const l of dec.decode(text).split(/[\r\n]+/)) { const m = /^\s*([^#=[]+?)\s*=\s*(.*?)\s*$/.exec(l); if (m && !kv.has(m[1])) kv.set(m[1], m[2]); }
  const base = kv.get('capturefile'), unit = Number(kv.get('unitsize') ?? 1);
  if (!base) throw new Error('Diese sigrok-Datei enthält keine Logikkanäle');
  const cap = new Capture(parseRate(kv.get('samplerate') ?? '')), probes = Number(kv.get('total probes') ?? 8);
  cap.names = defaults().map((d, k) => kv.get(`probe${k + 1}`) ?? (k < probes ? d : ''));
  const parts = files.has(base) ? [base] : [...files.keys()].filter(f => f.startsWith(`${base}-`)).sort((a, b) => +a.slice(base.length + 1) - +b.slice(base.length + 1));
  for (const p of parts) {
    const d = files.get(p)!;
    if (unit === 1) cap.append(d); else { const o = new Uint8Array(Math.floor(d.length / unit)); for (let k = 0; k < o.length; k++) o[k] = d[k * unit]; cap.append(o); }
  }
  if (!cap.n) throw new Error('Die sigrok-Datei enthält keine Abtastwerte');
  const analog = Number(kv.get('total analog') ?? 0);
  return { cap, note: [probes > 8 && `nur die ersten 8 von ${probes} Kanälen`, analog > 0 && 'ohne die analogen Kanäle'].filter(Boolean).join(', ') };
}

/** VCD mit der Abtastperiode in ps als Zeiteinheit-Vielfachem; nur Flanken */
export function writeVcd(cap: Capture): string {
  const ids = '!"#$%&\'(', unit = 1e12 / cap.rate, out = ['$comment MatPerfekt Logikanalysator, Abtastrate ' + rateText(cap.rate) + ' $end', '$timescale 1 ps $end', '$scope module logik $end',
    ...defaults().map((d, k) => `$var wire 1 ${ids[k]} ${(cap.names[k] || d).replace(/\s+/g, '_')} $end`), '$upscope $end', '$enddefinitions $end'];
  for (let i = 0, prev = -1; i < cap.n; i = cap.next(i, 255)) {
    const v = cap.at(i), ch = prev < 0 ? 255 : v ^ prev;
    out.push(`#${Math.round(i * unit)}${Array.from({ length: 8 }, (_, k) => (ch >> k & 1 ? ` ${v >> k & 1}${ids[k]}` : '')).join('')}`);
    prev = v;
  }
  out.push(`#${Math.round(cap.n * unit)}`);
  return out.join('\n') + '\n';
}

export function readVcd(text: string): { cap: Capture; note: string } {
  const tok = text.split(/\s+/).filter(Boolean), names: string[] = [], bit = new Map<string, number>(), changes: [number, number][] = [];
  let scale = 1e-9, t = 0, v = 0, skipped = 0, end = 0;
  const until = (i: number) => { const e = tok.indexOf('$end', i); return e < 0 ? tok.length : e; };
  for (let i = 0; i < tok.length; i++) {
    const w = tok[i];
    if (w === '$timescale') { const e = until(i), m = /^([\d.]+)(s|ms|us|ns|ps|fs)$/.exec(tok.slice(i + 1, e).join('')); if (!m) throw new Error('VCD: Zeiteinheit nicht lesbar'); scale = Number(m[1]) * ({ s: 1, ms: 1e-3, us: 1e-6, ns: 1e-9, ps: 1e-12, fs: 1e-15 } as Record<string, number>)[m[2]]; i = e; }
    else if (w === '$var') { const e = until(i); if (tok[i + 2] === '1' && names.length < 8) { bit.set(tok[i + 3], names.length); names.push(tok.slice(i + 4, e).join(' ')); } else skipped++; i = e; }
    else if (w === '$dumpvars' || w === '$dumpall' || w === '$dumpon' || w === '$dumpoff' || w === '$end') continue;
    else if (w[0] === '$') i = until(i);
    else if (w[0] === '#') { const n = Number(w.slice(1)); if (!(n >= t)) throw new Error(`VCD: Zeitmarke ${w} läuft rückwärts`); t = end = n; }
    else if (/^[bBrR]/.test(w)) i++; // Bus oder reelle Zahl: Wert, dann Kennung
    else { const k = bit.get(w.slice(1)); if (k === undefined) continue; v = w[0] === '1' ? v | 1 << k : v & ~(1 << k); if (changes.at(-1)?.[0] === t) changes.at(-1)![1] = v; else changes.push([t, v]); }
  }
  if (!changes.length) throw new Error('VCD enthält keine 1-Bit-Signale');
  const t0 = changes[0][0], gcd = (a: number, b: number): number => { while (b) [a, b] = [b, a % b]; return a; };
  let step = 0;
  for (const [x] of changes) step = gcd(step, x - t0);
  step ||= Math.max(1, end - t0);
  // Abtastrate im Kommentar (MatPerfekt, sigrok: „… at 24 MHz“): genauer als das Raster gerundeter Zeitmarken
  const said = /\$comment[^$]*?(?:Abtastrate|\bat)\s+([\d.]+\s*[kMG]?Hz)/.exec(text);
  if (said) step = 1 / (parseRate(said[1]) * scale);
  let note = skipped ? `${skipped} Signale ausgelassen (höchstens 8, nur 1 Bit)` : '';
  // Rundung der Zeitmarken kann das gemeinsame Raster winzig machen: dann gröber, höchstens 50 Mio. Werte
  const cap0 = 50e6;
  if ((end - t0) / step > cap0) { step = (end - t0) / cap0; note += `${note ? ', ' : ''}Zeitraster auf ${cap0 / 1e6} Mio. Werte vergröbert`; }
  const cap = new Capture(1 / (step * scale));
  const rounded = Math.round(cap.rate);
  const c = Math.abs(rounded / cap.rate - 1) < 1e-6 ? new Capture(rounded) : cap;
  changes.forEach(([x, val], k) => { const a = Math.round((x - t0) / step), b = Math.max(a + (k === changes.length - 1 ? 1 : 0), Math.round(((changes[k + 1]?.[0] ?? end) - t0) / step)); for (let r = b - a; r > 0; r -= 1 << 20) c.append(new Uint8Array(Math.min(r, 1 << 20)).fill(val)); });
  c.names = defaults().map((_, k) => names[k] ?? '');
  return { cap: c, note };
}

export function readRaw(d: Uint8Array, rate: number): Capture {
  if (d.length > MAX_SAMPLES) throw new Error('Datei zu groß (höchstens 500 MB)');
  const c = new Capture(rate); c.append(d); c.names = defaults(); return c;
}

/** Eine Zeile je Flanke zwischen a und b, höchstens max */
export function writeCsv(cap: Capture, a: number, b: number, max = 500_000): { text: string; rows: number; cut: boolean } {
  const out = [`t_s;${defaults().map((d, k) => (cap.names[k] || d).replace(/[;\r\n"]/g, '_')).join(';')}`], zero = cap.trigger ?? 0;
  let i = Math.max(0, a), rows = 0;
  for (; i < Math.min(b, cap.n) && rows < max; i = cap.next(i, 255), rows++) { const v = cap.at(i); out.push(`${((i - zero) / cap.rate).toPrecision(12).replace(/\.?0+$/, '')};${Array.from({ length: 8 }, (_, k) => v >> k & 1).join(';')}`); }
  return { text: out.join('\n') + '\n', rows, cut: i < Math.min(b, cap.n) };
}
