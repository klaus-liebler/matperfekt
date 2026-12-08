// Prüfungen am Modell, die keinen Fehler auslösen, aber Studierenden helfen (wie in BORIS).
import { inputsOf, resolve } from './block';
import { byType } from './library';
import type { Diagram } from './model';

/** Diese Blöcke dürfen freie Eingänge haben: Scopes zeigen nur, was angeschlossen ist; Gelenke ohne Antrieb laufen frei */
const OPEN_OK = new Set(['Scope', 'MbRevolute', 'MbPrismatic']);  // Gelenk ohne Antrieb: frei

/** Eingänge ohne Leitung. Sie rechnen mit 0, was meist ein Versehen ist (etwa die vergessene Rückführung). */
export function openInputs(d: Diagram): { block: string; port: number }[] {
  const out: { block: string; port: number }[] = [];
  for (const b of d.blocks) {
    const bt = byType.get(b.type);
    if (!bt || OPEN_OK.has(b.type)) continue;
    let n = 0;
    try { n = inputsOf(bt, resolve(bt, b.params, b.ports)); } catch { continue; }
    // physikalische Anschlüsse dürfen frei bleiben (kein Fluss), nur Signaleingänge rechnen offen mit 0
    if (bt.physical) n -= bt.physical.left.length;
    for (let port = 0; port < n; port++)
      if (!d.lines.some(l => l.to.block === b.id && l.to.port === port)) out.push({ block: b.id, port });
  }
  return out;
}

/** Meldung für die Liste: "Summe: Eingang 2 ist nicht verbunden" (Ports ab 1 gezählt) */
export const openInputText = (o: { block: string; port: number }) => `${o.block}: Eingang ${o.port + 1} ist nicht verbunden und rechnet mit 0`;
