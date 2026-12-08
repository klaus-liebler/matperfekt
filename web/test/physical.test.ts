// Physikalische Blöcke aus der Bibliothek im C#-Kern: Ports der Bibliothek passen zum Kern (linke Anschlüsse hinter den
// Signaleingängen, rechte hinter den Signalausgängen), Standardparameter laufen, RC-Glied und Motor rechnen richtig.
// Die Rechnung selbst prüft dotnet/MatPerfekt.Tests/PhysicalTests.cs.
import { describe, expect, it } from 'vitest';
import { inputsOf, outputsOf, physicalPort, resolve } from '../src/engine/block';
import { openInputs } from '../src/engine/checks';
import { byType, library } from '../src/engine/library';
import type { BlockInstance, Model } from '../src/engine/model';
import { Simulator } from './core';

const block = (id: string, type: string, params = {}): BlockInstance => ({ id, type, x: 0, y: 0, params });
const line = (from: string, fromPort: number, to: string, toPort: number) => ({ from: { block: from, port: fromPort }, to: { block: to, port: toPort } });

describe('Physikalische Blöcke', () => {
  const phys = library.filter(b => b.physical && ![...b.physical.left, ...b.physical.right].includes('fr')); // Mehrkörper: test/multibody.test.ts

  it('stehen in der Bibliothek mit Domänen an den richtigen Ports', () => {
    expect(phys.length).toBe(60); // 34 Elektrik/Mechanik/Wandler, 18 Hydraulik, 8 Antriebsstrang
    const bt = byType.get('DCMotor')!, r = resolve(bt, {});
    expect([inputsOf(bt, r), outputsOf(bt, r)]).toEqual([2, 2]);
    expect([physicalPort(bt, r, 0, false), physicalPort(bt, r, 1, true)]).toEqual(['el', 'rot']);
    const s = byType.get('RotationalMotionSensor')!, rs = resolve(s, {});
    expect([physicalPort(s, rs, 0, true), physicalPort(s, rs, 1, true), physicalPort(s, rs, 2, true)]).toEqual([undefined, undefined, 'rot']);
    const q = byType.get('ControlledVoltageSource')!, rq = resolve(q, {});
    expect([physicalPort(q, rq, 0, false), physicalPort(q, rq, 1, false)]).toEqual([undefined, 'el']);
  });

  it('jeder Block mit Standardparametern: Kern kennt ihn, die Ports stimmen', () => {
    // Je Domäne ein Grundnetz: Referenz links, Block in der Mitte, rechts über eine Masse/Trägheit/Widerstand zur Referenz
    const load: Record<string, string> = { el: 'Resistor', rot: 'Inertia', tr: 'Mass', hy: 'Orifice', any: 'Resistor' };
    const ref: Record<string, string> = { el: 'ElectricalReference', rot: 'RotationalReference', tr: 'TranslationalReference', hy: 'HydraulicReference', any: 'ElectricalReference' };
    for (const bt of phys) {
      if (/Reference$|^PhysicalNode$/.test(bt.type)) continue;
      const r = resolve(bt, {}), ni = inputsOf(bt, r), no = outputsOf(bt, r), { left, right } = bt.physical!;
      const blocks = [block('B', bt.type)], lines: Model['lines'] = [];
      for (let i = 0; i < ni - left.length; i++) { blocks.push(block(`Q${i}`, 'Constant', { Wert: 1 })); lines.push(line(`Q${i}`, 0, 'B', i)); }
      for (let o = 0; o < no - right.length; o++) { blocks.push(block(`W${o}`, 'ToWorkspace', { Variable: `y${o}` })); lines.push(line('B', o, `W${o}`, 0)); }
      left.forEach((d, k) => {
        // links: Knoten an die Referenz
        blocks.push(block(`N${k}`, 'PhysicalNode'), block(`R${k}`, ref[d]));
        lines.push(line(`N${k}`, 0, 'B', ni - left.length + k), line(`N${k}`, 0, `R${k}`, 0));
      });
      right.forEach((d, k) => {
        // rechts: Last, deren andere Seite (falls vorhanden) an die Referenz
        const l = load[d];
        blocks.push(block(`L${k}`, l), block(`S${k}`, ref[d]));
        lines.push(line('B', no - right.length + k, `L${k}`, 0));
        if (l === 'Resistor' || l === 'Orifice') lines.push(line(`L${k}`, 0, `S${k}`, 0));
      });
      const res = new Simulator({ stopTime: 0.05, step: 0.001, solver: 'rk4', blocks, lines }).run();
      for (let o = 0; o < no - right.length; o++) expect(res.recorded.get(`W${o}`)!.every(Number.isFinite), bt.type).toBe(true);
    }
  });

  it('RC-Glied lädt mit τ = R·C', () => {
    const m: Model = {
      stopTime: 3, step: 0.01, solver: 'rk4',
      blocks: [block('U', 'VoltageSourceDC', { U: 5 }), block('R', 'Resistor', { R: 1000 }), block('C', 'Capacitor', { C: 1e-3 }),
        block('G', 'ElectricalReference'), block('V', 'VoltageSensor'), block('K', 'PhysicalNode'), block('y', 'ToWorkspace', { Variable: 'y' })],
      lines: [line('U', 0, 'R', 0), line('R', 0, 'C', 0), line('C', 0, 'K', 0), line('K', 0, 'G', 0), line('K', 0, 'U', 0),
        line('K', 0, 'V', 0), line('V', 1, 'C', 0), line('V', 0, 'y', 0)],
    };
    const y = new Simulator(m).run().recorded.get('y')!;
    expect(y[100]).toBeCloseTo(5 * (1 - Math.exp(-1)), 3);
  });

  it('freie physikalische Anschlüsse zählen nicht als offene Eingänge, freie Signaleingänge schon', () => {
    const d = { blocks: [block('N', 'PhysicalNode'), block('Q', 'ControlledVoltageSource'), block('M', 'DCMotor')], lines: [] };
    expect(openInputs(d)).toEqual([{ block: 'Q', port: 0 }]);
  });

  it('meldet Signal an physikalischem Anschluss mit Blockname', () => {
    const m: Model = { stopTime: 1, step: 0.1, solver: 'rk4', blocks: [block('k', 'Constant', { Wert: 1 }), block('R', 'Resistor')], lines: [line('k', 0, 'R', 0)] };
    expect(() => new Simulator(m).run()).toThrow(/R: Physikalischer Anschluss mit dem Signal von k/);
  });
});
