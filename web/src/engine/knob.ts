// Block "Variable Value": Wertebereich, Slider und Schritte, linear oder logarithmisch.
import type { ParamValue } from './block';

export interface Knob { start: number; min: number; max: number; step: number; log: boolean }

export const knobOf = (p: Record<string, ParamValue>): Knob => {
  const n = (name: string, d: number) => Number(p[name] ?? d);
  return { start: n('Startwert', 1), min: n('Min', 0), max: n('Max', 10), step: n('Schrittweite', 0.1), log: n('Skalierung', 0) === 1 };
};

export function knobProblem(k: Knob): string | undefined {
  if (!(k.min < k.max)) return 'Min muss kleiner als Max sein';
  if (k.log && !(k.min > 0)) return 'Logarithmisch geht nur mit Min größer als 0';
  if (!(k.step > 0)) return 'Die Schrittweite muss größer als 0 sein';
  return undefined;
}

/** In den Bereich holen und Rechenreste wie 0.30000000000000004 abschneiden. */
export const limit = (k: Knob, v: number) => Math.min(k.max, Math.max(k.min, +v.toPrecision(10)));

/** Stellung des Sliders, 0 bis 1 */
export const position = (k: Knob, v: number) => (k.log ? Math.log(v / k.min) / Math.log(k.max / k.min) : (v - k.min) / (k.max - k.min));
export const valueAt = (k: Knob, s: number) => limit(k, +(k.log ? k.min * (k.max / k.min) ** s : k.min + (k.max - k.min) * s).toPrecision(4));

/** Ein Tastendruck. Logarithmisch zählt die Schrittweite in Dekaden. */
export const stepped = (k: Knob, v: number, dir: 1 | -1) => limit(k, k.log ? v * 10 ** (dir * k.step) : v + dir * k.step);

const NAMES: Record<string, string> = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', PageUp: 'Bild ↑', PageDown: 'Bild ↓', ' ': 'Leertaste' };
export const keyName = (key: string) => NAMES[key] ?? key;
