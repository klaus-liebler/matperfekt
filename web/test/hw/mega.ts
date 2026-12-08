// Hardware-Test am Arduino Mega 2560 (MatPerfekt-Firmware): läuft im Browser über Web Serial, gesteuert von
// test/hw-mega.mjs. Benutzt dieselben Wege wie die App: Monitor (ui/monitor.ts) für Verbindung, Pins und Aufzeichnen,
// Realtime (engine/realtime.ts) für Modelle in Echtzeit. Ohne Verdrahtung: Ausgänge nur kurz und klein, danach 0;
// Relais (Pin 4) und Lüfter (Pin 5) bleiben unberührt. Sichtbar ist die LED „L“ an Pin 13.
import { Monitor } from '../../src/ui/monitor';
import { Realtime } from '../../src/engine/realtime';
import { ioPins, Cap } from '../../src/engine/io';
import type { Model } from '../../src/engine/model';
import { loadFirmware, serialTransport } from '../../src/hw/esp-flasher';
import { parseHex, Stk500 } from '../../src/hw/stk500';
import { FIRMWARES } from '../../src/hw/firmware-dir';
import { MtSerial, serialApi } from '../../src/hw/webserial';
import { encode, withCrc, type DeviceMessage } from '../../src/hw/protocol';

type Check = { ok: boolean; msg: string; detail?: unknown; skipped?: boolean };
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const logs: string[] = [];
const mon = new Monitor(document.querySelector('#scope')!, document.querySelector('#panel')!, (s, level) => { logs.push(`${Math.round(performance.now())} ${level ?? 'info'}: ${s}`); console.log(s); }, () => false);

const block = (id: string, type: string, params: Record<string, unknown> = {}) => ({ id, type, x: 0, y: 0, params });
const line = (from: string, to: string) => ({ from: { block: from, port: 0 }, to: { block: to, port: 0 } });
const model = (blocks: Model['blocks'], lines: Model['lines'] = [], stopTime = Infinity): Model => ({ stopTime, step: 0.01, solver: 'rk4', board: 'mega2560', blocks, lines });

/** Modell in Echtzeit wie die App (Tick alle 10 ms), ms lang oder bis stop() */
async function realtime(m: Model, ms: number) {
  await mon.configure(ioPins(m.blocks));
  const run = new Realtime(m, mon, () => performance.now(), ', Arduino Mega');
  try {
    // Bis die Modellzeit ms erreicht (der Rechenkern braucht beim ersten Mal etwas zum Starten)
    for (const end = performance.now() + ms + 5000; performance.now() < end && !run.done && (run.result.t.at(-1) ?? 0) < ms / 1000;) { run.tick(); await sleep(10); }
    await run.settled;
  } finally { run.stop(); }
  return run;
}
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
const corr = (a: number[], b: number[]) => { const ma = mean(a), mb = mean(b); let sab = 0, sa = 0, sb = 0; a.forEach((x, i) => { sab += (x - ma) * (b[i] - mb); sa += (x - ma) ** 2; sb += (b[i] - mb) ** 2; }); return sa && sb ? sab / Math.sqrt(sa * sb) : 0; };
/** Betragsspektrum (Amplitude je Frequenz, ohne Gleichanteil) */
function spectrum(x: number[], rate: number) {
  const n = x.length, m = mean(x), out: { f: number; amp: number }[] = [];
  for (let k = 1; k < n / 2; k++) {
    let re = 0, im = 0;
    for (let i = 0; i < n; i++) { const w = 2 * Math.PI * k * i / n; re += (x[i] - m) * Math.cos(w); im -= (x[i] - m) * Math.sin(w); }
    out.push({ f: k * rate / n, amp: 2 * Math.hypot(re, im) / n });
  }
  return out;
}
/** Wechsel 0 → 1 in einer Folge */
const rises = (y: number[]) => y.reduce((n, v, i) => n + (i && v >= 0.5 && y[i - 1] < 0.5 ? 1 : 0), 0);

const tests: Record<string, (arg?: number) => Promise<Check>> = {
  async info() {
    const want = FIRMWARES.mega2560.firmware;
    return { ok: mon.board?.id === 'mega2560' && mon.firmware === want, msg: `${mon.deviceName}, Board ${mon.board?.id}, Firmware ${mon.firmware} (ausgeliefert ${want}), ${mon.rateHz} Hz` };
  },

  async pins() {
    const caps = mon.io!;
    const has = (pin: number, cap: number) => caps.pins.some(p => p.pin === pin && (p.caps & cap) === cap);
    const want: [number, number, string][] = [[54, Cap.AI, 'A0'], [57, Cap.AI, 'A3'], [13, Cap.DO, 'D13'], [11, Cap.PWM, 'D11 PWM'], [9, Cap.SERVO, 'D9 Servo'], [2, Cap.CNT, 'D2 Zähler']];
    const miss = want.filter(([p, c]) => !has(p, c)).map(w => w[2]);
    return { ok: !miss.length && !has(0, Cap.DO) && !has(1, Cap.DO), msg: `${caps.pins.length} Pins, ${caps.timers} Timer, PWM ${caps.minHz} … ${caps.maxHz} Hz${miss.length ? `, fehlt: ${miss.join(', ')}` : ''}` };
  },

  /** A0 … A3 offen oder beschaltet: Werte 0 … 4095, aus 10 Bit hochgerechnet (4·v + v/256, Schritte von 4) */
  async analog() {
    const pins = [54, 55, 56, 57];
    await mon.configure(pins.map(pin => ({ block: `a${pin}`, pin, mode: 3, freq: 0, output: false })));
    const rows: number[][] = [];
    for (let i = 0; i < 10; i++) { await sleep(50); rows.push(pins.map(p => mon.read(p) ?? -1)); }
    mon.release();
    const all = rows.flat(), ok = all.every(v => v >= 0 && v <= 4095 && (4 * (v >> 2) + (v >> 10)) === v);
    const span = pins.map((p, i) => { const c = rows.map(r => r[i]); return `A${i} ${Math.min(...c)} … ${Math.max(...c)}`; });
    return { ok, msg: span.join(', '), detail: rows };
  },

  /** LED „L“ an Pin 13 direkt schalten: 5 × an/aus */
  async led() {
    await mon.configure([{ block: 'L', pin: 13, mode: 2, freq: 0, output: true }]);
    for (let i = 0; i < 10; i++) { const end = performance.now() + 250; while (performance.now() < end) { mon.write([i % 2 ? 0 : 1]); await sleep(20); } }
    mon.write([0]); await sleep(50); mon.release();
    return { ok: true, msg: '5 × an/aus (je 0,25 s), danach aus' };
  },

  /** PWM an Pin 11 (Timer 1, 25 kHz): 1 s lang 5 %, dann 0 */
  async pwm() {
    await mon.configure([{ block: 'p', pin: 11, mode: 4, freq: 25000, output: true }]);
    for (const end = performance.now() + 1000; performance.now() < end;) { mon.write([205]); await sleep(50); }
    for (const end = performance.now() + 200; performance.now() < end;) { mon.write([0]); await sleep(50); }
    mon.release();
    return { ok: true, msg: 'Pin 11 mit 25 kHz: 1 s 5 % (205 von 4095), dann 0' };
  },

  /** Servo an Pin 9 ohne Last: 1 s Mittelstellung (1,5 ms), dann frei */
  async servo() {
    const m = model([block('w', 'Constant', { Wert: 45 }), block('s', 'Servo', { Pin: 9, MinPuls: 1000, MaxPuls: 2000 })], [line('w', 's')]);
    const run = await realtime(m, 1000);
    const y = run.result.recorded.get('s') ?? [];
    return { ok: y.length > 50 && y.every(v => v === 45), msg: `Pin 9: ${y.length} Schritte mit 45° (1,5 ms), danach freigegeben` };
  },

  /** Pulszähler an Pin 2: ohne Signal bleibt die Drehzahl 0 */
  async counter() {
    await mon.configure([{ block: 'c', pin: 2, mode: 13, freq: 0, output: false }]);
    await sleep(500);
    const v = mon.read(2);
    mon.release();
    return { ok: v !== undefined, skipped: v === 0, msg: `Pin 2 eingerichtet, Wert ${v}${v === 0 ? ' (kein Signal angeschlossen)' : ''}` };
  },

  /** Aufzeichnen im Ringpuffer: A0 mit 200 Hz, nach 1,5 s beenden */
  async capture() {
    const t0 = performance.now();
    const p = mon.capture([54], 200, 200, () => {}, true);
    await sleep(1500);
    mon.endCapture();
    const r = await p;
    const v = r.toJSON().data;
    return { ok: v.length === 200 && v.every(x => x <= 4095), msg: `${v.length} Werte von A0 nach ${((performance.now() - t0) / 1000).toFixed(1)} s, ${Math.min(...v)} … ${Math.max(...v)}` };
  },

  /** Offene Analogeingänge A0 … A15: 5 s mit 200 Hz streamen (alle 16 nacheinander gewandelt). Je Kanal in 10 Bit
   *  (0 … 1023): Mittelwert, Streuung, Min/Max; dazu, wie stark ein Kanal dem vorher gewandelten folgt (Übersprechen
   *  über den Abtastkondensator des Multiplexers: ein offener Eingang behält die Ladung des vorigen Kanals) */
  async noise(s = 5) {
    const pins = Array.from({ length: 16 }, (_, i) => 54 + i), rows: number[][] = [];
    const dev = (mon as unknown as { dev: { onMessage: (m: DeviceMessage) => void } }).dev, before = dev.onMessage;
    await mon.configure(pins.map(pin => ({ block: `a${pin}`, pin, mode: 3, freq: 0, output: false })));
    dev.onMessage = m => { before(m); if (m.type === 'ioValues' && m.tick) rows.push(m.values.map(v => v >> 2)); };
    await sleep(s * 1000);
    dev.onMessage = before; mon.release();
    const col = (k: number) => rows.map(r => r[k]);
    const stats = pins.map((_, k) => { const c = col(k), m = mean(c); return { kanal: `A${k}`, mittel: +m.toFixed(1), streuung: +Math.sqrt(mean(c.map(v => (v - m) ** 2))).toFixed(1), min: Math.min(...c), max: Math.max(...c) }; });
    const follow = pins.slice(1).map((_, k) => +corr(col(k), col(k + 1)).toFixed(2));
    const ok = rows.length > 150 * s && rows.flat().every(v => v >= 0 && v <= 1023) && stats.some(x => x.max > x.min);
    return { ok, msg: `${rows.length} Zeilen; ` + stats.map(x => `${x.kanal} ${x.mittel}±${x.streuung} (${x.min}…${x.max})`).join(', ') + `; Korrelation mit dem Vorgänger A0→A1 … A14→A15: ${follow.join(' ')}`, detail: { stats, follow } };
  },

  /** Brummen: A0 allein mit 1000 Hz, 1,5 s (1500 Werte) aufzeichnen, Spektrum: Spitze bei 50 Hz gegen den Median */
  async hum() {
    const out: string[] = [], detail: Record<string, unknown> = {};
    for (const pins of [[54], [55, 54], [54, 55]]) {
      const rate = pins.length === 1 ? 1000 : 1000, n = Math.floor(1500 / pins.length);
      const rec = (await mon.capture(pins, rate, n, () => {})).toJSON().data;
      const a0 = rec.filter((_, i) => pins[i % pins.length] === 54).map(v => v >> 2);
      const spec = spectrum(a0, rate), peak = spec.reduce((b, x) => (x.amp > b.amp ? x : b)), at50 = spec.reduce((b, x) => (Math.abs(x.f - 50) < Math.abs(b.f - 50) ? x : b));
      const med = [...spec].map(x => x.amp).sort((a, b) => a - b)[spec.length >> 1];
      const m = mean(a0);
      out.push(`${pins.map(p => `A${p - 54}`).join('+')}: A0 ${m.toFixed(1)}±${Math.sqrt(mean(a0.map(v => (v - m) ** 2))).toFixed(1)}, 50 Hz ${at50.amp.toFixed(2)} (${(at50.amp / med).toFixed(0)}× Median), größte Spitze ${peak.f.toFixed(1)} Hz ${peak.amp.toFixed(2)}`);
      detail[pins.join('+')] = { mean: m, at50, peak, med };
    }
    return { ok: true, msg: out.join('; '), detail };
  },

  /** Puls → Digitaler Ausgang 13 in Echtzeit, „Endzeit unbestimmt“ (inf), nach s Sekunden Stopp. LED „L“ blinkt. */
  async blink(s = 4) {
    const go = async (periode: number, secs: number) => {
      const m = model([block('puls', 'Pulse', { Amplitude: 1, Periode: periode, Breite_Prozent: 50 }), block('L', 'DigitalOut', { Pin: 13 }),
        block('a0', 'AnalogIn', { Pin: 54 }), block('w', 'ToWorkspace', { Variable: 'a0' })], [line('puls', 'L'), line('a0', 'w')]);
      const run = await realtime(m, secs * 1000);
      const y = run.result.recorded.get('L') ?? [], t = run.result.t;
      return { n: rises(y), t: t.at(-1) ?? 0, lost: run.lost, want: Math.floor((t.at(-1) ?? 0) / periode) };
    };
    // Rechenkern vorher starten: Sein erster Start (Dev-Server übersetzt den Worker) zählte sonst als „ausgesetzt“
    await realtime(model([block('c', 'Constant', { Wert: 0 }), block('L', 'DigitalOut', { Pin: 13 })], [line('c', 'L')]), 200);
    const slow = await go(1, s), fast = await go(0.2, s);
    const ok = [slow, fast].every(r => r.t > s - 0.5 && Math.abs(r.n - r.want) <= 1 && r.lost < 0.25 + 0.02 * s);
    return { ok, msg: `1 Hz: ${slow.n} Mal an in ${slow.t.toFixed(1)} s; 5 Hz: ${fast.n} Mal an in ${fast.t.toFixed(1)} s; ausgesetzt ${(slow.lost + fast.lost).toFixed(2)} s` };
  },
};

/** Firmware über den Arduino-Bootloader (wie Hardware ▸ Firmware installieren). Vor connect(), der Port muss frei sein. */
async function flash(): Promise<Check> {
  const [port] = await serialApi()!.getPorts();
  if (!port) return { ok: false, msg: 'kein freigegebener Port' };
  const { manifest, parts } = await loadFirmware(FIRMWARES.mega2560.manifest);
  const image = parseHex(new TextDecoder().decode(parts[0].data));
  const io = await serialTransport(port), steps: string[] = [];
  let last = '';
  const t0 = performance.now();
  try {
    const stk = new Stk500(io, s => steps.push(s));
    await stk.connect();
    await stk.flash(image, (_, what) => { if (what !== last) steps.push(last = what); });
    await stk.leave();
  } finally { await io.close(); }
  return { ok: true, msg: `${manifest.firmware} geschrieben und geprüft in ${((performance.now() - t0) / 1000).toFixed(1)} s`, detail: steps };
}

const run = async (name: string, arg?: number): Promise<Check> => {
  try { return name === 'flash' ? await flash() : await tests[name](arg); }
  catch (e) { mon.release(); return { ok: false, msg: (e as Error).message, detail: logs.slice(-5) }; }
};

declare global { interface Window { hw: unknown } }
window.hw = {
  names: () => Object.keys(tests),
  run,
  flash: () => run('flash'),
  /** Verbinden wie die App; Zeit ab dem Öffnen des Ports (getPorts braucht im frischen Profil beim ersten Mal ~2 s) */
  async connect() {
    let opened = 0;
    const open = MtSerial.open.bind(MtSerial);
    MtSerial.open = async port => { opened = performance.now(); return open(port); };
    try { if (!(await mon.connect(true, 'serial'))) throw new Error(logs.join(' | ') || 'keine Verbindung'); } finally { MtSerial.open = open; }
    return `${mon.deviceName} (${mon.firmware}), gemeldet ${Math.round(performance.now() - opened)} ms nach dem Öffnen`;
  },
  close: () => mon.disconnect(),
  logs: () => logs,
  /** Fehlersuche: über MtSerial öffnen, nichts senden, ms lang Nachrichten mit Zeit sammeln */
  async listen(ms = 2500) {
    const [port] = await MtSerial.known(), t0 = performance.now(), dev = await MtSerial.open(port), got: string[] = [];
    dev.onMessage = m => got.push(`${Math.round(performance.now() - t0)}ms ${m.type}`);
    await sleep(ms); await dev.close();
    return got.join(', ');
  },
  /** Fehlersuche: Port roh öffnen, ms lang lesen, dazwischen HELLO senden; Bytes als Hex */
  async raw(ms = 3000, baud = 500000, quiet = 0) {
    const [port] = await serialApi()!.getPorts();
    await port.open({ baudRate: baud });
    const reader = port.readable!.getReader(), writer = port.writable!.getWriter(), got: number[] = [];
    let open = true;
    const t0 = performance.now(), marks: string[] = [];
    const loop = (async () => { while (open) { const { value, done } = await reader.read(); if (done) break; if (value) { marks.push(`${Math.round(performance.now() - t0)}ms:${value.length}`); got.push(...value); } } })();
    await sleep(quiet);   // Bootloader nicht stören: jedes Byte hält ihn fest
    for (const end = performance.now() + ms; performance.now() < end; await sleep(400)) await writer.write(withCrc(encode.hello()));
    open = false; await reader.cancel(); await loop.catch(() => {});
    reader.releaseLock(); writer.releaseLock(); await port.close();
    return marks.join(' ') + ' | ' + got.map(b => b.toString(16).padStart(2, '0')).join(' ').slice(0, 200);
  },
};
document.querySelector<HTMLButtonElement>('#connect')!.disabled = false;
