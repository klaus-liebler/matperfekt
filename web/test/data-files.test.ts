// Dateien aus Skripten: Readmatrix/Readtable lesen die mitgegebenen Projektdateien, Writematrix schreibt über den Host
// in den Projektordner und ist im selben Lauf wieder lesbar.
import { describe, expect, it } from 'vitest';
import { runCSharpScript } from '../src/csharp/dotnet';
import { createScriptHost, type HostIO } from '../src/script/host';
import { findFile, readsFiles, targetPath } from '../src/script/data-files';
import { simulateIn } from '../src/engine/sim-core';
import { dn } from './core';

describe('Dateien finden', () => {
  const files = { 'messung.csv': '', 'daten/messung.csv': '', 'daten/lauf2.txt': '' };
  it('Name mit und ohne Ordner', () => {
    expect(findFile(files, 'daten/lauf2.txt')).toEqual({ path: 'daten/lauf2.txt' });
    expect(findFile(files, 'lauf2.txt')).toEqual({ path: 'daten/lauf2.txt' });
    expect(findFile(files, './messung.csv')).toEqual({ path: 'messung.csv' });
    expect(findFile({ 'a/x.csv': '', 'b/x.csv': '' }, 'x.csv')).toEqual({ error: expect.stringMatching(/nicht eindeutig/) });
    expect(findFile(files, 'fehlt.csv')).toEqual({ error: expect.stringMatching(/gibt es im Projekt nicht. Vorhanden: lauf2.txt, messung.csv/) });
  });
  it('Schreibziel', () => {
    expect(targetPath(files, 'lauf2.txt')).toEqual({ path: 'daten/lauf2.txt' });
    expect(targetPath(files, 'neu/aus.csv')).toEqual({ path: 'neu/aus.csv' });
    expect(targetPath(files, '../aus.csv')).toEqual({ error: expect.stringMatching(/nicht erlaubt/) });
    expect(targetPath(files, 'aus.exe')).toEqual({ error: expect.stringMatching(/Endung/) });
  });
  it('Lesen erkennen', () => {
    expect(readsFiles('var m = Readmatrix("a.csv");')).toBe(true);
    expect(readsFiles('Writematrix(m, "a.csv");')).toBe(false);
    expect(readsFiles('var db = Dbc.Load("fahrzeug");')).toBe(true);
    expect(readsFiles('var log = CanLog.Load("fahrt.log");')).toBe(true);
  });
});

describe('Dateien im Skript', () => {
  async function run(source: string, files: Record<string, string>, canWrite = true) {
    const printed: string[] = [], written: [string, string][] = [];
    const io: HostIO = { simulate: m => simulateIn(dn, m), print: s => printed.push(s), show: () => {}, current: () => ({ blocks: [], lines: [] }) as never,
      files, writeFile: canWrite ? (p, t) => written.push([p, String(t)]) : undefined };
    const r = await runCSharpScript(source, createScriptHost(io).host);
    return { r, printed, written };
  }

  it('lesen, schreiben, im selben Lauf wieder lesen', async () => {
    const files = { 'daten/messung.csv': 't;y\n0;1,5\n1;2,5\n' };
    const { r, printed, written } = await run(`
      var t = Readtable("messung.csv");
      Print(t["y"]);
      Writematrix(t.Data.T, "ergebnis/transponiert.csv");
      Print(Readmatrix("transponiert.csv"));`, files);
    expect(r.success, r.error ?? '').toBe(true);
    expect(printed[0]).toBe('[1.5 2.5]');
    expect(printed.slice(1).map(l => l.trim().split(/\s+/))).toEqual([['0', '1'], ['1.5', '2.5']]);
    expect(written).toEqual([['ergebnis/transponiert.csv', '0,1\n1.5,2.5\n']]);
    expect(files).toHaveProperty(['ergebnis/transponiert.csv']);
  }, 60_000);

  it('CAN: DBC und candump-Mitschnitt aus dem Projekt', async () => {
    const files = {
      'can/fahrzeug.dbc': 'BO_ 256 Motor: 8 Motor\n SG_ Drehzahl : 0|16@1+ (0.25,0) [0|16383.75] "1/min" Anzeige\n',
      'can/fahrt.log': '(10.000) can0 100#A00F\n(10.010) can0 100#401F\n',
    };
    const { r, printed } = await run(`
      var db = Dbc.Load("fahrzeug");
      var s = db.Signals(CanLog.Load("fahrt.log"));
      Print(s["Motor.Drehzahl"].Y);`, files);
    expect(r.success, r.error ?? '').toBe(true);
    expect(printed[0]).toBe('[1000 2000]');
  }, 60_000);

  it('Fehler: Datei fehlt, kein Projekt zum Schreiben', async () => {
    const a = await run('Readmatrix("fehlt.csv");', {});
    expect(a.r.success).toBe(false);
    expect(a.r.error).toMatch(/fehlt.csv.*gibt es im Projekt nicht/);
    const b = await run('Writematrix(new[] { 1.0 }, "x.csv");', {}, false);
    expect(b.r.error).toMatch(/Kein Projektordner offen/);
  }, 60_000);
});
