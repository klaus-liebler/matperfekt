// Tastenkürzel: nie Strg+Alt+<druckbares Zeichen>. Unter Windows ist Strg+Alt dasselbe wie AltGr; auf deutschen Tastaturen
// tippt AltGr+M „µ“, AltGr+Q „@“, AltGr+E „€“, AltGr+7…0 „{ [ ] }“ – das Kürzel überfährt dann das Zeichen oder umgekehrt
// (Klaus, 17.12.2026: Strg+Alt+M für Kommentare fügte „µ“ ein). Pfeiltasten, F-Tasten usw. mit Strg+Alt sind erlaubt.
// Durchsucht alle Quellen unter src/ nach den Schreibweisen, mit denen die App Kürzel registriert.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(__dirname, '../src');
const files = (d: string): string[] => readdirSync(d).flatMap(f => { const p = join(d, f); return statSync(p).isDirectory() ? files(p) : /\.(ts|js)$/.test(f) ? [p] : []; });

/** Druckbares Zeichen als Taste: Buchstabe, Ziffer, Satzzeichen (ProseMirror-Namen und Monaco-KeyCodes) */
const PRINTABLE_PM = /['"`](?:[A-Za-z]+-)*(?:Mod|Ctrl)-(?:[A-Za-z]+-)*Alt-(?:[A-Za-z]+-)*([^-'"`\s]|-)['"`]|['"`](?:[A-Za-z]+-)*Alt-(?:[A-Za-z]+-)*(?:Mod|Ctrl)-(?:[A-Za-z]+-)*([^-'"`\s])['"`]/;
const MONACO = /KeyMod\.(?:CtrlCmd|WinCtrl)|\bK\.(?:CtrlCmd|WinCtrl)/;
const MONACO_ALT = /KeyMod\.Alt|\bK\.Alt\b/;
const MONACO_CHAR = /\b(?:KeyCode|C)\.(?:Key[A-Z]|Digit\d|Semicolon|Equal|Comma|Minus|Period|Slash|Backquote|BracketLeft|Backslash|BracketRight|Quote|IntlBackslash|Numpad\d)\b/;
/** Tooltip- und Dialogtexte: „Strg+Alt+M“ */
const TEXT = /(?:Strg|Ctrl)\s*\+\s*Alt\s*\+\s*(?:Umschalt\s*\+\s*|Shift\s*\+\s*)?([A-Za-z0-9ÄÖÜäöü.,;:#+\-<>/\\'`´^°!"§$%&()=?{}[\]~|@€µ])(?![A-Za-z])/;
/** Eigene keydown-Abfragen: ctrlKey und altKey zusammen mit einer Zeichentaste */
const KEYDOWN = /ctrlKey\s*&&\s*[^;\n]*\baltKey\b(?!\s*\))[^;\n]*\b(?:key|code)\s*===\s*['"](?:Key[A-Z]|Digit\d|[^'"]{1})['"]/;

describe('Tastenkürzel ohne AltGr-Konflikt', () => {
  it('kein Kürzel und kein Hinweis auf Strg+Alt+<Zeichen> in src/', () => {
    const bad: string[] = [];
    for (const f of files(SRC)) {
      const lines = readFileSync(f, 'utf8').split('\n');
      lines.forEach((l, i) => {
        const where = `${relative(SRC, f)}:${i + 1}`;
        if (/^\s*\/\//.test(l) && !TEXT.test(l)) return; // reine Kommentare nur auf die Schreibweise „Strg+Alt+X“ prüfen
        if (PRINTABLE_PM.test(l)) bad.push(`${where} ProseMirror ${l.trim()}`);
        if (MONACO.test(l) && MONACO_ALT.test(l) && MONACO_CHAR.test(l)) bad.push(`${where} Monaco ${l.trim()}`);
        if (TEXT.test(l) && !/Nie Strg\+Alt\+Zeichen|nie Strg\+Alt/i.test(l)) bad.push(`${where} Text ${l.trim()}`);
        if (KEYDOWN.test(l) && !/!\s*(?:\w+\.)?altKey/.test(l)) bad.push(`${where} keydown ${l.trim()}`);
      });
    }
    expect(bad).toEqual([]);
  });
  it('die Muster greifen', () => {
    expect(PRINTABLE_PM.test(`'Mod-Alt-m': x`)).toBe(true);
    expect(PRINTABLE_PM.test(`'Shift-Mod-Alt-7': x`)).toBe(true);
    expect(PRINTABLE_PM.test(`'Mod-Alt-ArrowRight': x`)).toBe(false);
    expect(PRINTABLE_PM.test(`'Mod-Shift-x': x`)).toBe(false);
    const m = 'keybindings: [K.CtrlCmd | K.Alt | C.KeyJ]';
    expect(MONACO.test(m) && MONACO_ALT.test(m) && MONACO_CHAR.test(m)).toBe(true);
    const ok = 'keybindings: [K.CtrlCmd | K.Alt | C.RightArrow]';
    expect(MONACO.test(ok) && MONACO_ALT.test(ok) && MONACO_CHAR.test(ok)).toBe(false);
    expect(TEXT.test('Kommentar (Strg+Alt+M)')).toBe(true);
    expect(TEXT.test('Strg+Alt+Pfeil rechts')).toBe(false);
    expect(KEYDOWN.test(`if (e.ctrlKey && e.altKey && e.key === 'm')`)).toBe(true);
    expect(KEYDOWN.test(`if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key === 's')`)).toBe(false);
  });
});
