// Gerätemonitor ohne Modell auf dem Gerät (STM32G431 hat kein eingebautes Demo-Modell): Hinweise statt leerer Fläche,
// Pins des Boards nach Fähigkeiten. Am 8.12.2026 mit dem WeAct G431 aufgefallen: alles leer, Text nannte nur den ESP32-S3.
import { describe, expect, it } from 'vitest';
import { G431_WEACT } from '../src/engine/boards';

/** Kleinste Nachbildung der DOM-Teile, die Monitor.renderParams/renderPins brauchen */
class El {
  children: El[] = [];
  html = '';
  textContent = '';
  className = '';
  constructor(public tag = 'div') {}
  set innerHTML(h: string) { this.html = h; this.children = []; }
  get innerHTML() { return this.html; }
  insertAdjacentHTML(_: string, h: string) { this.html += h; }
  appendChild(c: El) { this.children.push(c); return c; }
  querySelector(sel: string) { return this.children.find(c => '.' + c.className === sel) ?? null; }
  remove() {}
  get text(): string { return this.html.replace(/<[^>]+>/g, ' ') + ' ' + this.textContent + ' ' + this.children.map(c => c.text).join(' '); }
}
(globalThis as Record<string, unknown>).document = { createElement: (t: string) => new El(t) };

const { Monitor } = await import('../src/ui/monitor');

describe('Gerätemonitor', () => {
  const make = () => {
    const panel = new El();
    const m = new Monitor({} as HTMLCanvasElement, panel as unknown as HTMLElement, () => {}, () => false);
    return { m, panel, priv: m as unknown as { dev?: unknown; io?: unknown; info?: unknown; renderParams(p: unknown[]): void; onMessage(x: unknown): void } };
  };

  it('nicht verbunden: Hinweis nennt ESP32-S3 und STM32G431', () => {
    const { panel } = make();
    expect(panel.text).toMatch(/Nicht verbunden/);
    expect(panel.text).toMatch(/STM32G431/);
  });

  it('verbunden ohne Modell: kein „Nicht verbunden“, dafür die Pins des Boards', () => {
    const { panel, priv } = make();
    priv.dev = { transport: 'usb', send: async () => {} };
    priv.info = { board: 'stm32g431-weact', name: 'WeAct G431 MatPerfekt', version: 3, baseRateHz: 1000 };
    priv.onMessage({ type: 'ioPins', caps: G431_WEACT });
    priv.renderParams([]);
    expect(panel.text).not.toMatch(/Nicht verbunden/);
    expect(panel.text).toMatch(/kein Modell/);
    expect(panel.text).toMatch(/Pins \(\d+\)/);
    expect(panel.text).toMatch(/Analog ein: .*PA0/);
    expect(panel.text).toMatch(/Digital aus: .*PC6/);
  });
});
