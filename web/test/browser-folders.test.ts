// Firefox und Safari ohne Ordnerzugriff (Klaus, 9.12.2026): Arbeitsordner im Browser-Speicher (OPFS), Übernahme des alten
// Ordners „projekt“, Kopieren mit Binärdaten, Export als ZIP (eigener Schreiber ohne Kompression).
import { crc32 as zlibCrc } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { BASE, canPickFolders, copyTree, folderNameProblem, listWorkFolders, migrateLegacy, removeWorkFolder, workFolder, workFolderExists } from '../src/project/browser-folders';
import { listFiles, readFile, readText, writeData, writeText } from '../src/project/files';
import { crc32, zipStore } from '../src/project/zip';

/** OPFS im Speicher: Ordner mit Dateien als Blob (Text und Binär), removeEntry mit recursive */
class Dir {
  kind = 'directory' as const;
  items = new Map<string, any>();
  constructor(public name = '') {}
  private missing(): never { throw Object.assign(new Error('fehlt'), { name: 'NotFoundError' }); }
  async *entries() { for (const [n, h] of this.items) yield [n, h]; }
  async getDirectoryHandle(n: string, o?: { create?: boolean }) {
    const h = this.items.get(n);
    if (h?.kind === 'directory') return h;
    if (h || !o?.create) this.missing();
    const d = new Dir(n); this.items.set(n, d); return d;
  }
  async getFileHandle(n: string, o?: { create?: boolean }) {
    const h = this.items.get(n);
    if (h?.kind === 'file') return h;
    if (h || !o?.create) this.missing();
    let blob = new Blob([]);
    const f = { kind: 'file', name: n, getFile: async () => new File([blob], n),
      createWritable: async () => { const parts: BlobPart[] = []; return { write: async (d: BlobPart) => { parts.push(d); }, close: async () => { blob = new Blob(parts); } }; } };
    this.items.set(n, f); return f;
  }
  async removeEntry(n: string, o?: { recursive?: boolean }) {
    const h = this.items.get(n);
    if (!h) this.missing();
    if (h.kind === 'directory' && h.items.size && !o?.recursive) throw new Error('nicht leer');
    this.items.delete(n);
  }
}
const opfs = () => new Dir() as unknown as FileSystemDirectoryHandle;

/** Mini-Leser für ZIP ohne Kompression: Einträge aus dem zentralen Verzeichnis, Daten aus den lokalen Kopfdaten */
function unzip(z: Uint8Array) {
  const v = new DataView(z.buffer, z.byteOffset, z.byteLength), end = z.length - 22;
  expect(v.getUint32(end, true)).toBe(0x06054b50);
  const n = v.getUint16(end + 10, true), out: { path: string; data: Uint8Array; crc: number; flags: number }[] = [];
  let at = v.getUint32(end + 16, true);
  for (let i = 0; i < n; i++) {
    expect(v.getUint32(at, true)).toBe(0x02014b50);
    const crc = v.getUint32(at + 16, true), size = v.getUint32(at + 24, true), nl = v.getUint16(at + 28, true), off = v.getUint32(at + 42, true);
    const path = new TextDecoder().decode(z.subarray(at + 46, at + 46 + nl));
    expect(v.getUint32(off, true)).toBe(0x04034b50);
    expect(v.getUint16(off + 8, true)).toBe(0);   // stored
    const ln = v.getUint16(off + 26, true), start = off + 30 + ln;
    out.push({ path, data: z.subarray(start, start + size), crc, flags: v.getUint16(off + 6, true) });
    at += 46 + nl;
  }
  return out;
}

describe('Arbeitsordner im Browser-Speicher (ohne showDirectoryPicker)', () => {
  it('erkennt den Ordnerzugriff an der Funktion, nicht am Browsernamen', () => {
    expect(canPickFolders({ showDirectoryPicker: () => undefined })).toBe(true);
    expect(canPickFolders({})).toBe(false);
  });

  it('Namen: leer, verbotene Zeichen, Punkt am Anfang und doppelte (ohne Groß/klein) werden abgelehnt', () => {
    expect(folderNameProblem('Versuch 1')).toBeNull();
    expect(folderNameProblem('  ')).toMatch(/Namen/);
    expect(folderNameProblem('a/b')).toMatch(/Ohne/);
    expect(folderNameProblem('.git')).toMatch(/Punkt/);
    expect(folderNameProblem('beispiele', ['Beispiele'])).toMatch(/gibt es schon/);
  });

  it('anlegen, auflisten (sortiert), Dateien schreiben und lesen, löschen', async () => {
    const root = opfs();
    expect(await listWorkFolders(root)).toEqual([]);
    await writeText(await workFolder(root, 'Versuch 10', true), 'a.cs', 'x');
    await writeText(await workFolder(root, 'Versuch 2', true), 'm/b.mpm.json', '{}');
    expect(await listWorkFolders(root)).toEqual(['Versuch 2', 'Versuch 10']);
    expect(await readText(await workFolder(root, 'Versuch 2'), 'm/b.mpm.json')).toBe('{}');
    await removeWorkFolder(root, 'Versuch 10');
    expect([await workFolderExists(root, 'Versuch 10'), await listWorkFolders(root)]).toEqual([false, ['Versuch 2']]);
    expect([...(root as unknown as Dir).items.keys()]).toEqual([BASE]);
  });

  it('alter Ordner „projekt“ wird einmalig zum Arbeitsordner „Projekt“ (auch Binärdateien), leerer verschwindet', async () => {
    const root = opfs(), old = await root.getDirectoryHandle('projekt', { create: true }), png = new Uint8Array([137, 80, 78, 71, 0, 255]);
    await writeText(old, 'regler.mpm.json', '{"a":1}');
    await writeData(old, 'bilder/x.png', new Blob([png]));
    await migrateLegacy(root);
    const p = await workFolder(root, 'Projekt');
    expect((await listFiles(p)).files).toEqual(['bilder/x.png', 'regler.mpm.json']);
    expect(new Uint8Array(await (await readFile(p, 'bilder/x.png')).arrayBuffer())).toEqual(png);
    await expect(root.getDirectoryHandle('projekt')).rejects.toThrow();
    const root2 = opfs();
    await root2.getDirectoryHandle('projekt', { create: true });
    await migrateLegacy(root2);
    expect([...(root2 as unknown as Dir).items.keys()]).toEqual([]);
  });

  it('copyTree kopiert alle Dateien mit Unterordnern', async () => {
    const root = opfs(), a = await workFolder(root, 'A', true), b = await workFolder(root, 'B', true);
    await writeText(a, 'x/y/z.cs', 'z'); await writeText(a, 'w.cs', 'w');
    expect(await copyTree(a, b)).toBe(2);
    expect((await listFiles(b)).files).toEqual(['w.cs', 'x/y/z.cs']);
  });
});

describe('ZIP-Export (ohne Kompression)', () => {
  it('CRC-32 wie zlib und der Prüfwert von „123456789“', () => {
    const enc = new TextEncoder();
    expect(crc32(enc.encode('123456789'))).toBe(0xcbf43926);
    for (const s of ['', 'a', 'MatPerfekt – Schwebekörper ÄÖÜß'.repeat(50)]) expect(crc32(enc.encode(s))).toBe(zlibCrc(Buffer.from(s)));
  });

  it('Einträge mit UTF-8-Namen (Bit 11), Unterordnern und Binärdaten kommen unverändert zurück', () => {
    const enc = new TextEncoder(), bin = new Uint8Array(300).map((_, i) => i & 255);
    const z = zipStore([{ path: 'schwebekörper/regelkreis.mpm.json', data: enc.encode('{"x":1}') }, { path: 'bild.png', data: bin }, { path: 'leer.txt', data: new Uint8Array() }]);
    const e = unzip(z);
    expect(e.map(x => x.path)).toEqual(['schwebekörper/regelkreis.mpm.json', 'bild.png', 'leer.txt']);
    expect(new TextDecoder().decode(e[0].data)).toBe('{"x":1}');
    expect(e[1].data).toEqual(bin);
    expect(e.every(x => x.flags === 0x0800 && x.crc === zlibCrc(Buffer.from(x.data)))).toBe(true);
  });
});
