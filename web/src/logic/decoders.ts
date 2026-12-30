// Protokoll-Decoder für Logikaufnahmen, nach den Protokollbeschreibungen selbst geschrieben (kein Code aus sigrok, dort GPL).
// Ein Decoder ist ein Generator: Er sucht Flanken über Capture.next, legt Einträge mit put() ab und gibt mit yield
// regelmäßig ab, damit die Oberfläche auch bei langen Aufnahmen bedienbar bleibt (runDecoder).
import type { Capture } from './capture';

export type Kind = 'data' | 'control' | 'error';
export interface Ann { row: number; a: number; b: number; /** lang nach kurz */ text: string[]; kind: Kind }
export interface DecoderChannel { id: string; label: string; optional?: boolean; /** Namen, an denen der Kanal erkannt wird */ match?: RegExp }
export interface DecoderOption { id: string; label: string; def: string; /** ohne Auswahl: Zahl */ choices?: [string, string][] }
export interface Ctx {
  cap: Capture; rate: number;
  /** Bitmaske des Kanals, 0: nicht belegt */
  ch: Record<string, number>;
  opt: Record<string, string>;
  put(row: number, a: number, b: number, text: string[], kind?: Kind): void;
}
export interface Decoder { id: string; title: string; channels: DecoderChannel[]; options: DecoderOption[]; rows: string[]; run(c: Ctx): Generator<void> }

const hex = (v: number, n = 2) => v.toString(16).toUpperCase().padStart(n, '0');
export function formatByte(v: number, fmt: string, bits = 8): string {
  if (fmt === 'dec') return String(v);
  if (fmt === 'bin') return v.toString(2).padStart(bits, '0');
  if (fmt === 'ascii') return v >= 32 && v < 127 ? String.fromCharCode(v) : ({ 10: '\\n', 13: '\\r', 9: '\\t', 0: '\\0' } as Record<number, string>)[v] ?? `[${hex(v)}]`;
  return hex(v, Math.ceil(bits / 4));
}
const FORMAT: DecoderOption = { id: 'format', label: 'Anzeige', def: 'hex', choices: [['hex', 'Hex'], ['ascii', 'ASCII'], ['dec', 'Dezimal'], ['bin', 'Binär']] };
const num = (c: Ctx, id: string, title: string) => { const v = Number(c.opt[id].replace(',', '.')); if (!(v > 0)) throw new Error(`${title}: Zahl größer 0 angeben`); return v; };
const level = (c: Ctx, i: number, mask: number) => (c.cap.at(i) & mask ? 1 : 0);
/** Zu wenige Abtastwerte je Bit? */
const enough = (c: Ctx, samples: number, what: string) => { if (samples < 3) throw new Error(`Abtastrate zu niedrig für ${what}: nur ${samples.toFixed(1)} Werte je Bit, mindestens 3 nötig`); };

const BAUDS = [300, 600, 1200, 2400, 4800, 9600, 10400, 14400, 19200, 28800, 31250, 38400, 57600, 74880, 115200, 230400, 250000, 256000, 460800, 500000, 921600, 1e6, 1.5e6, 2e6, 3e6];
/** Baudrate aus dem kürzesten Puls der ersten 5000 Flanken; undefined ohne Flanken */
export function guessBaud(cap: Capture, mask: number): number | undefined {
  const runs: number[] = [];
  for (let i = cap.next(0, mask), k = 0; k < 5000 && i < cap.n; k++) { const e = cap.next(i, mask); if (e < cap.n) runs.push(e - i); i = e; }
  if (!runs.length) return undefined;
  const min = runs.reduce((a, b) => Math.min(a, b)), near = runs.filter(r => r <= min * 1.3 + 1), raw = cap.rate * near.length / near.reduce((a, b) => a + b);
  const best = BAUDS.reduce((a, b) => (Math.abs(b / raw - 1) < Math.abs(a / raw - 1) ? b : a));
  return Math.abs(best / raw - 1) < 0.06 ? best : Math.round(raw);
}

const uart: Decoder = {
  id: 'uart', title: 'UART / RS-232',
  channels: [{ id: 'rx', label: 'RX', optional: true, match: /^(?!.*(can|lin)).*(\brx|rxd)/i }, { id: 'tx', label: 'TX', optional: true, match: /^(?!.*(can|lin)).*(\btx|txd|uart)/i }],
  options: [
    { id: 'baud', label: 'Baudrate (0: erkennen)', def: '0' }, { id: 'bits', label: 'Datenbits', def: '8', choices: [['5', '5'], ['6', '6'], ['7', '7'], ['8', '8'], ['9', '9']] },
    { id: 'parity', label: 'Parität', def: 'none', choices: [['none', 'keine'], ['even', 'gerade'], ['odd', 'ungerade']] }, { id: 'stop', label: 'Stoppbits', def: '1', choices: [['1', '1'], ['2', '2']] },
    { id: 'invert', label: 'Pegel', def: '0', choices: [['0', 'normal (Ruhe high)'], ['1', 'invertiert']] }, FORMAT,
  ],
  rows: ['RX', 'TX'],
  *run(c) {
    if (!c.ch.rx && !c.ch.tx) throw new Error('RX oder TX zuordnen');
    const bits = +c.opt.bits, stops = +c.opt.stop, inv = +c.opt.invert, par = c.opt.parity;
    for (const [row, mask] of [c.ch.rx, c.ch.tx].entries()) {
      if (!mask) continue;
      const baud = Number(c.opt.baud) > 0 ? Number(c.opt.baud) : guessBaud(c.cap, mask);
      if (!baud) continue;
      const T = c.rate / baud, get = (i: number) => level(c, i, mask) ^ inv;
      enough(c, T, `${baud} Baud`);
      for (let i = get(0) ? 0 : c.cap.next(0, mask); i < c.cap.n;) {
        const s = c.cap.next(i, mask); // Ruhepegel bis zur Flanke des Startbits
        const at = (k: number) => Math.floor(s + (k + 0.5) * T), last = at(bits + (par === 'none' ? 0 : 1) + stops);
        if (last >= c.cap.n) break;
        yield;
        if (get(at(0))) { i = c.cap.next(s, mask); continue; } // Störspitze
        let v = 0, ones = 0;
        for (let k = 0; k < bits; k++) if (get(at(k + 1))) { v |= 1 << k; ones++; }
        const end = Math.round(s + (1 + bits + (par === 'none' ? 0 : 1) + stops) * T);
        const parityOk = par === 'none' || (ones + get(at(bits + 1))) % 2 === (par === 'odd' ? 1 : 0);
        let stopOk = true;
        for (let k = 0; k < stops; k++) if (!get(last - Math.round(k * T))) stopOk = false;
        const t = formatByte(v, c.opt.format, bits);
        if (!stopOk && !v) c.put(row, s, end, ['Break', 'Brk', 'B'], 'control');
        else if (!stopOk) c.put(row, s, end, [`Stoppbit fehlt (${t})`, 'Stopp?', '!'], 'error');
        else if (!parityOk) c.put(row, s, end, [`Paritätsfehler (${t})`, 'Par?', '!'], 'error');
        else c.put(row, s, end, [t]);
        i = get(last) ? last : c.cap.next(last, mask); // nach Fehler auf den Ruhepegel warten
      }
    }
  },
};

const spi: Decoder = {
  id: 'spi', title: 'SPI',
  channels: [{ id: 'clk', label: 'CLK', match: /clk|sck/i }, { id: 'mosi', label: 'MOSI', optional: true, match: /mosi|sdo|\bdi\b/i }, { id: 'miso', label: 'MISO', optional: true, match: /miso|sdi|\bdo\b/i }, { id: 'cs', label: 'CS', optional: true, match: /\bcs|\bss|nss/i }],
  options: [
    { id: 'mode', label: 'Modus (CPOL/CPHA)', def: '0', choices: [['0', '0 (0/0)'], ['1', '1 (0/1)'], ['2', '2 (1/0)'], ['3', '3 (1/1)']] }, { id: 'order', label: 'Bitfolge', def: 'msb', choices: [['msb', 'MSB zuerst'], ['lsb', 'LSB zuerst']] },
    { id: 'bits', label: 'Wortlänge', def: '8' }, { id: 'cs', label: 'CS aktiv', def: '0', choices: [['0', 'low'], ['1', 'high']] }, FORMAT,
  ],
  rows: ['MOSI', 'MISO', 'CS'],
  *run(c) {
    if (!c.ch.mosi && !c.ch.miso) throw new Error('MOSI oder MISO zuordnen');
    const { clk, cs } = c.ch, bits = Math.round(num(c, 'bits', 'Wortlänge')), active = +c.opt.cs, data = [c.ch.mosi, c.ch.miso];
    if (bits > 32) throw new Error('Wortlänge höchstens 32 Bit');
    const rising = c.opt.mode === '0' || c.opt.mode === '3', lsb = c.opt.order === 'lsb';
    let n = 0, a = 0, before = 0, open = cs && level(c, 0, cs) === active ? 0 : -1;
    const v = [0, 0];
    const partial = (at: number) => { if (n) data.forEach((m, r) => { if (m) c.put(r, a, at, [`unvollständig: ${n} von ${bits} Bit`, `${n} Bit`, '!'], 'error'); }); n = 0; };
    for (let i = c.cap.next(0, clk | cs), prev = c.cap.at(0); i < c.cap.n; prev = c.cap.at(i), i = c.cap.next(i, clk | cs)) {
      const s = c.cap.at(i);
      if (cs && (s ^ prev) & cs) {
        yield;
        if (level(c, i, cs) === active) { open = i; n = 0; } else { partial(i); if (open >= 0) c.put(2, open, i, ['ausgewählt', 'CS'], 'control'); open = -1; }
        continue; // eine Taktflanke im selben Abtastwert ist mit dem Umschalten entstanden
      }
      if (cs && open < 0) continue;
      if (!((s ^ prev) & clk) || !!(s & clk) !== rising) continue;
      if (!n) { a = i; v[0] = v[1] = 0; }
      data.forEach((m, r) => { if (m && s & m) v[r] += 2 ** (lsb ? n : bits - 1 - n); });
      const step = n ? i - before : 0;
      before = i;
      if (++n === bits) { data.forEach((m, r) => { if (m) c.put(r, a, Math.min(c.cap.n, i + Math.max(1, step >> 1)), [formatByte(v[r], c.opt.format, bits)]); }); n = 0; yield; }
    }
  },
};

const i2c: Decoder = {
  id: 'i2c', title: 'I²C',
  channels: [{ id: 'scl', label: 'SCL', match: /scl/i }, { id: 'sda', label: 'SDA', match: /sda/i }],
  options: [{ id: 'address', label: 'Adresse', def: '7', choices: [['7', '7 Bit (ohne R/W)'], ['8', '8 Bit (mit R/W)']] }, FORMAT],
  rows: ['Bytes', 'Übertragung'],
  *run(c) {
    const { scl, sda } = c.ch;
    let on = false, first = true, n = 0, v = 0, a = 0, from = 0, head = '', bytes: string[] = [], bitEnd = 0; // Länge des letzten ACK-Takts, so breit wird „Stopp“ gezeichnet
    const flush = (end: number) => { if (head) c.put(1, from, end, [`${head}${bytes.length ? ': ' + bytes.join(' ') : ''}`, head]); head = ''; bytes = []; };
    for (let i = c.cap.next(0, scl | sda), prev = c.cap.at(0); i < c.cap.n; prev = c.cap.at(i), i = c.cap.next(i, scl | sda)) {
      const s = c.cap.at(i), dClk = (s ^ prev) & scl, high = s & scl;
      if (!dClk && high) { // SDA wechselt bei SCL high: Start oder Stopp
        yield;
        if (!(s & sda)) { flush(i); c.put(0, i, c.cap.next(i, scl), on ? ['Start (wiederholt)', 'Sr'] : ['Start', 'S'], 'control'); on = true; first = true; from = i; }
        else if (on) { c.put(0, i, i + Math.max(1, bitEnd), ['Stopp', 'P'], 'control'); flush(i); on = false; }
        n = v = 0;
        continue;
      }
      if (!on || !dClk || !high) continue;
      const bit = s & sda ? 1 : 0, end = c.cap.next(i, scl);
      if (n < 8) { if (!n) a = i; v = v << 1 | bit; n++; if (n === 8) {
        const shown = first ? hex(c.opt.address === '7' ? v >> 1 : v) : formatByte(v, c.opt.format), rw = v & 1 ? 'lesen' : 'schreiben';
        if (first) { head = `${v & 1 ? 'Lesen' : 'Schreiben'} 0x${shown}`; c.put(0, a, end, [`Adresse 0x${shown} ${rw}`, `0x${shown} ${v & 1 ? 'R' : 'W'}`, shown]); } else { c.put(0, a, end, [shown]); bytes.push(shown); }
        first = false;
      } } else { bitEnd = end - i; c.put(0, i, end, bit ? ['NACK', 'N'] : ['ACK', 'A'], 'control'); if (bit && !bytes.length) head += ' (keine Antwort)'; n = v = 0; yield; }
    }
  },
};

/** CRC-8 von Dallas/Maxim (x⁸+x⁵+x⁴+1, niederwertiges Bit zuerst) */
export function crc8(bytes: number[]): number { let c = 0; for (let b of bytes) for (let k = 0; k < 8; k++) { const m = (c ^ b) & 1; c >>= 1; if (m) c ^= 0x8c; b >>= 1; } return c; }
const ROM: Record<number, string> = { 0x33: 'Read ROM', 0x55: 'Match ROM', 0xcc: 'Skip ROM', 0xf0: 'Search ROM', 0xec: 'Alarm Search' };
const oneWire: Decoder = {
  id: '1wire', title: '1-Wire', channels: [{ id: 'dq', label: 'DQ', match: /1.?wire|\bdq|\bow\b/i }], options: [FORMAT], rows: ['Bytes', 'Bedeutung'],
  *run(c) {
    const { dq } = c.ch, us = c.rate / 1e6;
    if (us < 0.2) throw new Error('Abtastrate zu niedrig für 1-Wire: mindestens 200 kHz');
    let bytes: number[] = [], starts: number[] = [], v = 0, n = 0, a = 0, rom = 0;
    const word = (from: number, count: number, end: number, name: string) => {
      const b = bytes.slice(-count), ok = crc8(b) === 0;
      c.put(1, starts[from], end, [`${name}, CRC ${ok ? 'richtig' : 'falsch'}`, name], ok ? 'data' : 'error');
    };
    for (let i = level(c, 0, dq) ? c.cap.next(0, dq) : c.cap.next(c.cap.next(0, dq), dq); i < c.cap.n;) {
      const up = c.cap.next(i, dq), low = (up - i) / us, next = c.cap.next(up, dq);
      if (up >= c.cap.n) return;
      yield;
      if (low >= 240) {
        c.put(0, i, up, ['Reset', 'R'], 'control');
        bytes = []; starts = []; n = v = rom = 0;
        const pUp = c.cap.next(next, dq), wait = (next - up) / us, len = (pUp - next) / us;
        if (next < c.cap.n && pUp < c.cap.n && wait <= 75 && len >= 40 && len <= 300) { c.put(0, next, pUp, ['Anwesenheitspuls', 'Da', 'P'], 'control'); i = c.cap.next(pUp, dq); }
        else { c.put(0, up, Math.min(c.cap.n, up + 100 * us), ['keine Antwort', '!'], 'error'); i = next; }
        continue;
      }
      if (!n) a = i;
      if (low < 15) v |= 1 << n;
      if (++n === 8) {
        const end = Math.min(c.cap.n, Math.max(up, Math.round(i + 60 * us)));
        c.put(0, a, end, [formatByte(v, c.opt.format)]);
        bytes.push(v); starts.push(a);
        if (bytes.length === 1) { rom = v; if (ROM[v]) c.put(1, a, end, [ROM[v]], 'control'); }
        else if ((rom === 0x33 || rom === 0x55) && bytes.length === 9) word(1, 8, end, `ROM ${bytes.slice(1).reverse().map(b => hex(b)).join('')}`);
        else {
          const f = rom === 0xcc ? 1 : rom === 0x55 || rom === 0x33 ? 9 : -1;
          if (bytes.length === f + 1) { const t = ({ 0x44: 'Convert T', 0xbe: 'Read Scratchpad', 0x4e: 'Write Scratchpad', 0x48: 'Copy Scratchpad', 0xb8: 'Recall E²', 0xb4: 'Read Power Supply' } as Record<number, string>)[v]; if (t) c.put(1, a, end, [t], 'control'); }
          else if (f > 0 && bytes[f] === 0xbe && bytes.length === f + 10) word(f + 1, 9, end, 'Scratchpad');
        }
        n = v = 0;
      }
      i = next;
    }
  },
};

const can: Decoder = {
  id: 'can', title: 'CAN 2.0', channels: [{ id: 'rx', label: 'CAN RX', match: /can/i }],
  options: [{ id: 'bitrate', label: 'Bitrate in bit/s', def: '500000' }, { id: 'point', label: 'Abtastpunkt in %', def: '75' }],
  rows: ['Felder', 'Nachricht'],
  *run(c) {
    const { rx } = c.ch, T = c.rate / num(c, 'bitrate', 'Bitrate'), point = Math.min(95, num(c, 'point', 'Abtastpunkt')) / 100, cap = c.cap;
    enough(c, T, `${c.opt.bitrate} bit/s`);
    let i = 0;
    for (;;) {
      // Bus frei: mindestens 7 Bit rezessiv, dann dominante Flanke
      let sof = -1;
      while (i < cap.n) { const e = cap.next(i, rx); if (e >= cap.n) return; if (level(c, i, rx) && e - cap.start(i, rx) >= 6.5 * T) { sof = e; break; } i = e; }
      if (sof < 0) return;
      yield;
      let t = sof, k = 0, same = 0, prev = -1, lastBit = -1, over = false;
      const crcBits: number[] = [];
      /** Nächstes Bit: abtasten und an Flanken von rezessiv nach dominant nachsynchronisieren */
      const raw = (): number => {
        const at = Math.floor(t + (k + point) * T);
        if (at >= cap.n) { over = true; return 1; }
        const b = level(c, at, rx);
        if (!b && prev === 1) { const e = cap.start(at, rx), want = t + k * T; if (Math.abs(e - want) < T / 2) { t = e; k = 0; } }
        prev = b; k++;
        return b;
      };
      let stuffError = false;
      const bit = (): number => {
        const b = raw();
        if (b === lastBit) same++; else same = 1;
        lastBit = b; crcBits.push(b);
        if (same === 5) { const s = raw(); if (s === b) stuffError = true; lastBit = s; same = 1; }
        return b;
      };
      const pos = () => Math.round(t + k * T);
      const field = (n: number) => { const a = pos(); let v = 0; for (let j = 0; j < n && !stuffError && !over; j++) v = v * 2 + bit(); return { v, a, b: pos() }; };
      field(1);
      const base = field(11), rtr = field(1), ide = field(1);
      let id = base.v, remote = rtr.v, end = base.b, fd = false;
      if (ide.v) { const x = field(18); id = id * 262144 + x.v; end = x.b; remote = field(1).v; fd = !!field(1).v; field(1); } else fd = !!field(1).v;
      if (fd && !stuffError && !over) { c.put(0, sof, pos(), ['CAN FD: wird nicht dekodiert', 'FD'], 'error'); i = pos(); continue; }
      const dlc = field(4), len = remote ? 0 : Math.min(8, dlc.v), data = Array.from({ length: stuffError ? 0 : len }, () => field(8));
      const body = crcBits.slice(), sum = field(15);
      if (over) return;
      if (stuffError) { c.put(0, sof, pos(), ['Stopfbitfehler', 'Stopf!', '!'], 'error'); i = Math.min(cap.n - 1, pos()); continue; }
      let crc = 0;
      for (const b of body) { const x = b ^ (crc >> 14 & 1); crc = crc << 1 & 0x7fff; if (x) crc ^= 0x4599; }
      raw(); // CRC-Ende
      const ackAt = pos(), ack = raw() === 0, ackEnd = pos();
      if (over) return;
      const name = `0x${hex(id, ide.v ? 8 : 3)}`;
      c.put(0, sof, base.a, ['Start', 'S'], 'control');
      c.put(0, base.a, end, [`ID ${name}`, name]);
      c.put(0, dlc.a, dlc.b, [`DLC ${dlc.v}`, String(dlc.v)], 'control');
      for (const d of data) c.put(0, d.a, d.b, [hex(d.v)]);
      c.put(0, sum.a, sum.b, crc === sum.v ? [`CRC ${hex(sum.v, 4)}`, 'CRC'] : [`CRC falsch: ${hex(sum.v, 4)} statt ${hex(crc, 4)}`, 'CRC!', '!'], crc === sum.v ? 'control' : 'error');
      c.put(0, ackAt, ackEnd, ack ? ['ACK', 'A'] : ['keine Quittung', 'NACK', '!'], ack ? 'control' : 'error');
      c.put(1, sof, ackEnd, [`${name}${ide.v ? ' (29 Bit)' : ''} ${remote ? `RTR ${dlc.v}` : `[${dlc.v}] ${data.map(d => hex(d.v)).join(' ')}`}${crc === sum.v ? '' : ' CRC falsch'}`, name], crc === sum.v ? 'data' : 'error');
      i = Math.min(cap.n - 1, ackEnd);
    }
  },
};

const lin: Decoder = {
  id: 'lin', title: 'LIN', channels: [{ id: 'rx', label: 'LIN', match: /\blin/i }], options: [{ id: 'baud', label: 'Baudrate', def: '19200' }, FORMAT], rows: ['Felder', 'Nachricht'],
  *run(c) {
    const { rx } = c.ch, T = c.rate / num(c, 'baud', 'Baudrate'), cap = c.cap;
    enough(c, T, `${c.opt.baud} Baud`);
    const byte = (s: number) => { const at = (k: number) => Math.floor(s + (k + 0.5) * T); if (at(9) >= cap.n) return undefined; let v = 0; for (let k = 0; k < 8; k++) v |= level(c, at(k + 1), rx) << k; return { v, a: s, b: Math.round(s + 10 * T), stop: at(9), ok: !level(c, at(0), rx) && !!level(c, at(9), rx) }; };
    let i = level(c, 0, rx) ? cap.next(0, rx) : cap.next(cap.next(0, rx), rx);
    while (i < cap.n) {
      const up = cap.next(i, rx);
      yield;
      if (up >= cap.n) return;
      if (up - i < 10.5 * T) { i = cap.next(up, rx); continue; } // kein Break
      c.put(0, i, up, ['Break', 'Brk'], 'control');
      const start = i, sync = byte(cap.next(up, rx));
      if (!sync) return;
      c.put(0, sync.a, sync.b, sync.v === 0x55 ? ['Sync', 'S'] : [`Sync falsch (${hex(sync.v)})`, '!'], sync.v === 0x55 ? 'control' : 'error');
      const pid = byte(cap.next(sync.stop, rx));
      if (!pid) return;
      const id = pid.v & 63, x = (k: number) => id >> k & 1, p0 = x(0) ^ x(1) ^ x(2) ^ x(4), p1 = 1 ^ x(1) ^ x(3) ^ x(4) ^ x(5), good = pid.v >> 6 === (p1 << 1 | p0);
      c.put(0, pid.a, pid.b, [`ID ${hex(id)}${good ? '' : ', Parität falsch'}`, hex(id)], good ? 'data' : 'error');
      const rest: NonNullable<ReturnType<typeof byte>>[] = [];
      let s = cap.next(pid.stop, rx);
      while (rest.length < 9 && s < cap.n) { const e = cap.next(s, rx); if (e - s >= 10.5 * T || s - (rest.at(-1) ?? pid).b > 30 * T) break; const b = byte(s); if (!b) break; rest.push(b); s = cap.next(b.stop, rx); }
      if (rest.length > 1) {
        const sumOf = (init: number) => { let t = init; for (const b of rest.slice(0, -1)) { t += b.v; if (t > 255) t -= 255; } return ~t & 0xff; };
        const chk = rest.at(-1)!, kind = chk.v === sumOf(pid.v) ? 'erweitert' : chk.v === sumOf(0) ? 'klassisch' : '';
        for (const b of rest.slice(0, -1)) c.put(0, b.a, b.b, [formatByte(b.v, c.opt.format)], b.ok ? 'data' : 'error');
        c.put(0, chk.a, chk.b, kind ? [`Prüfsumme ${hex(chk.v)} (${kind})`, 'Prüfs.', hex(chk.v)] : [`Prüfsumme falsch (${hex(chk.v)})`, '!'], kind ? 'control' : 'error');
        c.put(1, start, chk.b, [`ID ${hex(id)}: ${rest.slice(0, -1).map(b => hex(b.v)).join(' ')}`, `ID ${hex(id)}`], kind ? 'data' : 'error');
      } else c.put(1, start, pid.b, [`ID ${hex(id)}: keine Antwort`, `ID ${hex(id)}`], 'error');
      i = s;
    }
  },
};

const si = (v: number, unit: string) => { const [f, p] = v >= 1e6 ? [1e6, 'M'] : v >= 1e3 ? [1e3, 'k'] : v >= 1 ? [1, ''] : v >= 1e-3 ? [1e-3, 'm'] : v >= 1e-6 ? [1e-6, 'µ'] : [1e-9, 'n']; return `${(v / f).toLocaleString('de-DE', { maximumSignificantDigits: 4 })} ${p}${unit}`; };
const pwm: Decoder = {
  id: 'pwm', title: 'PWM', channels: [{ id: 'x', label: 'Signal', match: /pwm|servo/i }], options: [{ id: 'active', label: 'Aktiv', def: '1', choices: [['1', 'high'], ['0', 'low']] }], rows: ['Tastgrad', 'Periode'],
  *run(c) {
    const { x } = c.ch, active = +c.opt.active;
    let i = c.cap.next(0, x);
    if (i < c.cap.n && level(c, i, x) !== active) i = c.cap.next(i, x);
    while (i < c.cap.n) {
      const off = c.cap.next(i, x), e = c.cap.next(off, x);
      if (e >= c.cap.n) return;
      c.put(0, i, e, [`${(100 * (off - i) / (e - i)).toLocaleString('de-DE', { maximumFractionDigits: 1 })} %`]);
      c.put(1, i, e, [`${si((e - i) / c.rate, 's')} (${si(c.rate / (e - i), 'Hz')})`, si((e - i) / c.rate, 's')]);
      i = e;
      yield;
    }
  },
};

const ws2812: Decoder = {
  id: 'ws2812', title: 'WS2812 (RGB-LED)', channels: [{ id: 'din', label: 'DIN', match: /ws28|led|neopixel/i }],
  options: [{ id: 'order', label: 'Farben', def: 'GRB', choices: [['GRB', 'GRB'], ['RGB', 'RGB'], ['GRBW', 'GRBW']] }], rows: ['LEDs'],
  *run(c) {
    const { din } = c.ch, order = c.opt.order, us = c.rate / 1e6;
    if (us < 4) throw new Error('Abtastrate zu niedrig für WS2812: mindestens 4 MHz, besser 12 MHz');
    let n = 0, a = 0, v: number[] = [0, 0, 0, 0], led = 0;
    for (let i = level(c, 0, din) ? c.cap.next(c.cap.next(0, din), din) : c.cap.next(0, din); i < c.cap.n;) {
      const down = c.cap.next(i, din), next = c.cap.next(down, din);
      if (down >= c.cap.n) return;
      yield;
      if (!n) { a = i; v = [0, 0, 0, 0]; }
      if (down - i > 0.6 * us) v[n >> 3] |= 0x80 >> (n & 7);
      n++;
      const pause = next - down > 40 * us || next >= c.cap.n;
      if (n === order.length * 8) {
        const get = (ch: string) => hex(v[order.indexOf(ch)]);
        c.put(0, a, pause ? Math.round(down + 0.6 * us) : next, [`LED ${led}: #${get('R')}${get('G')}${get('B')}${order === 'GRBW' ? ` W ${get('W')}` : ''}`, `#${get('R')}${get('G')}${get('B')}`]);
        n = 0; led++;
      } else if (pause) c.put(0, a, down, [`unvollständig: ${n} Bit`, '!'], 'error');
      if (pause) { n = 0; led = 0; if (next < c.cap.n) c.put(0, Math.round(down + 1.2 * us), next, ['Pause (Reset)', 'Reset', 'R'], 'control'); }
      i = next;
    }
  },
};

export const DECODERS: Decoder[] = [uart, spi, i2c, oneWire, can, lin, pwm, ws2812];
export const decoderById = (id: string) => DECODERS.find(d => d.id === id);

/** Zuordnung nach Kanalnamen vorschlagen */
export function guessChannels(d: Decoder, names: string[]): Record<string, number> {
  const out: Record<string, number> = {}, used = new Set<number>();
  for (const ch of d.channels) { const k = names.findIndex((n, i) => !used.has(i) && ch.match?.test(n)); out[ch.id] = k; if (k >= 0) used.add(k); }
  return out;
}

/** Decoder starten; ctx.ch als Bitmasken aus den Kanalnummern (−1: frei) */
export function* decode(d: Decoder, cap: Capture, channels: Record<string, number>, options: Record<string, string>, put: Ctx['put']): Generator<void> {
  const ch: Record<string, number> = {}, opt: Record<string, string> = {};
  for (const x of d.channels) { const k = channels[x.id] ?? -1; if (k < 0 && !x.optional) throw new Error(`${x.label} zuordnen`); ch[x.id] = k < 0 ? 0 : 1 << k; }
  for (const o of d.options) opt[o.id] = options[o.id] ?? o.def;
  if (cap.n < 2) return;
  yield* d.run({ cap, rate: cap.rate, ch, opt, put: (row, a, b, text, kind = 'data') => put(row, a, Math.max(a + 1, b), text, kind) });
}
