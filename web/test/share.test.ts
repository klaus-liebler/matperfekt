// Teilen per Link ohne Server: Hin- und Rückweg über das URL-Fragment, Umlaute, Größengrenze, kaputte Links.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MAX_LINK, shareLink, sharedFrom } from '../src/project/share';

const APP = 'https://example.org/matperfekt/index.html?x=1';

describe('Teilen per Link', () => {
  it('Skript mit Umlauten hin und zurück, Inhalt nur im Fragment', async () => {
    const text = '// Füllstand über der Zeit: h(t), ΔT = 0,5 s\nvar höhe = 3.0; Print($"ä ö ü ß € {höhe}");\n';
    const link = await shareLink({ kind: 'script', name: 'Füllstand', text }, APP + '#alt');
    expect(link.startsWith(APP + '#/teilen?d=')).toBe(true);
    expect(link).toMatch(/^[^#]*#\/teilen\?d=[A-Za-z0-9_-]+$/); // base64url, kein Teil vor # trägt Daten
    const url = new URL(link);
    expect(await sharedFrom(url.hash)).toEqual({ kind: 'script', name: 'Füllstand', text });
  });

  it('Modell (JSON) komprimiert deutlich', async () => {
    const text = readFileSync(resolve(import.meta.dirname, '../../examples/modelle/tank.mpm.json'), 'utf8');
    const link = await shareLink({ kind: 'model', name: 'tank', text }, APP);
    expect(link.length).toBeLessThan(text.length);
    expect((await sharedFrom(new URL(link).hash))?.text).toBe(text);
  });

  it('zu große Inhalte: verständliche Meldung statt Link', async () => {
    let seed = 1;
    const noise = Array.from({ length: 40_000 }, () => ((seed = (seed * 16807) % 2147483647) % 36).toString(36)).join('');
    await expect(shareLink({ kind: 'script', name: 'groß', text: noise }, APP)).rejects.toThrow(/höchstens 32 KB.*Datei selbst weitergeben/);
    expect(MAX_LINK).toBe(32_000);
  });

  it('ohne Teilen-Fragment nichts, abgeschnittene Links mit Hinweis', async () => {
    expect(await sharedFrom('')).toBeUndefined();
    expect(await sharedFrom('#versuch-3')).toBeUndefined();
    const link = await shareLink({ kind: 'script', name: 'a', text: 'Print(1);'.repeat(50) }, APP);
    const hash = new URL(link).hash;
    await expect(sharedFrom(hash.slice(0, hash.length - 8))).rejects.toThrow(/abgeschnitten/);
  });
});
