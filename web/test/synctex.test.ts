// SyncTeX-Leser (paper/synctex.ts) an einer echten pdflatex-Ausgabe (--synctex=-1, Pfade gekürzt):
// test/fixtures/synctex-beispiel.tex, Seite 1 Zeilen 3–6, \newpage, Seite 2 Zeilen 8–9.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { forwardSync, inverseSync, parseSyncTex } from '../src/paper/synctex';

const text = readFileSync(new URL('./fixtures/synctex-beispiel.synctex', import.meta.url), 'utf8');
const s = parseSyncTex(text, 'paper.tex');

describe('SyncTeX', () => {
  it('liest nur die Hauptdatei, Koordinaten in bp', () => {
    expect(s.records.length).toBeGreaterThan(20);
    expect(new Set(s.records.map(r => r.page))).toEqual(new Set([1, 2]));
    // linker Rand des Satzspiegels von article: 1 in + oddsidemargin ≈ 134 bp
    const left = Math.min(...s.records.filter(r => r.line === 3).map(r => r.x));
    expect(left).toBeGreaterThan(120);
    expect(left).toBeLessThan(140);
    expect(parseSyncTex(text, 'anders.tex').records).toEqual([]);
  });
  it('Zeile → Seite und Höhe; Leerzeile nimmt die nächste', () => {
    expect(forwardSync(s, 2)).toEqual(forwardSync(s, 3));
    expect(forwardSync(s, 3)?.page).toBe(1);
    expect(forwardSync(s, 6)?.page).toBe(1);
    expect(forwardSync(s, 9)?.page).toBe(2);
    expect(forwardSync(s, 6)!.y).toBeGreaterThan(forwardSync(s, 3)!.y);
  });
  it('Punkt im PDF → Zeile, auch hin und zurück', () => {
    for (const line of [3, 4, 6, 8, 9]) {
      const p = forwardSync(s, line)!;
      expect(inverseSync(s, p.page, p.x + 5, p.y + 4), `Zeile ${line}`).toBe(line);
    }
    // weit rechts neben der Überschrift auf Seite 2: trotzdem die Überschrift, nicht der Text darunter
    const h = forwardSync(s, 8)!;
    expect(inverseSync(s, 2, 400, h.y + 4)).toBe(8);
    expect(inverseSync(s, 3, 100, 100)).toBeUndefined();
  });
});
