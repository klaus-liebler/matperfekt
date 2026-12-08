import { describe, expect, it } from 'vitest';
import { fileExists, kindOf, listFiles, nameProblem, readText, renameFile, stem, withExt, writeText } from '../src/project/files';

/** Ordner im Speicher; Groß-/Kleinschreibung egal wie unter Windows. */
class Dir {
  kind = 'directory';
  items = new Map<string, { name: string; h: any }>();
  constructor(public name = '') {}
  private get(name: string) { return this.items.get(name.toLowerCase())?.h; }
  private put(name: string, h: any) { this.items.set(name.toLowerCase(), { name, h }); return h; }
  private missing(): never { throw Object.assign(new Error('fehlt'), { name: 'NotFoundError' }); }
  async *entries() { for (const { name, h } of this.items.values()) yield [name, h]; }
  async getDirectoryHandle(n: string, o?: { create?: boolean }) { return this.get(n) ?? (o?.create ? this.put(n, new Dir(n)) : this.missing()); }
  async getFileHandle(n: string, o?: { create?: boolean }) {
    let text = '';
    return this.get(n) ?? (o?.create ? this.put(n, {
      kind: 'file', getFile: async () => ({ text: async () => text }),
      createWritable: async () => { let buf = ''; return { write: async (s: string | { text(): Promise<string> }) => { buf += typeof s === 'string' ? s : await s.text(); }, close: async () => { text = buf; } }; },
    }) : this.missing());
  }
  async removeEntry(n: string) { if (!this.items.delete(n.toLowerCase())) this.missing(); }
}
const root = () => new Dir() as unknown as FileSystemDirectoryHandle;

describe('Projektdateien', () => {
  it('erkennt die Dateiart an der Endung', () => {
    expect(['a.mpm.json', 'a.cs', 'x/a.blocks.cs', 'a.json', 'a.txt'].map(kindOf)).toEqual(['model', 'script', 'blocks', undefined, undefined]);
    expect(stem('x/Regler.blocks.cs')).toBe('Regler');
    expect(withExt('Regler', 'model')).toBe('Regler.mpm.json');
    expect(withExt('Regler.cs', 'script')).toBe('Regler.cs');
  });

  it('lehnt unbrauchbare Namen ab', () => {
    for (const n of ['', 'a//b', '../a', 'a:b', 'a\\b', 'a.']) expect(nameProblem(n), n).not.toBeNull();
    expect(nameProblem('Ordner/Mein Modell.mpm.json')).toBeNull();
  });

  it('listet alle Dateien rekursiv (auch Berichte, Daten, Bilder), ohne Build- und versteckte Ordner und Dateien', async () => {
    const r = root();
    for (const f of ['b.cs', 'a10.cs', 'a2.cs', 'sub/m.mpm.json', 'bin/x.cs', '.git/y.cs', 'notiz.txt', 'html/01-matrizen.html', 'bilder/a.svg', '.gitignore']) await writeText(r, f, f);
    expect(await listFiles(r)).toEqual({ files: ['a2.cs', 'a10.cs', 'b.cs', 'bilder/a.svg', 'html/01-matrizen.html', 'notiz.txt', 'sub/m.mpm.json'], truncated: false });
  });

  it('benennt um, ohne je eine Datei zu überschreiben oder zu verlieren', async () => {
    const r = root();
    await writeText(r, 'A.cs', 'eins');
    await writeText(r, 'B.cs', 'zwei');
    await renameFile(r, 'A.cs', 'sub/C.cs');
    expect(await readText(r, 'sub/C.cs')).toBe('eins');
    expect(await fileExists(r, 'A.cs')).toBe(false);
    await expect(renameFile(r, 'B.cs', 'sub/C.cs')).rejects.toThrow(/gibt es schon/);
    await expect(renameFile(r, 'B.cs', 'b.cs')).rejects.toThrow(/gibt es schon/);
    expect(await readText(r, 'B.cs')).toBe('zwei');
  });
});
