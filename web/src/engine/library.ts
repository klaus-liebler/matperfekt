import type { BlockType } from './block';

export const library: BlockType[] = [
  { type: 'Sine', category: 'Quellen', inputs: 0, outputs: 1, directFeedthrough: false,
    params: [{ name: 'Amplitude', default: 1, tunable: true }, { name: 'Frequenz_Hz', default: 1, tunable: true }],
    output: c => { c.y[0] = c.p.Amplitude * Math.sin(2 * Math.PI * c.p.Frequenz_Hz * c.t); } },
  { type: 'Step', category: 'Quellen', inputs: 0, outputs: 1, directFeedthrough: false,
    params: [{ name: 'Zeit', default: 1 }, { name: 'Endwert', default: 1, tunable: true }],
    output: c => { c.y[0] = c.t >= c.p.Zeit ? c.p.Endwert : 0; } },
  { type: 'Constant', category: 'Quellen', inputs: 0, outputs: 1, directFeedthrough: false,
    params: [{ name: 'Wert', default: 1, tunable: true }],
    output: c => { c.y[0] = c.p.Wert; } },
  { type: 'Gain', category: 'Mathematik', inputs: 1, outputs: 1, directFeedthrough: true,
    params: [{ name: 'K', default: 2, tunable: true }],
    output: c => { c.y[0] = c.p.K * c.u[0]; } },
  { type: 'Sum', category: 'Mathematik', inputs: 2, outputs: 1, directFeedthrough: true,
    params: [{ name: 'Vorzeichen2', default: -1 }],
    output: c => { c.y[0] = c.u[0] + c.p.Vorzeichen2 * c.u[1]; } },
  { type: 'Product', category: 'Mathematik', inputs: 2, outputs: 1, directFeedthrough: true, params: [],
    output: c => { c.y[0] = c.u[0] * c.u[1]; } },
  { type: 'Integrator', category: 'Kontinuierlich', inputs: 1, outputs: 1, states: 1, directFeedthrough: false,
    params: [{ name: 'Startwert', default: 0 }],
    init: (x, p) => { x[0] = p.Startwert; },
    output: c => { c.y[0] = c.x[0]; },
    derivative: c => { c.dx[0] = c.u[0]; } },
  { type: 'PT1', category: 'Kontinuierlich', inputs: 1, outputs: 1, states: 1, directFeedthrough: false,
    params: [{ name: 'K', default: 1, tunable: true }, { name: 'T', default: 0.5, tunable: true }],
    output: c => { c.y[0] = c.x[0]; },
    derivative: c => { c.dx[0] = (c.p.K * c.u[0] - c.x[0]) / c.p.T; } },
  { type: 'PID', category: 'Kontinuierlich', inputs: 1, outputs: 1, states: 1, directFeedthrough: true,
    params: [{ name: 'Kp', default: 2, tunable: true }, { name: 'Ki', default: 1, tunable: true }],
    output: c => { c.y[0] = c.p.Kp * c.u[0] + c.p.Ki * c.x[0]; },
    derivative: c => { c.dx[0] = c.u[0]; } },
  { type: 'Scope', category: 'Senken', inputs: 2, outputs: 0, directFeedthrough: true, params: [],
    output: () => {} },
];

export const byType = new Map(library.map(b => [b.type, b]));

const listeners: (() => void)[] = [];
export const onLibraryChange = (f: () => void) => listeners.push(f);

/** Ersetzt alle Blöcke mit dem Präfix (z. B. "cs:") durch neue, etwa nach einer C#-Kompilierung. */
export function replaceBlocks(prefix: string, types: BlockType[]) {
  for (let i = library.length - 1; i >= 0; i--) if (library[i].type.startsWith(prefix)) { byType.delete(library[i].type); library.splice(i, 1); }
  for (const t of types) { library.push(t); byType.set(t.type, t); }
  listeners.forEach(f => f());
}
