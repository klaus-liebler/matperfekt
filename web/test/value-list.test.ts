// Wertliste im LaTeX-Editor (paper/value-list.ts): Stand je Wert, Verwendung im Text, Prüfsumme der Skripte
import { describe, expect, it } from 'vitest';
import { parseValues } from '../src/paper/paper-link';
import { scriptHash, usesOf, valueRows } from '../src/paper/value-list';

const werte = parseValues([
  '\\newcommand{\\Kp}{1{,}8} % regler.cs',
  '\\newcommand{\\Tn}{2{,}5\\,\\textnormal{s}} % regler.cs',
  '\\newcommand{\\Ts}{0{,}01} % alt.cs',
  '\\newcommand{\\Tsoll}{3}',
  '\\newcommand{\\Gs}{x} % weg.cs',
].join('\n'));
const text = 'Mit $K_p = \\Kp$ und \\Kp{} sowie \\Tsoll{} (nicht \\Tsollwert). % \\Tn im Kommentar\n';

describe('Wertliste', () => {
  it('Prüfsumme: Zeilenenden egal, Inhalt nicht', () => {
    expect(scriptHash('a\r\nb')).toBe(scriptHash('a\nb'));
    expect(scriptHash('Kp = 1.8;')).not.toBe(scriptHash('Kp = 1.9;'));
  });
  it('Verwendung im Text ohne Kommentare und längere Namen', () => {
    expect(usesOf(text, 'Kp')).toBe(2);
    expect(usesOf(text, 'Tsoll')).toBe(1);
    expect(usesOf(text, 'Tn')).toBe(0);
    expect(usesOf('50\\% von \\Kp', 'Kp')).toBe(1);
  });
  it('aktuell, veraltet, unbekannt, Skript fehlt, ohne Skript', () => {
    const regler = 'Paper.Value("Kp", 1.8);';
    const rows = valueRows(werte, text, { 'regler.cs': { at: 1, hash: scriptHash(regler) }, 'alt.cs': { at: 1, hash: scriptHash('vorher') } },
      new Map([['regler.cs', regler], ['alt.cs', 'nachher'], ['weg.cs', undefined]]));
    expect(Object.fromEntries(rows.map(r => [r.name, r.state]))).toEqual({ Kp: 'ok', Tn: 'ok', Ts: 'stale', Tsoll: 'unlinked', Gs: 'missing-script' });
    expect(rows.find(r => r.name === 'Tn')!.display).toBe('2,5 s');
    const unknown = valueRows(werte, text, {}, new Map([['regler.cs', regler]]));
    expect(unknown.find(r => r.name === 'Kp')!.state).toBe('unknown');
  });
});
