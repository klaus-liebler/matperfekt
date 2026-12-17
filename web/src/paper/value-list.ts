// Wertliste im LaTeX-Editor (Konzept §10.2, Punkt 2): alle Makros aus werte.tex mit Wert, Quelle, Stand und Verwendung
// im Text. „veraltet“: das liefernde Skript hat sich seit dem Lauf geändert, der den Wert schrieb (Prüfsumme des
// Skripttexts beim Lauf in paper.mppaper.json, runs). Rein, ohne Dateizugriff: test/value-list.test.ts.
import { valueDisplay, type PaperValue } from './paper-link';

/** Stand eines Skripts beim letzten Lauf, der ins Paper schrieb */
export interface ScriptRun { at: number; hash: string }

export type ValueState = 'ok' | 'stale' | 'unknown' | 'missing-script' | 'unlinked';
export interface ValueRow { name: string; display: string; script?: string; at?: number; uses: number; state: ValueState }

/** Prüfsumme eines Skripttexts (FNV-1a, 32 bit, hex); Zeilenenden egal */
export function scriptHash(text: string): string {
  let h = 0x811c9dc5;
  for (const ch of text.replace(/\r\n/g, '\n')) { h ^= ch.codePointAt(0)!; h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

/** Wie oft \Name im Text steht (nicht als Teil eines längeren Namens, nicht in Kommentaren) */
export function usesOf(text: string, name: string): number {
  const re = new RegExp(`\\\\${name}(?![A-Za-z])`, 'g');
  let n = 0;
  for (const line of text.split('\n')) {
    const code = line.replace(/(^|[^\\])%.*$/, '$1');
    n += code.match(re)?.length ?? 0;
  }
  return n;
}

/** Zeilen der Liste. scriptText: aktueller Text je Skript (undefined: Datei fehlt) */
export function valueRows(values: Map<string, PaperValue>, text: string, runs: Record<string, ScriptRun>, scriptText: Map<string, string | undefined>): ValueRow[] {
  return [...values].map(([name, v]) => {
    const run = v.script ? runs[v.script] : undefined;
    let state: ValueState = 'unlinked';
    if (v.script) {
      const now = scriptText.get(v.script);
      state = now === undefined ? 'missing-script' : !run ? 'unknown' : scriptHash(now) !== run.hash ? 'stale' : 'ok';
    }
    return { name, display: valueDisplay(v.tex), script: v.script, at: run?.at, uses: usesOf(text, name), state };
  });
}

export const STATE_LABEL: Record<ValueState, string> = {
  ok: 'aktuell',
  stale: 'veraltet – Skript seit dem Lauf geändert',
  unknown: 'Stand unbekannt (vor der Wertliste geschrieben) – Aktualisieren',
  'missing-script': 'Skript fehlt',
  unlinked: 'ohne Skript (Command Window oder von Hand)',
};
