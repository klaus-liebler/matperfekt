// Teilbreiten (Abschnitte) eines Anbaugeräts am Task Controller: Zustände lesen, Sollwerte zusammensetzen.
// Je DDI stehen 16 Abschnitte mit 2 Bit, Abschnitt 1 in den untersten. DDI und Werte nach AgIsoStack++ (MIT), eigener Code.
import type { Ddop, DdopObject } from '../hw/diag/ddop';

/** Abschnittssteuerung: 0 Hand, 1 Automatik (das Gerät folgt den Sollwerten des Task Controllers) */
export const DDI_AUTO = 160;
const ACTUAL = 161, SETPOINT = 290, WIDTH = 67, BLOCKS = 16;
export const SECTION_STATES = ['aus', 'an', 'Fehler', 'nicht vorhanden'] as const;
const NONE = 3;

export interface Section { /** ab 1 */ nr: number; name: string; /** Breite in mm */ width?: number; /** Index in SECTION_STATES; undefined: noch nicht gelesen */ state?: number }
export interface Boom { element: number; name: string; /** undefined: noch nicht gelesen oder nicht vorgesehen */ auto?: boolean; autoSettable: boolean; switchable: boolean; sections: Section[] }

const within = (d: number, from: number) => d >= from && d < from + BLOCKS;
export const isSectionSetpoint = (ddi: number) => within(ddi, SETPOINT);
export const isSectionDdi = (ddi: number) => ddi === DDI_AUTO || within(ddi, ACTUAL) || within(ddi, SETPOINT);
export const sectionAt = (raw: number, i: number) => raw >>> 2 * (i & 15) & 3;
/** 16 Zustände als Rohwert (int32); fehlende Abschnitte sind „nicht vorhanden“ */
export const packSections = (states: ArrayLike<number>, block = 0) => Array.from({ length: 16 }, (_, i) => states[block * 16 + i] ?? NONE).reduce((r, s, i) => r | s << 2 * i, 0);

/** Gestänge mit Abschnitten: jedes Element, das Zustände oder Sollwerte von Abschnitten führt */
export function booms(pool: Ddop, values: ReadonlyMap<string, number>): Boom[] {
  type Det = Extract<DdopObject, { kind: 'DET' }>;
  const inside = (e: Det, id: number) => {
    for (let at: DdopObject | undefined = e, k = 0; at?.kind === 'DET' && k < 16; at = pool.objects.get(at.parent), k++) if (at.parent === id) return true;
    return false;
  };
  return pool.elements.flatMap(e => {
    const v = pool.values(e), has = (from: number) => v.filter(x => x.kind === 'DPD' && within(x.ddi, from));
    const actual = has(ACTUAL), set = has(SETPOINT).filter(x => x.kind === 'DPD' && x.properties & 2);
    if (!actual.length && !set.length) return [];
    const parts = pool.elements.filter(x => x.type === 4 && inside(x, e.id));
    const states: (number | undefined)[] = [];
    for (const a of actual) { const raw = values.get(`${e.element}|${a.ddi}`); for (let i = 0; i < 16; i++) states[(a.ddi - ACTUAL) * 16 + i] = raw === undefined ? undefined : sectionAt(raw, i); }
    // Ohne eigene Elemente zählt, was das Gerät als vorhanden meldet
    let count = parts.length;
    if (!count) states.forEach((s, i) => { if (s !== undefined && s !== NONE) count = i + 1; });
    const auto = v.find(x => x.ddi === DDI_AUTO), on = values.get(`${e.element}|${DDI_AUTO}`);
    return [{
      element: e.element, name: e.name, auto: auto && on !== undefined ? on === 1 : undefined, autoSettable: auto?.kind === 'DPD' && !!(auto.properties & 2),
      switchable: count > 0 && Array.from({ length: Math.ceil(count / 16) }, (_, b) => b).every(b => set.some(x => x.ddi === SETPOINT + b)),
      sections: Array.from({ length: count }, (_, i) => {
        const p = parts[i], w = p && pool.values(p).find(x => x.ddi === WIDTH);
        return { nr: i + 1, name: p?.name || `Abschnitt ${i + 1}`, width: w?.kind === 'DPT' ? w.value : w && values.get(`${p.element}|${WIDTH}`), state: states[i] };
      }),
    }];
  });
}

/** Sollwerte für das ganze Gestänge: gewählte Abschnitte neu, alle anderen wie bisher (Geräte deuten „keine Änderung“ verschieden) */
export function sectionSetpoints(boom: Boom, before: readonly number[] | undefined, nrs: readonly number[], on: boolean) {
  const states = boom.sections.map((s, i) => nrs.includes(s.nr) ? Number(on) : before?.[i] ?? (s.state === 0 || s.state === 1 ? s.state : NONE));
  return { states, words: Array.from({ length: Math.ceil(states.length / 16) }, (_, b) => ({ ddi: SETPOINT + b, raw: packSections(states, b) })) };
}
