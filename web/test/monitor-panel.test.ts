// Gerätemonitor ohne Modell auf dem Gerät (STM32G431 hat kein eingebautes Demo-Modell): Hinweise statt leerer Fläche,
// Pins des Boards nach Fähigkeiten, IO-Monitor (Pins ohne Modell beobachten und schalten).
// Am 8.12.2026 mit dem WeAct G431 aufgefallen: alles leer, Text nannte nur den ESP32-S3.
import { describe, expect, it } from 'vitest';
import { G431_WEACT, stmPin } from '../src/engine/boards';
import { encode } from '../src/hw/protocol';
import { IoWatch } from '../src/ui/io-watch';

/** Kleinste Nachbildung der DOM-Teile, die der Monitor braucht */
class El {
  children: El[] = [];
  html = '';
  textContent = '';
  className = '';
  value = '';
  dataset: Record<string, string> = {};
  onclick?: () => void;
  constructor(public tag = 'div') {}
  set innerHTML(h: string) { this.html = h; this.children = []; }
  get innerHTML() { return this.html; }
  insertAdjacentHTML(_: string, h: string) { this.html += h; }
  appendChild(c: El) { this.children.push(c); if (this.tag === 'select' && !this.value) this.value = c.value; return c; }
  append(...cs: El[]) { cs.forEach(c => this.appendChild(c)); }
  insertBefore(c: El, ref: El) { this.children.splice(this.children.indexOf(ref), 0, c); return c; }
  querySelector(sel: string): El | null {
    for (const c of this.children) { if ('.' + c.className === sel) return c; const d = c.querySelector(sel); if (d) return d; }
    return null;
  }
  remove() {}
  get text(): string { return this.html.replace(/<[^>]+>/g, ' ') + ' ' + this.textContent + ' ' + this.children.map(c => c.text).join(' '); }
}
const g = globalThis as Record<string, unknown>;
g.document = { createElement: (t: string) => new El(t) };
g.window = globalThis;
g.requestAnimationFrame = () => 0;
g.cancelAnimationFrame = () => {};
g.localStorage = { getItem: () => null, setItem: () => {} };

const { Monitor } = await import('../src/ui/monitor');
const { MtDevice } = await import('../src/hw/webusb');

type Priv = { dev?: unknown; io?: unknown; info?: unknown; renderParams(p: unknown[]): void; onMessage(x: unknown): void };
const make = () => {
  const panel = new El();
  const m = new Monitor({} as HTMLCanvasElement, panel as unknown as HTMLElement, () => {}, () => false);
  return { m, panel, priv: m as unknown as Priv };
};
/** Verbundenes WeAct G431, das alles mit IO_VALUES (Takt 0) beantwortet (zählt nur, wenn der Monitor darauf wartet) */
const connected = () => {
  const r = make(), sent: Uint8Array[] = [];
  r.priv.dev = { transport: 'usb', close: async () => {}, send: async (f: Uint8Array) => { sent.push(f); queueMicrotask(() => r.priv.onMessage({ type: 'ioValues', tick: 0, values: [] })); } };
  r.priv.info = { board: 'stm32g431-weact', name: 'WeAct G431 MatPerfekt', version: 3, baseRateHz: 1000 };
  r.priv.onMessage({ type: 'ioPins', caps: G431_WEACT });
  return { ...r, sent };
};
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

describe('Gerätemonitor', () => {
  it('nicht verbunden: Hinweis nennt ESP32-S3 und STM32G431', () => {
    const { panel } = make();
    expect(panel.text).toMatch(/Nicht verbunden/);
    expect(panel.text).toMatch(/STM32G431/);
  });

  it('verbunden ohne Modell: kein „Nicht verbunden“, dafür IO-Monitor und die Pins des Boards', () => {
    const { panel, priv } = connected();
    priv.renderParams([]);
    expect(panel.text).not.toMatch(/Nicht verbunden/);
    expect(panel.text).toMatch(/kein Modell/);
    expect(panel.text).toMatch(/IO-Monitor/);
    expect(panel.text).toMatch(/Pins \(\d+\)/);
    expect(panel.text).toMatch(/Analog ein: .*PA0/);
    expect(panel.text).toMatch(/Digital aus: .*PC6/);
  });

  // Am 12.12.2026 am WeAct G431 aufgefallen: Die Messkarte erschien nie. Das Gerät meldet PARAMS (leer) erst nach
  // IO_PINS, und renderParams baut das Panel neu auf (innerHTML), ohne den Kasten „Messkarte“ wieder anzulegen.
  it('Messkarte bleibt, wenn PARAMS nach IO_PINS kommt (Gerät mit Strom-Endpunkt)', () => {
    const r = make();
    r.priv.dev = Object.assign(Object.create(MtDevice.prototype), { streamEp: { in: 2, out: 2 }, transport: 'usb', close: async () => {}, send: async () => {} });
    r.priv.info = { board: 'stm32g431-weact', name: 'WeAct G431 MatPerfekt', version: 3, baseRateHz: 1000 };
    r.priv.onMessage({ type: 'ioPins', caps: G431_WEACT });
    expect(r.panel.text).toMatch(/Messkarte/);
    r.priv.renderParams([]);
    expect(r.panel.text).toMatch(/Messkarte/);
    expect(r.panel.text).toMatch(/Durchsatz messen/);
    expect(r.panel.text).toMatch(/Messen an PA1 und PB2/);
  });

  it('IO-Monitor: PA0 analog und PC6 schalten, ohne Modell', async () => {
    const { m, panel, priv, sent } = connected();
    expect(m.watch.add(G431_WEACT, stmPin('A', 0), 'ai')).toBeUndefined();
    expect(m.watch.add(G431_WEACT, stmPin('C', 6), 'do')).toBeUndefined();
    await m.startWatch();
    expect(same(sent[0], encode.ioConfig([{ pin: 0, mode: 3, freq: 0 }, { pin: 38, mode: 2, freq: 0 }], 5, 500))).toBe(true);
    priv.onMessage({ type: 'ioValues', tick: 5, values: [2048] });
    expect(m.watch.list[0].value).toBe(2048);
    expect(m.watch.t.length).toBe(1);
    m.watch.list[1].value = 1;
    await new Promise(r => setTimeout(r, 150));
    expect(sent.some(f => same(f, encode.ioWrite([1])))).toBe(true);
    expect(panel.text).toMatch(/Stopp/);
    // Ein Modell übernimmt: der IO-Monitor hört auf, angezeigt werden die Pins des Modells
    await m.configure([{ block: 'LED', pin: 38, mode: 2, freq: 0, output: true }]);
    expect(panel.text).toMatch(/Ein- und Ausgänge des Modells/);
    m.release();
    expect(panel.text).toMatch(/IO-Monitor/);
    await m.disconnect();
  });
});

describe('IoWatch', () => {
  it('Pins nach Fähigkeiten, Werte, Verlauf, Speichern', () => {
    const w = new IoWatch();
    expect(IoWatch.modes(G431_WEACT, stmPin('C', 6))).toEqual(['do']);
    expect(IoWatch.modes(G431_WEACT, stmPin('A', 0))).toEqual(['ai', 'di', 'do', 'pwm']);
    expect(w.add(G431_WEACT, stmPin('C', 6), 'ai')).toMatch(/kann nicht/);
    expect(w.add(G431_WEACT, stmPin('A', 8), 'pwm')).toBeUndefined();
    expect(w.add(G431_WEACT, stmPin('A', 8), 'do')).toMatch(/schon/);
    expect(w.add(G431_WEACT, stmPin('A', 1), 'ai')).toBeUndefined();
    expect(w.config()).toEqual([{ pin: 8, mode: 4, freq: 1000 }, { pin: 1, mode: 3, freq: 0 }]);
    w.list[0].value = 5000;
    expect(w.writeValues()).toEqual([4095]);
    w.onValues(1, [4095]);
    expect(IoWatch.text(w.list[1], 3.3)).toBe('4095 (3.300 V)');
    expect(IoWatch.text(w.list[0], 3.3)).toBe('122.1 %');
    for (let k = 0; k < 3000; k++) w.onValues(1 + k * 0.005, [k]);
    expect(w.t[w.t.length - 1] - w.t[0]).toBeLessThanOrEqual(10 + 200 * 0.005);
    const v = new IoWatch();
    v.load(w.save(), G431_WEACT);
    expect(v.config()).toEqual(w.config());
    v.load('kaputt', G431_WEACT);
    expect(v.list).toEqual([]);
    const model = IoWatch.ofModel([{ pin: 0, mode: 3, freq: 0, output: false }, { pin: 9, mode: 12, freq: 0, output: true }]);
    expect(model.list.map(x => [x.mode, !!x.raw])).toEqual([['ai', false], ['do', true]]);
  });
});
