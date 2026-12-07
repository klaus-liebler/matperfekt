// Hardware-Test am echten Board (ESP32-S3 mit MatPerfekt-Firmware): läuft im Browser über WebUSB, gesteuert von
// test/hw-board.mjs. Jede Prüfung gibt { ok, msg, detail } zurück; sie braucht keine Verdrahtung am Board.
import { MtDevice } from '../../src/hw/webusb';
import { encode, type DeviceMessage } from '../../src/hw/protocol';
import { deviceModel } from '../../src/engine/device-model';
import { DeviceRun } from '../../src/engine/device-run';
import { replaceBlocks } from '../../src/engine/library';
import { compileCSharp } from '../../src/csharp/dotnet';
import type { Model } from '../../src/engine/model';
import { EspLoader, loadFirmware, serialTransport, webSerial } from '../../src/hw/esp-flasher';
import { FIRMWARE, FIRMWARE_MANIFEST } from '../../src/hw/firmware-dir';

/** skipped: Aufbau fehlt (z. B. Drahtbrücke), zählt nicht als Fehler */
type Check = { ok: boolean; msg: string; detail?: unknown; skipped?: boolean };
let dev: MtDevice;
const inbox: DeviceMessage[] = [];
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

/** Nächste Nachricht eines Typs (aus dem Eingang oder neu), sonst Fehler nach ms */
async function next<T extends DeviceMessage['type']>(type: T | 'error', ms = 2000, accept: (m: DeviceMessage) => boolean = () => true): Promise<Extract<DeviceMessage, { type: T }>> {
  const end = performance.now() + ms;
  for (;;) {
    const i = inbox.findIndex(m => (m.type === type || m.type === 'error') && accept(m));
    if (i >= 0) {
      const m = inbox.splice(0, i + 1).at(-1)!;
      if (m.type === 'error' && type !== 'error') throw new Error(`Gerät meldet Fehler ${m.code}: ${m.message}`);
      return m as Extract<DeviceMessage, { type: T }>;
    }
    if (performance.now() > end) throw new Error(`keine Antwort ${type} nach ${ms} ms`);
    await sleep(5);
  }
}
const send = async (...frames: Uint8Array<ArrayBuffer>[]) => { for (const f of frames) await dev.send(f); };
const flush = () => { inbox.length = 0; };

const block = (id: string, type: string, params: Record<string, unknown> = {}) => ({ id, type, x: 0, y: 0, params });
const line = (from: string, to: string, port = 0) => ({ from: { block: from, port: 0 }, to: { block: to, port } });

const DREIECK = `
[Block("Dreieck")]
public sealed class Dreieck : Block
{
    [Output] public double Y;
    [Param(Tunable = true)] public double Periode = 1;
    public override void Output(double t) { double p = t / Periode - Math.Floor(t / Periode); Y = p < 0.5 ? 4 * p - 1 : 3 - 4 * p; }
}`;

const tests: Record<string, () => Promise<Check>> = {
  async info() {
    flush(); await send(encode.stop(), encode.modelLoad(new Uint8Array())[0]);
    await sleep(100); flush();
    await send(encode.hello());
    const { info } = await next('info');
    return { ok: info.version >= 3 && info.baseRateHz > 0, msg: `${info.name}, Protokoll v${info.version}, Basisrate ${info.baseRateHz} Hz`, detail: info };
  },

  async pins() {
    flush(); await send(encode.ioList());
    const { caps } = await next('ioPins');
    const has = (pin: number, cap: number) => caps.pins.some(p => p.pin === pin && (p.caps & cap) === cap);
    const ok = has(0, 1) && has(1, 4) && has(10, 4) && (has(48, 16) || has(38, 16)) && has(2, 2 | 8) && caps.timers >= 1;
    return { ok, msg: `${caps.pins.length} Pins, ${caps.timers} PWM-Timer, ${caps.channels} Kanäle, ${caps.minHz}…${caps.maxHz} Hz`, detail: caps };
  },

  /** BOOT-Taster (GPIO 0, Pull-up), analoger Eingang, Ausgänge setzen, RGB-LED kurz blau */
  async io() {
    flush();
    const pins = [{ pin: 0, mode: 5, freq: 0 }, { pin: 1, mode: 3, freq: 0 }, { pin: 2, mode: 2, freq: 0 }, { pin: 4, mode: 4, freq: 1000 },
      { pin: 48, mode: 7, freq: 30 << 8 }, { pin: 48, mode: 8, freq: 30 << 8 }, { pin: 48, mode: 9, freq: 30 << 8 }];
    await send(encode.ioConfig(pins, 10, 500));
    const first = await next('ioValues');
    const values: number[][] = [];
    for (let k = 0; k < 10; k++) { await send(encode.ioWrite([1, 2048, 0, 0, 40])); values.push((await next('ioValues', 1000, m => m.type === 'ioValues' && m.tick > 0)).values); }
    await send(encode.ioWrite([0, 0, 0, 0, 0]));
    await send(encode.ioConfig([], 1, 0));
    const boot = values.map(v => v[0]), adc = values.map(v => v[1]);
    const ok = first.tick === 0 && values.every(v => v.length === 2) && boot.every(b => b === 1) && adc.every(a => a >= 0 && a <= 4095);
    return { ok, msg: `BOOT = ${boot.at(-1)} (nicht gedrückt), ADC GPIO 1 = ${Math.min(...adc)}…${Math.max(...adc)}`, detail: { first, values } };
  },

  /** Servo: eigener 50-Hz-Timer neben drei PWM-Frequenzen geht, neben vier nicht (klare Meldung). Pulse ohne Verdrahtung nicht messbar */
  async servo() {
    flush(); await send(encode.ioList());
    const { caps } = await next('ioPins');
    if (!caps.pins.some(p => p.pin === 2 && p.caps & 64)) return { ok: false, msg: 'Firmware meldet keine Servo-Pins (zu alt?)' };
    const servo = { pin: 2, mode: 12, freq: 1000 + 2000 * 65536 }, pwm = (pin: number, freq: number) => ({ pin, mode: 4, freq });
    flush();
    await send(encode.ioConfig([servo, pwm(4, 1000), pwm(5, 2000), pwm(6, 3000), { pin: 1, mode: 3, freq: 0 }], 10, 500));
    await next('ioValues');
    for (const deg of [0, 90, 180, 45]) { await send(encode.ioWrite([deg, 0, 0, 0])); await sleep(150); }
    flush();
    await send(encode.ioConfig([servo, pwm(4, 1000), pwm(5, 2000), pwm(6, 3000), pwm(7, 4000)], 10, 500));
    const e = await next('error', 2000);
    await send(encode.ioConfig([], 1, 0));
    const ok = e.type === 'error' && /Servo/.test(e.message);
    return { ok, msg: `Servo + 3 PWM-Frequenzen geht; mit 4: „${e.type === 'error' ? e.message : '?'}“ (Pulse nur mit Servo oder Oszilloskop sichtbar)` };
  },

  /** Zeitlimit: Ohne IO_WRITE gehen die Ausgänge aus, IO_VALUES kommen weiter */
  async ioTimeout() {
    flush();
    await send(encode.ioConfig([{ pin: 1, mode: 3, freq: 0 }, { pin: 2, mode: 2, freq: 0 }], 10, 200), encode.ioWrite([1]));
    await next('ioValues');
    await sleep(500);
    flush();
    const m = await next('ioValues', 1000);
    await send(encode.ioConfig([], 1, 0));
    return { ok: m.values.length === 1, msg: 'nach dem Zeitlimit laufen die Messwerte weiter (Ausgang aus: ohne Verdrahtung nicht messbar)', detail: m };
  },

  async capture() {
    flush();
    const rate = 2000, samples = 500;
    await send(encode.capture([1, 2], rate, samples));
    const got: number[] = [];
    let total = 0;
    const t0 = performance.now();
    while (!total || got.length < total) { const m = await next('capture', 3000); total = m.total; got.push(...m.values); }
    const ms = performance.now() - t0;
    const ok = total === 2 * samples && got.every(v => v >= 0 && v <= 4095) && ms >= samples / rate * 1000 * 0.8;
    return { ok, msg: `${total} Werte in ${Math.round(ms)} ms (Messdauer ${samples / rate * 1000} ms), Bereich ${Math.min(...got)}…${Math.max(...got)}` };
  },

  /** Ringpuffer mit Stoppzeit inf: misst weiter, bis CAPTURE_END, dann höchstens Werte je Pin − 1 je Pin */
  async ring() {
    flush();
    await send(encode.capture([1, 2], 1000, 200, true));
    await sleep(700);
    await send(encode.captureEnd());
    const got: number[] = [];
    let total = -1;
    while (total < 0 || got.length < total) { const m = await next('capture', 3000); total = m.total; got.push(...m.values); }
    const ok = total > 0 && total <= 2 * 199 && total % 2 === 0;
    return { ok, msg: `nach 700 ms ${total} Werte (höchstens ${2 * 199})` };
  },

  /** Modell aufs Gerät: Sinus · K → To Workspace, Parameter K im Betrieb ändern, Rechenzeit, Lebenszeichen */
  async model() {
    flush();
    const m: Model = { stopTime: Infinity, step: 0.001, solver: 'rk4', blocks: [block('s', 'Sine', { Amplitude: 1, Frequenz_Hz: 2 }), block('k', 'Gain', { K: 3 }), block('w', 'ToWorkspace', { Variable: 'y' })],
      lines: [line('s', 'k'), line('k', 'w')] };
    const dm = deviceModel(m);
    await send(...encode.modelLoad(dm.image));
    await next('modelState');
    await send(encode.hello(), encode.list());
    const { info } = await next('info'), { signals } = await next('signals'), { params } = await next('params');
    const k = params.find(p => /K/.test(p.name));
    await send(encode.modelRun(1000), encode.start(1, 1));
    const frames: { tick: number; values: Float32Array; n: number }[] = [];
    const states: number[] = [];
    const until = performance.now() + 600;
    let beat = performance.now();
    /** Lebenszeichen wie die App (alle 200 ms), sonst hält das Gerät nach dem Zeitlimit an */
    const alive = async () => { if (performance.now() - beat > 200) { beat = performance.now(); await send(encode.modelRun(1000)); } };
    while (performance.now() < until) {
      await alive();
      const d = await next('data', 1000);
      frames.push({ tick: d.data.tick, values: d.data.values, n: d.data.nSamples });
      const st = inbox.filter(x => x.type === 'modelState') as Extract<DeviceMessage, { type: 'modelState' }>[];
      states.push(...st.map(s => s.us));
    }
    // Werte gegen 3·sin(2π·2·t) prüfen
    let worst = 0;
    for (const f of frames) for (let j = 0; j < f.n; j++) worst = Math.max(worst, Math.abs(f.values[j] - 3 * Math.sin(2 * Math.PI * 2 * (f.tick + j) / info.baseRateHz)));
    await send(encode.setParam(k!.id, 5));
    const pv = await next('paramValue');
    await sleep(100); flush();
    // danach 5·sin: über 300 ms gegen die Formel prüfen
    let after = 0, worst5 = 0;
    for (const end = performance.now() + 300; performance.now() < end;) {
      await alive();
      const d = await next('data', 1000);
      d.data.values.forEach((v, j) => { after = Math.max(after, Math.abs(v)); worst5 = Math.max(worst5, Math.abs(v - 5 * Math.sin(2 * Math.PI * 2 * (d.data.tick + j) / info.baseRateHz))); });
    }
    const st = await next('modelState', 1000);
    await send(encode.modelRun(1000));
    const ok = info.baseRateHz === 1000 && signals.length === 1 && !!k && worst < 2e-3 && pv.value === 5 && worst5 < 2e-3 && after > 4.9 && st.running && st.us > 0 && st.us < 1000;
    return { ok, msg: `${frames.length} Datenrahmen, größte Abweichung ${worst.toExponential(1)}, K → ${pv.value} (|y| bis ${after.toFixed(3)}, Abweichung ${worst5.toExponential(1)}), Rechenzeit je Schritt ${st.us} µs`, detail: { signals, params } };
  },

  /** Lebenszeichen bleibt aus: Das Modell hält an und meldet es */
  async watchdog() {
    flush();
    await send(encode.modelRun(300));
    const t0 = performance.now();
    const st = await next('modelState', 2000, m => m.type === 'modelState' && !m.running);
    const ms = performance.now() - t0;
    await send(encode.stop(), encode.modelLoad(new Uint8Array())[0]);
    await next('modelState');
    return { ok: !st.running && ms > 250 && ms < 1500, msg: `angehalten nach ${Math.round(ms)} ms: „${st.message}“` };
  },

  /** Solange ein Modell geladen ist, lehnt das Gerät IO und CAPTURE ab */
  async busy() {
    flush();
    const m: Model = { stopTime: Infinity, step: 0.01, solver: 'euler', blocks: [block('c', 'Constant', { Wert: 1 })], lines: [] };
    await send(...encode.modelLoad(deviceModel(m).image));
    await next('modelState');
    flush();
    await send(encode.ioConfig([{ pin: 1, mode: 3, freq: 0 }], 10, 0));
    const e = await next('error', 1000);
    await send(encode.modelLoad(new Uint8Array())[0]);
    await next('modelState');
    return { ok: e.type === 'error', msg: `IO_CONFIG abgelehnt: ${e.type === 'error' ? `${e.code} ${e.message}` : '–'}` };
  },

  /** Eigener C#-Block als Bytecode in der VM des Geräts */
  async vm() {
    flush();
    const { types, diagnostics } = await compileCSharp(DREIECK) as { types: never[]; diagnostics?: { severity: string; message: string }[] };
    const errors = (diagnostics ?? []).filter(d => d.severity === 'error');
    if (errors.length) return { ok: false, msg: errors.map(e => e.message).join('; ') };
    replaceBlocks('cs:', types);
    try {
      const m: Model = { stopTime: Infinity, step: 0.001, solver: 'rk4', blocks: [block('d', 'cs:Dreieck', { Periode: 0.5 }), block('w', 'ToWorkspace', { Variable: 'y' })], lines: [line('d', 'w')] };
      await send(...encode.modelLoad(deviceModel(m).image));
      await next('modelState');
      await send(encode.hello(), encode.list(), encode.modelRun(1000), encode.start(1, 1));
      const { info } = await next('info');
      let worst = 0, n = 0;
      for (let k = 0; k < 20; k++) {
        const d = await next('data', 1000);
        for (let j = 0; j < d.data.nSamples; j++, n++) {
          const t = (d.data.tick + j) / info.baseRateHz, p = t / 0.5 - Math.floor(t / 0.5);
          worst = Math.max(worst, Math.abs(d.data.values[j] - (p < 0.5 ? 4 * p - 1 : 3 - 4 * p)));
        }
      }
      const st = await next('modelState', 1000);
      await send(encode.stop(), encode.modelLoad(new Uint8Array())[0]);
      await next('modelState');
      return { ok: worst < 1e-2 && n > 50, msg: `${n} Werte vom Dreieck-Block (Bytecode), größte Abweichung ${worst.toExponential(1)}, Rechenzeit ${st.us} µs` };
    } finally { replaceBlocks('cs:', []); }
  },

  /** Diskreter PID und kontinuierlicher PID mit zwei Freiheitsgraden: Stellgrößen gegen die Formeln */
  async pid() {
    flush();
    const m: Model = { stopTime: Infinity, step: 0.001, solver: 'rk4', blocks: [
      block('e', 'Constant', { Wert: 1 }), block('w', 'Constant', { Wert: 1 }), block('y', 'Constant', { Wert: 0.25 }),
      // u = 2 + 0,1·k im k-ten Abtastschritt (Vorwärts-Euler, Ts = 0,1 s)
      block('d', 'DiscretePID', { Kp: 2, Ki: 1, Kd: 0, Abtastzeit: 0.1 }),
      // u = Kp·(b·w − y) + Ki·(w − y)·t = 0,5 + 0,75·t
      block('p', 'PID', { Eingang: 1, Kp: 2, Ki: 1, D_aktiv: 0, b: 0.5 }),
      // 2-DOF diskret, Rückwärts-Euler: 2·(0,5 − 0,25) + 0,075·(k + 1)
      block('q', 'DiscretePID', { Eingang: 1, Kp: 2, Ki: 1, Kd: 0, b: 0.5, Abtastzeit: 0.1, Methode: 1 }),
      block('rd', 'ToWorkspace', { Variable: 'd' }), block('rp', 'ToWorkspace', { Variable: 'p' }), block('rq', 'ToWorkspace', { Variable: 'q' })],
    lines: [line('e', 'd'), line('w', 'p'), { from: { block: 'y', port: 0 }, to: { block: 'p', port: 1 } }, line('w', 'q'), { from: { block: 'y', port: 0 }, to: { block: 'q', port: 1 } },
      line('d', 'rd'), line('p', 'rp'), line('q', 'rq')] };
    await send(...encode.modelLoad(deviceModel(m).image));
    const st0 = await next('modelState');
    if (st0.message) return { ok: false, msg: st0.message };
    await send(encode.hello(), encode.list());
    const { info } = await next('info'), { signals } = await next('signals');
    const at = (name: string) => signals.findIndex(x => x.name === name);
    await send(encode.modelRun(1000), encode.start(1, 7));
    const want: Record<string, (t: number) => number> = {
      d: t => 2 + 0.1 * Math.floor(t / 0.1 + 1e-9), p: t => 0.5 + 0.75 * t, q: t => 0.5 + 0.075 * (Math.floor(t / 0.1 + 1e-9) + 1) };
    const worst: Record<string, number> = { d: 0, p: 0, q: 0 };
    let n = 0;
    for (let k = 0; k < 30; k++) {
      const d = await next('data', 1000);
      for (let j = 0; j < d.data.nSamples; j++, n++) {
        const t = (d.data.tick + j) / info.baseRateHz;
        // Abtastzeitpunkte selbst auslassen: float-Zeit des Geräts
        if (Math.abs(t / 0.1 - Math.round(t / 0.1)) < 0.002) continue;
        for (const v of ['d', 'p', 'q']) worst[v] = Math.max(worst[v], Math.abs(d.data.values[j * d.data.nSignals + at(v)] - want[v](t)) / Math.max(1, Math.abs(want[v](t))));
      }
    }
    await send(encode.stop(), encode.modelLoad(new Uint8Array())[0]);
    await next('modelState');
    const ok = n > 100 && signals.length === 3 && Object.values(worst).every(w => w < 1e-3);
    return { ok, msg: `${n} Werte; größte relative Abweichung diskret ${worst.d.toExponential(1)}, PID 2-DOF ${worst.p.toExponential(1)}, diskret 2-DOF ${worst.q.toExponential(1)}`, detail: { signals, worst } };
  },

  /** Logik, Mathematik und Signalführung auf dem Gerät: feste Eingänge, bekannte Ausgänge */
  async bloecke() {
    flush();
    const c = (id: string, v: number) => block(id, 'Constant', { Wert: v });
    const cases: [string, string, Record<string, unknown>, string[], number][] = [
      ['mx', 'MinMax', { Funktion: 1, Eingaenge: 3 }, ['a', 'b', 'c'], 4], ['dv', 'Divide', {}, ['a', 'b'], -0.5],
      ['rl', 'RelationalOperator', { Operator: 2 }, ['a', 'b'], 0], ['ck', 'CompareToConstant', { Operator: 5, Konstante: 4 }, ['c'], 1],
      ['lg', 'LogicalOperator', { Operator: 2, Eingaenge: 3 }, ['a', 'b', 'c'], 1], ['qz', 'Quantizer', { Intervall: 0.5 }, ['q'], 1.5],
      ['ms', 'ManualSwitch', { Stellung: 1 }, ['a', 'b'], -2], ['mp', 'MultiportSwitch', { Eingaenge: 3 }, ['k', 'a', 'b', 'c'], -2],
      // Zustandsraum ohne Zustände (reiner Durchgriff), Nullstellen/Pole ohne Pole (Verstärkung), diskret: y(k) = 2·u(k−1)
      ['ss', 'StateSpace', { A: [], B: [], C: [], D: [-1] }, ['b'], 2], ['zp', 'ZeroPole', { Pole: [], K: 3 }, ['a'], 3],
      ['ds', 'DiscreteStateSpace', { A: [0], B: [1], C: [2], D: [0], Abtastzeit: 0.001 }, ['a'], 2]];
    const m: Model = { stopTime: Infinity, step: 0.001, solver: 'rk4', blocks: [c('a', 1), c('b', -2), c('c', 4), c('q', 1.3), c('k', 2),
      ...cases.map(([id, type, p]) => block(id, type, p)), ...cases.map(([id]) => block('w' + id, 'ToWorkspace', { Variable: id }))],
    lines: cases.flatMap(([id, , , ins]) => [...ins.map((f, i) => line(f, id, i)), line(id, 'w' + id)]) };
    await send(...encode.modelLoad(deviceModel(m).image));
    const st0 = await next('modelState');
    if (st0.message) return { ok: false, msg: st0.message };
    await send(encode.hello(), encode.list());
    await next('info');
    const { signals } = await next('signals');
    await send(encode.modelRun(1000), encode.start(1, (1 << cases.length) - 1));
    const d = await next('data', 1000);
    const last = (d.data.nSamples - 1) * d.data.nSignals; // letzter Wert im Rahmen (der diskrete Block braucht einen Schritt)
    const got = Object.fromEntries(cases.map(([id]) => [id, d.data.values[last + signals.findIndex(x => x.name === id)]]));
    await send(encode.stop(), encode.modelLoad(new Uint8Array())[0]);
    await next('modelState');
    const bad = cases.filter(([id, , , , want]) => got[id] !== want).map(([id, type, , , want]) => `${type}: ${got[id]} statt ${want}`);
    return { ok: !bad.length && signals.length === cases.length, msg: bad.length ? bad.join('; ') : `${cases.length} Blöcke rechnen auf dem Gerät wie erwartet`, detail: got };
  },

  /** Inkrementalgeber mit Drahtbrücken GPIO 6 → 4 (A) und 7 → 5 (B): das Modell erzeugt ein Quadratursignal (40 ms Periode,
   *  B um 10 ms später) und zählt es mit dem Pulszähler. Vierfach gezählt: 100 Flanken je Sekunde, A vor B zählt aufwärts. */
  async encoder() {
    flush();
    const m: Model = { stopTime: Infinity, step: 0.001, solver: 'rk4', blocks: [
      block('qa', 'Pulse', { Periode: 0.04, Breite_Prozent: 50 }), block('qb', 'Pulse', { Periode: 0.04, Breite_Prozent: 50, Verzoegerung: 0.01 }),
      block('oa', 'DigitalOut', { Pin: 6 }), block('ob', 'DigitalOut', { Pin: 7 }),
      block('e', 'EncoderIn', { PinA: 4, PinB: 5, Faktor: 1 }), block('w', 'ToWorkspace', { Variable: 'zaehler' })],
    lines: [line('qa', 'oa'), line('qb', 'ob'), line('e', 'w')] };
    await send(...encode.modelLoad(deviceModel(m).image));
    const st0 = await next('modelState');
    if (st0.message) return { ok: false, msg: st0.message };
    await send(encode.hello(), encode.list());
    const { info } = await next('info');
    await next('signals');
    await send(encode.modelRun(2000), encode.start(1, 1));
    const pts: [number, number][] = [];
    for (let k = 0; k < 40; k++) {
      const d = await next('data', 1000);
      for (let j = 0; j < d.data.nSamples; j++) pts.push([(d.data.tick + j) / info.baseRateHz, d.data.values[j]]);
    }
    await send(encode.stop(), encode.modelLoad(new Uint8Array())[0]);
    await next('modelState');
    const [t0, c0] = pts[0], [t1, c1] = pts.at(-1)!, rate = (c1 - c0) / (t1 - t0);
    if (c1 === c0) return { ok: false, skipped: true, msg: 'Zähler steht: Drahtbrücken GPIO 6 → 4 und 7 → 5 fehlen (oder kein Geber angeschlossen)' };
    const ok = Math.abs(rate - 100) < 2;
    return { ok, msg: `${pts.length} Werte über ${(t1 - t0).toFixed(2)} s: ${c1 - c0} Flanken, ${rate.toFixed(1)}/s (erwartet 100/s, aufwärts)`, detail: { c0, c1, rate } };
  },

  /** Echter Geber an GPIO 4 (A) und 5 (B): zeichnet 20 s auf, während jemand dreht. Wertet aus: Spanne, Richtungswechsel,
   *  größter Sprung je Millisekunde (über 4 deutet auf Prellen oder zu schnelles Drehen) und Zappeln im Stillstand. */
  async 'live-geber'() {
    flush();
    const m: Model = { stopTime: Infinity, step: 0.001, solver: 'rk4', blocks: [block('e', 'EncoderIn', { PinA: 4, PinB: 5, Faktor: 1 }), block('w', 'ToWorkspace', { Variable: 'zaehler' })], lines: [line('e', 'w')] };
    await send(...encode.modelLoad(deviceModel(m).image));
    const st0 = await next('modelState');
    if (st0.message) return { ok: false, msg: st0.message };
    await send(encode.hello(), encode.list());
    await next('info'); await next('signals');
    await send(encode.modelRun(25000), encode.start(1, 1));
    const v: number[] = [];
    const end = performance.now() + 20000;
    while (performance.now() < end) { const d = await next('data', 2000); for (let j = 0; j < d.data.nSamples; j++) v.push(d.data.values[j]); }
    await send(encode.stop(), encode.modelLoad(new Uint8Array())[0]);
    await next('modelState');
    let jump = 0, turns = 0, dir = 0, up = 0, down = 0;
    for (let i = 1; i < v.length; i++) {
      const d = v[i] - v[i - 1];
      jump = Math.max(jump, Math.abs(d));
      if (d > 0) up += d; else down -= d;
      if (d && Math.sign(d) !== dir) { if (dir) turns++; dir = Math.sign(d); }
    }
    const min = Math.min(...v), max = Math.max(...v);
    if (max === min) return { ok: false, skipped: true, msg: `${v.length} Werte, Zähler steht bei ${min}: nicht gedreht oder Geber nicht an GPIO 4/5` };
    return { ok: jump <= 4, msg: `${v.length} Werte: Start ${v[0]}, Ende ${v.at(-1)}, Spanne ${min} … ${max}, aufwärts ${up}, abwärts ${down}, ${turns} Richtungswechsel, größter Sprung ${jump}/ms`, detail: { min, max, up, down, turns, jump } };
  },

  /** Parameter als Eingang (Firmware ab 8fc2cd16): Verstärkung K und obere Grenze der Sättigung kommen von Konstanten */
  async ports() {
    flush();
    const c = (id: string, v: number) => block(id, 'Constant', { Wert: v });
    const m: Model = { stopTime: Infinity, step: 0.001, solver: 'rk4', blocks: [c('u', 2), c('k', 3), c('s', 4), c('g', 0.5),
      { ...block('V', 'Gain', { K: 100 }), ports: ['K'] }, { ...block('B', 'Saturation', { Min: -1, Max: 100 }), ports: ['Max'] },
      block('wv', 'ToWorkspace', { Variable: 'v' }), block('wb', 'ToWorkspace', { Variable: 'b' })],
    lines: [line('u', 'V'), line('k', 'V', 1), line('s', 'B'), line('g', 'B', 1), line('V', 'wv'), line('B', 'wb')] };
    const dm = deviceModel(m);
    await send(...encode.modelLoad(dm.image));
    const st0 = await next('modelState');
    if (st0.message) return { ok: false, msg: st0.message };
    await send(encode.hello(), encode.list());
    await next('info');
    const { signals } = await next('signals');
    await send(encode.modelRun(1000), encode.start(1, 3));
    const d = await next('data', 1000), last = (d.data.nSamples - 1) * d.data.nSignals;
    const v = d.data.values[last + signals.findIndex(x => x.name === 'v')], b = d.data.values[last + signals.findIndex(x => x.name === 'b')];
    await send(encode.stop(), encode.modelLoad(new Uint8Array())[0]);
    await next('modelState');
    const names = dm.params.map(q => q.name);
    return { ok: v === 6 && b === 0.5 && !names.includes('V.K') && !names.includes('B.Max'), msg: `Verstärkung 2 · K(=3) = ${v}, Sättigung von 4 bei Max(=0.5): ${b}; Tune ohne V.K und B.Max (${names.join(', ')})` };
  },

  /** Schalter (Toggle) auf dem Gerät: Umschalten wie ein Klick in der App, ohne neuen Start */
  async toggle() {
    flush();
    const m = (on: number): Model => ({ stopTime: Infinity, step: 0.001, solver: 'rk4', blocks: [block('S', 'Toggle', { Startwert: on, Ein: 5, Aus: -2 }), block('w', 'ToWorkspace', { Variable: 'y' })], lines: [line('S', 'w')] });
    const sent: [number, number][] = [];
    const run = new DeviceRun(m(0), { connected: true, runModel: async () => {}, stopModel() {}, setParam: (id, v) => sent.push([id, v]) });
    await send(...encode.modelLoad(deviceModel(m(0)).image));
    await next('modelState');
    await send(encode.modelRun(1000), encode.start(1, 1));
    const last = async () => { await send(encode.modelRun(1000)); flush(); const d = await next('data', 1000); return d.data.values[d.data.nSamples - 1]; };
    const off = await last();
    run.tune(m(1));
    for (const [id, v] of sent) await send(encode.setParam(id, v));
    await next('paramValue');
    await sleep(50);
    const on = await last();
    await send(encode.stop(), encode.modelLoad(new Uint8Array())[0]);
    await next('modelState');
    return { ok: off === -2 && on === 5 && sent.length === 1, msg: `Aus: ${off}, nach dem Umschalten: ${on}` };
  },
};

declare global { interface Window { hw: unknown } }
window.hw = {
  async connect() {
    // Freigegebenes Gerät ohne Auswahl (der Test legt die Freigabe im Profil an), sonst die Geräteauswahl
    const [known] = await MtDevice.known();
    dev = known ? await MtDevice.open(known) : await MtDevice.request();
    dev.onMessage = m => inbox.push(m);
    return dev.usb.productName ?? 'Gerät';
  },
  names: () => Object.keys(tests),
  async run(name: string): Promise<Check> {
    try { return await tests[name](); } catch (e) { return { ok: false, msg: (e as Error).message }; }
  },
  close: () => dev?.close(),
  /** Fassung auf dem Gerät und die mitgelieferte */
  async firmware() { flush(); await send(encode.hello()); const { info } = await next('info'); return { device: info.firmware ?? '', shipped: FIRMWARE }; },
  /** Gerät über WebUSB in den Bootloader schalten */
  async bootloader() { await send(encode.bootloader()); await dev.close().catch(() => {}); },
  /** Mitgelieferte Firmware über Web Serial flashen (freigegebener Port des Bootloaders) und neu starten */
  async flash() {
    const ports = await (webSerial() as unknown as { getPorts(): Promise<Parameters<typeof serialTransport>[0][]> }).getPorts();
    const port = ports.find(p => p.getInfo().usbVendorId === 0x303a);
    if (!port) throw new Error('Kein freigegebener serieller Port des ESP32-S3');
    const { manifest, parts } = await loadFirmware(FIRMWARE_MANIFEST);
    const io = await serialTransport(port), log: string[] = [], t0 = performance.now();
    try {
      const esp = new EspLoader(io, s => log.push(s));
      const chip = await esp.connect();
      await esp.flash(parts);
      await esp.reboot();
      return { chip, firmware: manifest.firmware, ms: Math.round(performance.now() - t0), log };
    } finally { await io.close(); }
  },
};
document.querySelector('#connect')!.removeAttribute('disabled');
