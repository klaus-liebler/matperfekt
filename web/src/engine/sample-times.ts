// Abtastzeiten der Blöcke (wie Simulinks „Sample Time Colors“): kontinuierlich, diskret mit Ts, konstant oder gemischt.
// Blöcke ohne eigene Abtastzeit erben sie von ihren Eingängen. Gerechnet wird auf dem aufgelösten Modell (ohne Submodelle).
import type { ParamValue } from './block';
import type { Model } from './model';

export type Rate = { kind: 'continuous' } | { kind: 'discrete'; ts: number } | { kind: 'constant' } | { kind: 'hybrid' };

/** Parameter mit der eigenen Abtastzeit */
const OWN: Record<string, string> = { UnitDelay: 'Abtastzeit', ZOH: 'Abtastzeit', DiscreteIntegrator: 'Abtastzeit', DiscretePID: 'Abtastzeit', DiscreteTransferFcn: 'Abtastzeit', DiscreteStateSpace: 'Abtastzeit', RecursiveArx: 'Abtastzeit', KalmanFilter: 'Abtastzeit', Mpc: 'Abtastzeit', RateTransition: 'Abtastzeit', Noise: 'Abtastzeit', AdcSampling: 'Abtastintervall' };
/** Zeitabhängige Quellen und Blöcke mit kontinuierlichen Zuständen */
const CONTINUOUS = new Set(['Sine', 'Step', 'Ramp', 'Pulse', 'Clock', 'FromWorkspace', 'Integrator', 'IntegratorLimited', 'PT1', 'PT1T2', 'PT2', 'DT1', 'TransferFcn',
  'TransportDelay', 'PTn', 'PID', 'PIDT1', 'RateLimiter', 'ActuatorRate', 'ActuatorMotor', 'ZeroPole', 'StateSpace', 'RepeatingSequence', 'SignalEditor', 'PwmGenerator', 'Derivative',
  'LeadLag', 'Allpass', 'AsymPT1', 'IndustrialPID', 'Monoflop', 'TON', 'TOF', 'TP', 'Statistics']);
const CONSTANT = new Set(['Constant', 'VariableValue', 'Toggle']);
/** Eingänge vom Gerät: einmal je Grundschritt gemessen */
const SAMPLED = new Set(['AnalogIn', 'DigitalIn', 'EncoderIn', 'PulseIn']);

const key = (r: Rate) => (r.kind === 'discrete' ? `d${r.ts}` : r.kind);

/** Abtastzeit eines Blocks, der von mehreren Eingängen erbt */
export function combine(rates: Rate[]): Rate {
  const live = rates.filter(r => r.kind !== 'constant');
  if (!live.length) return { kind: 'constant' };
  const kinds = new Set(live.map(key));
  return kinds.size === 1 ? live[0] : { kind: 'hybrid' };
}

/** Abtastzeit je Block (Schlüssel wie im aufgelösten Modell) */
export function sampleTimes(m: Model, params: (id: string) => Record<string, ParamValue> = id => m.blocks.find(b => b.id === id)!.params): Map<string, Rate> {
  const rates = new Map<string, Rate>(), open: string[] = [];
  for (const b of m.blocks) {
    const own = OWN[b.type], ts = own ? Number(params(b.id)[own]) : NaN;
    if (own && ts > 0) rates.set(b.id, { kind: 'discrete', ts });
    else if (own || CONTINUOUS.has(b.type)) rates.set(b.id, { kind: 'continuous' });
    else if (CONSTANT.has(b.type)) rates.set(b.id, { kind: 'constant' });
    else if (SAMPLED.has(b.type)) rates.set(b.id, { kind: 'discrete', ts: m.step });
    else open.push(b.id);
  }
  const inputs = new Map(open.map(id => [id, m.lines.filter(l => l.to.block === id).map(l => l.from.block)]));
  // Erben, bis sich nichts mehr ändert; in Schleifen zählen nur die bekannten Eingänge
  for (let pass = 0; pass < 2; pass++) {
    for (let changed = true; changed;) {
      changed = false;
      for (const id of open) {
        if (rates.has(id)) continue;
        const from = inputs.get(id)!, known = from.filter(f => rates.has(f));
        if (pass === 0 && known.length < from.length) continue;
        if (pass === 1 && !known.length && from.length) continue;
        rates.set(id, from.length ? combine(known.map(f => rates.get(f)!)) : { kind: 'constant' });
        changed = true;
      }
    }
  }
  for (const id of open) if (!rates.has(id)) rates.set(id, { kind: 'continuous' });
  // Eigene C#-Blöcke ohne Eingänge rechnen über der Zeit
  for (const b of m.blocks) if (b.type.startsWith('cs:') && !inputs.get(b.id)?.length) rates.set(b.id, { kind: 'continuous' });
  return rates;
}

export interface RateLegend { cls: string; text: string }

/** CSS-Klassen und Legende: D1 ist die schnellste diskrete Abtastzeit (rot), dann grün, blau, … wie in Simulink */
export function rateColors(all: Iterable<Rate>) {
  const rates = [...all]; // ein Iterator ginge nur einmal
  const ts = [...new Set([...rates].flatMap(r => (r.kind === 'discrete' ? [r.ts] : [])))].sort((a, b) => a - b);
  const cls = (r: Rate) => (r.kind === 'discrete' ? `st-d${Math.min(ts.indexOf(r.ts), 5) + 1}` : `st-${r.kind}`);
  const used = new Set([...rates].map(r => r.kind));
  const legend: RateLegend[] = [
    ...(used.has('continuous') ? [{ cls: 'st-continuous', text: 'kontinuierlich' }] : []),
    ...ts.map((t, i) => ({ cls: `st-d${Math.min(i, 5) + 1}`, text: `D${i + 1}: ${+t.toPrecision(6)} s` })),
    ...(used.has('constant') ? [{ cls: 'st-constant', text: 'konstant' }] : []),
    ...(used.has('hybrid') ? [{ cls: 'st-hybrid', text: 'gemischt' }] : []),
  ];
  return { cls, legend };
}
