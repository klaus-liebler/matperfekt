// axis tight (Axis("tight")): Grenzen genau an den Daten der gewählten Seite
import { describe, expect, it } from 'vitest';
import { createScriptHost, type HostIO } from '../src/script/host';

// nur Zeichenbefehle: Simulation und Modell werden nicht gebraucht
const io: HostIO = { print: () => {}, simulate: () => { throw new Error('nicht gebraucht'); }, show: () => {}, current: () => ({ blocks: [], lines: [] }) as never };

describe('Axis("tight")', () => {
  it('setzt xlim und ylim auf den Datenbereich', () => {
    const { host, figures } = createScriptHost(io);
    host('plot', JSON.stringify({ x: [0, 1, 2], y: [-1, 3, null], label: 'a' }));
    host('plot', JSON.stringify({ x: [0.5, 4], y: [2, 2.5], label: 'b' }));
    host('labels', JSON.stringify({ tight: true }));
    const a = figures[0].axes[0];
    expect(a.xlim).toEqual([0, 4]);
    expect(a.ylim).toEqual([-1, 3]);
    expect('tight' in a).toBe(false);
  });

  it('nimmt nach Yyaxis("right") nur die rechte Seite', () => {
    const { host, figures } = createScriptHost(io);
    host('plot', JSON.stringify({ x: [0, 10], y: [0, 100], label: 'links' }));
    host('yyaxis', JSON.stringify({ side: 'right' }));
    host('plot', JSON.stringify({ x: [1, 2], y: [5, 6], label: 'rechts' }));
    host('labels', JSON.stringify({ tight: true }));
    const a = figures[0].axes[0];
    expect(a.xlim).toEqual([1, 2]);
    expect(a.ylim2).toEqual([5, 6]);
  });
});
