// Eigene Ribbon-Symbole (src/workspaces/ribbon-icons.ts): Jeder Befehl mit withIcon hat ein Symbol, und ein fehlendes
// Symbol wirft keinen Fehler mehr (das ließ die Seite beim Rendern ohne Meldung hängen, 17.12.2026).
import { describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { RIBBON_ICONS, withIcon } from '../src/workspaces/ribbon-icons';

const SRC = join(import.meta.dirname, '../src');
const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith('.ts') ? [join(dir, e.name)] : []);

describe('Ribbon-Symbole', () => {
  it('fehlendes Symbol: kein Fehler, eine Warnung, Tooltip wie gewohnt', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const c = () => withIcon({ id: 'x', label: 'Gibt es nicht', icon: 'info', title: 'Test', run: () => {} });
    expect(c).not.toThrow();
    expect(c().title).toBe('Gibt es nicht: Test');
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
  it('alle festen Beschriftungen mit withIcon haben ein eigenes Symbol', () => {
    const missing: string[] = [];
    for (const f of files(SRC)) for (const m of readFileSync(f, 'utf8').matchAll(/withIcon\(\{[^}]*?label: '([^'$]+)'/g)) if (!RIBBON_ICONS[m[1]]) missing.push(`${m[1]} (${f.slice(SRC.length + 1)})`);
    expect(missing).toEqual([]);
  });
});
