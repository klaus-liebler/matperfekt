// Änderungen von außen (project/watch.ts): neu laden ohne ungespeicherte Änderungen, Konflikt mit ihnen, Lauf abwarten,
// eigenes Schreiben ohne Fehlalarm, neue und gelöschte Dateien.
import { beforeEach, describe, expect, it } from 'vitest';
import { ModelDoc, SchematicDoc, TextDoc, documents } from '../src/project/documents';
import { FileWatcher, type WatchEvent } from '../src/project/watch';
import { docFromText } from '../src/project/editors';
import { modelText, parse, serialize } from '../src/model-io';
import { NEW_SCHEMATIC } from '../src/schematic/samples';
import { exampleModel } from '../src/model-store';
import { schematicText } from '../src/schematic/model';

/** Dateien im Speicher; jede Änderung erhöht die Zeit */
class Disk {
  files = new Map<string, { text: string; t: number }>();
  t = 1;
  put(p: string, text: string) { this.files.set(p, { text, t: ++this.t }); }
  io = {
    list: async () => [...this.files.keys()].sort(),
    stat: async (p: string) => { const f = this.files.get(p); return f ? `${f.text.length}:${f.t}` : undefined; },
    read: async (p: string) => { const f = this.files.get(p); if (!f) throw new Error('fehlt'); return f.text; },
  };
}

let disk: Disk, w: FileWatcher, events: WatchEvent[];
const open = (path: string, text: string) => {
  const kind = path.endsWith('.mpsch') ? 'schematic' : path.endsWith('.mpm.json') ? 'model' : 'script';
  disk.put(path, text);
  const d = docFromText(kind, path.replace(/\..*$/, ''), text);
  d.attach(path, text);
  documents.select(d);
  return d;
};

beforeEach(() => {
  documents.clear();
  disk = new Disk();
  w = new FileWatcher(disk.io);
  events = [];
  w.on(e => events.push(e));
});

describe('Änderungen von außen', () => {
  it('lädt ein Skript ohne ungespeicherte Änderungen neu', async () => {
    const d = open('a.cs', 'Disp(1);') as TextDoc;
    await w.check();
    disk.put('a.cs', 'Disp(2);');
    await w.check();
    expect(d.text).toBe('Disp(2);');
    expect(d.dirty).toBe(false);
    expect(d.synced).toBe('Disp(2);');
    expect(events.map(e => e.type)).toEqual(['reloaded']);
  });

  it('eigenes Speichern ist kein Fehlalarm, auch wenn die Prüfung dazwischen läuft', async () => {
    const d = open('a.cs', 'x') as TextDoc;
    await w.check();
    d.text = 'y';
    await w.wrote(['a.cs'], false);
    disk.put('a.cs', 'y');
    await w.check(); // während des Schreibens: gesperrt
    await w.wrote(['a.cs'], true);
    d.attach('a.cs', 'y'); d.mark(true);
    await w.check();
    expect(events).toEqual([]);
    disk.put('a.cs', 'y'); // nur berührt (gleicher Inhalt)
    await w.check();
    expect(events).toEqual([]);
  });

  it('mit ungespeicherten Änderungen: Konflikt; Meine Fassung behalten oder Neu laden', async () => {
    const d = open('a.cs', 'alt') as TextDoc;
    await w.check();
    d.text = 'meins';
    disk.put('a.cs', 'von außen');
    await w.check();
    expect(d.text).toBe('meins');
    const c = w.conflictOf(d)!;
    expect(c.disk).toBe('von außen');
    expect(c.mine()).toBe('meins');
    w.resolve('a.cs', 'keep');
    expect(d.synced).toBe('von außen'); // Speichern überschreibt ohne Rückfrage
    expect(w.conflicts.size).toBe(0);
    disk.put('a.cs', 'noch einmal');
    await w.check();
    w.resolve('a.cs', 'reload');
    expect(d.text).toBe('noch einmal');
    expect(d.dirty).toBe(false);
  });

  it('Vergleich: Ergebnis übernehmen bleibt ungespeichert, außer es gleicht der Datei', async () => {
    for (const [text, dirty] of [['zusammen', true], ['Datei', false]] as const) {
      const d = open(`${text}.cs`, 'alt') as TextDoc;
      await w.check();
      d.text = 'meins';
      disk.put(`${text}.cs`, 'Datei');
      await w.check();
      w.merge(`${text}.cs`, text);
      expect([d.text, d.dirty, d.synced, w.conflicts.size]).toEqual([text, dirty, 'Datei', 0]);
    }
  });

  it('Vergleich: unlesbares Modell wirft, der Konflikt bleibt', async () => {
    const text = serialize({ name: 'm', model: exampleModel(), csharp: '' }), d = open('m.mpm.json', text) as ModelDoc;
    await w.check();
    d.history.push(modelText({ ...d.model, stopTime: 77 }));
    disk.put('m.mpm.json', text.replace(/"stopTime": [0-9.]+/, '"stopTime": 55'));
    await w.check();
    expect(w.conflicts.size).toBe(1);
    expect(() => w.merge('m.mpm.json', '{ kaputt')).toThrow();
    expect([w.conflicts.size, d.model.stopTime]).toEqual([1, 77]);
  });

  it('Modell: neu laden als ein Schritt im Verlauf (Rückgängig holt den alten Stand)', async () => {
    const d = open('m.mpm.json', serialize({ name: 'm', model: { ...exampleModel(), blocks: [], lines: [] }, csharp: '' })) as ModelDoc;
    await w.check();
    const before = d.history.state;
    disk.put('m.mpm.json', serialize({ name: 'm', model: exampleModel(), csharp: '' }));
    await w.check();
    expect(d.history.state).toBe(modelText(parse(disk.files.get('m.mpm.json')!.text).model));
    expect(d.dirty).toBe(false);
    expect(d.history.undo()).toBe(before);
  });

  it('Modell während eines Laufs: erst danach', async () => {
    const d = open('m.mpm.json', serialize({ name: 'm', model: { ...exampleModel(), blocks: [], lines: [] }, csharp: '' })) as ModelDoc;
    let running = true;
    w.busy = x => (x === d && running ? 'Simulation läuft' : undefined);
    await w.check();
    disk.put('m.mpm.json', serialize({ name: 'm', model: exampleModel(), csharp: '' }));
    await w.check();
    expect(events.map(e => e.type)).toEqual(['deferred']);
    expect(d.model.blocks).toHaveLength(0);
    running = false;
    await w.check();
    expect(events.map(e => e.type)).toEqual(['deferred', 'reloaded']);
    expect(d.model.blocks.length).toBeGreaterThan(0);
  });

  it('Schaltplan als Schritt im Verlauf', async () => {
    const d = open('s.mpsch', schematicText(NEW_SCHEMATIC)) as SchematicDoc;
    await w.check();
    const s2 = { ...NEW_SCHEMATIC, parts: [{ kind: 'R', name: 'R1', value: '1k', x: 48, y: 48 }] } as never;
    disk.put('s.mpsch', schematicText(s2));
    await w.check();
    expect(d.schematic.parts.map(p => p.name)).toEqual(['R1']);
    expect(d.history.canUndo).toBe(true);
  });

  it('meldet neue und gelöschte Dateien; Neu laden liest auch ohne Änderung', async () => {
    const d = open('a.cs', 'a') as TextDoc;
    disk.put('bild.png', 'x');
    await w.check();
    disk.put('neu.png', 'y');
    disk.files.delete('bild.png');
    await w.check();
    expect(events).toEqual([{ type: 'files', added: ['neu.png'], removed: ['bild.png'] }]);
    d.text = 'kaputt';
    await w.reloadNow(d);
    expect(d.text).toBe('a');
    expect(d.dirty).toBe(false);
  });
});
