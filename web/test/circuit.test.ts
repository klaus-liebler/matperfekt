// Schaltungsansicht (workspaces/circuit-app.ts): das erzeugte Skript, Fehlerzeilen und die Beispielschaltungen
// (circuit/samples.ts) laufen wie nach „Simulieren“ über Spice(...) der Skript-API.
import { describe, expect, it } from 'vitest';
import { runCSharpScript } from '../src/csharp/dotnet';
import { createScriptHost, type HostIO } from '../src/script/host';
import { CIRCUIT_EXAMPLES, NEW_CIRCUIT } from '../src/circuit/samples';
import { circuitErrors, circuitScript } from '../src/circuit/script';
import { readsFiles } from '../src/script/data-files';
import { kindOf, stem } from '../src/project/files';
import './core'; // .NET im Node-Test laden (wie doc-examples.test.ts)

async function simulate(text: string, files: Record<string, string> = {}, file?: string) {
  const printed: string[] = [];
  const io: HostIO = {
    simulate: () => { throw new Error('nicht gebraucht'); }, linearize: () => { throw new Error('nicht gebraucht'); },
    print: s => printed.push(s), show: () => {}, current: () => ({ blocks: [], lines: [] }) as never, ui: () => {},
    files, writeFile: () => {}, models: {},
  };
  const { host, figures } = createScriptHost(io);
  const r = await runCSharpScript(circuitScript(text, file), host);
  return { r, printed, figures };
}

describe('Schaltung: Skript zur Netzliste', () => {
  it('Rohtext mit genug Anführungszeichen, Datei für .include', () => {
    const s = circuitScript('T\n* "zitiert" und """drei"""\nR1 1 0 1k\n.op\n.end\n', 'a/b.cir', 'PSpice');
    expect(s).toContain('""""\nT\n');
    expect(s).toContain('.end\n""""\n, "PSpice", "a/b.cir");');
    expect(readsFiles(s)).toBe(true); // Projektdateien gehen mit (.include)
  });

  it('Fehlerzeilen aus der Meldung', () => {
    expect(circuitErrors('Spice: Fehler in der Netzliste\n  Zeile 5: Unbekanntes Bauteil\n  Zeile 7: x')).toEqual([{ line: 5, message: 'Unbekanntes Bauteil' }, { line: 7, message: 'x' }]);
    expect(circuitErrors('anderer Fehler')).toEqual([]);
  });

  it('Dateiart Schaltung: .cir, .net, .sp, .spice', () => {
    expect(['a.cir', 'b/c.NET', 'd.sp', 'e.spice'].map(kindOf)).toEqual(['circuit', 'circuit', 'circuit', 'circuit']);
    expect(kindOf('x.lib')).toBeUndefined();
    expect(stem('b/verstaerker.net')).toBe('verstaerker');
  });
});

describe('Schaltung: Beispiele rechnen', () => {
  for (const ex of [{ name: 'Neu', text: NEW_CIRCUIT }, ...CIRCUIT_EXAMPLES]) {
    it(ex.name, async () => {
      const { r, printed } = await simulate(ex.text);
      expect(r.success, r.error ?? undefined).toBe(true);
      expect(printed.join('\n')).toMatch(/V\(/);
    }, 120_000);
  }

  it('RC-Tiefpass: t63 = τ = 1 ms', async () => {
    const { r, printed } = await simulate(CIRCUIT_EXAMPLES[0].text);
    expect(r.success, r.error ?? undefined).toBe(true);
    const t63 = Number(/t63 = ([\d.e+-]+)/.exec(printed.join('\n'))![1]);
    expect(t63).toBeCloseTo(1e-3, 5);
  }, 120_000);

  it('Gleichrichter: Welligkeit wie Näherung I·T/C', async () => {
    const { r, printed } = await simulate(CIRCUIT_EXAMPLES[1].text);
    expect(r.success, r.error ?? undefined).toBe(true);
    const ripple = Number(/ripple = ([\d.e+-]+)/.exec(printed.join('\n'))![1]);
    // Spitze ≈ 10 V − 0,7 V, Laststrom ≈ 9 mA, entladen über fast 20 ms: ΔU ≈ 9 mA · 20 ms / 100 µF ≈ 1,8 V
    expect(ripple).toBeGreaterThan(1.2);
    expect(ripple).toBeLessThan(2.0);
  }, 120_000);

  it('Fehler der Netzliste mit Zeile', async () => {
    const { r } = await simulate('Titel\nV1 1 0 1\nR1 1 0 1k\n.tran 1u 1m\nQ7 1 2\n.end\n');
    expect(r.success).toBe(false);
    expect(circuitErrors(r.error ?? '').map(e => e.line)).toContain(5);
  }, 120_000);

  it('.include aus dem Projekt, relativ zur Netzliste', async () => {
    const files = { 'schaltungen/last.inc': '.subckt LAST p\nR1 p 0 4k\n.ends LAST\n' };
    const { r, printed } = await simulate('Teiler\n.include last.inc\nV1 a 0 10\nR1 a b 1k\nX1 b LAST\n.op\n.end\n', files, 'schaltungen/teiler.cir');
    expect(r.success, r.error ?? undefined).toBe(true);
    expect(printed.join('\n')).toContain('V(b) = 8');
  }, 120_000);

  it('Diagramme: Zeitverlauf, Betrag und Phase', async () => {
    const { r, figures } = await simulate(CIRCUIT_EXAMPLES[0].text);
    expect(r.success, r.error ?? undefined).toBe(true);
    expect(figures).toHaveLength(1);
    expect(figures[0].axes).toHaveLength(3);
  }, 120_000);
});
