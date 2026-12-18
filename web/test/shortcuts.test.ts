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

/** Strg+Umschalt+<Taste>, die Edge oder Chrome selbst belegen (Profil, Inkognito, Tab/Fenster, Lesezeichen, Entwicklertools,
 *  Tab duplizieren, Browserdaten löschen; support.microsoft.com „Keyboard shortcuts in Microsoft Edge“, support.google.com/chrome/answer/157179) */
const BROWSER = 'MNTWQBOIJCK';
const BROWSER_PM = new RegExp(`['"\`](?:Shift-Mod|Mod-Shift|Shift-Ctrl|Ctrl-Shift)-(?:[${BROWSER}${BROWSER.toLowerCase()}]|Delete)['"\`]`);
const BROWSER_MONACO = new RegExp(`(?:KeyMod|\\bK)\\.CtrlCmd\\s*\\|\\s*(?:KeyMod|K)\\.Shift\\s*\\|\\s*(?:KeyCode|C)\\.(?:Key[${BROWSER}]|Delete)\\b|(?:KeyMod|\\bK)\\.Shift\\s*\\|\\s*(?:KeyMod|K)\\.CtrlCmd\\s*\\|\\s*(?:KeyCode|C)\\.(?:Key[${BROWSER}]|Delete)\\b`);
const BROWSER_TEXT = new RegExp(`(?:Strg|Ctrl)\\s*\\+\\s*(?:Umschalt|Shift)\\s*\\+\\s*(?:[${BROWSER}]|Entf|Del)(?![A-Za-zäöü])`);

/** Kürzel einer Datei (ein Kontext: eine Keymap bzw. ein Monaco-Editor): ProseMirror 'Mod-Shift-x', Monaco K.CtrlCmd | K.Shift | C.KeyX */
function bindings(src: string): string[] {
  const out: string[] = [];
  for (const m of src.matchAll(/^\s*'((?:(?:Mod|Shift|Alt|Ctrl|Cmd)-)+[^'\s]+)'\s*:/gm)) out.push(m[1].split('-').map(x => x.toLowerCase()).sort().join('+'));
  for (const m of src.matchAll(/keybindings:\s*\[([^\]]+)\]/g)) for (const b of m[1].split(',')) out.push(b.split('|').map(x => x.trim().replace(/^(?:KeyMod|K|KeyCode|C)\./, '').replace(/^Key(?=[A-Z]$)/, '').toLowerCase().replace('ctrlcmd', 'mod')).sort().join('+'));
  return out;
}

describe('keine doppelten Kürzel im selben Kontext', () => {
  it('jede Datei vergibt jedes Kürzel höchstens einmal', () => {
    const dup: string[] = [];
    for (const f of files(SRC)) {
      const seen = new Set<string>();
      for (const b of bindings(readFileSync(f, 'utf8'))) { if (seen.has(b)) dup.push(`${relative(SRC, f)}: ${b}`); seen.add(b); }
    }
    expect(dup).toEqual([]);
  });
  it('erkennt Kürzel', () => {
    expect(bindings(`  'Mod-Shift-x': () => 1,\n  'Shift-Mod-x': () => 2,`)).toEqual(['mod+shift+x', 'mod+shift+x']);
    expect(bindings('keybindings: [K.CtrlCmd | K.Shift | C.KeyX]')).toEqual(['mod+shift+x']);
  });
});

describe('Tastenkürzel ohne Browser-Kürzel', () => {
  it('kein Strg+Umschalt+M/N/T/W/Q/B/O/I/J/C/K/Entf in src/', () => {
    const bad: string[] = [];
    for (const f of files(SRC)) readFileSync(f, 'utf8').split('\n').forEach((l, i) => {
      if (BROWSER_PM.test(l) || BROWSER_MONACO.test(l) || BROWSER_TEXT.test(l)) bad.push(`${relative(SRC, f)}:${i + 1} ${l.trim()}`);
    });
    expect(bad).toEqual([]);
  });
  it('die Muster greifen', () => {
    expect(BROWSER_PM.test(`'Mod-Shift-m': x`)).toBe(true);
    expect(BROWSER_PM.test(`'Shift-Mod-k': x`)).toBe(true);
    expect(BROWSER_PM.test(`'Mod-Shift-x': x`)).toBe(false);
    expect(BROWSER_MONACO.test('keybindings: [K.CtrlCmd | K.Shift | C.KeyM]')).toBe(true);
    expect(BROWSER_MONACO.test('keybindings: [K.CtrlCmd | K.Shift | C.Digit4]')).toBe(false);
    expect(BROWSER_MONACO.test('keybindings: [K.CtrlCmd | K.Shift | C.KeyE]')).toBe(false);
    expect(BROWSER_TEXT.test('Formel (Strg+Umschalt+M)')).toBe(true);
    expect(BROWSER_TEXT.test('Strg+Umschalt+Entf')).toBe(true);
    expect(BROWSER_TEXT.test('Strg+Umschalt+X')).toBe(false);
  });
});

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
