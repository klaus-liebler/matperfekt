// Beispiele im Ordner examples/schwebekörper: Pins und Umrechnungen wie die DFRS-Strecke (praktikum-dfrs-strecke,
// Nachbau von DFRS_Strecke_21b_red.slx), Rechnen ohne Board, Skript-Vorlage „auswertung“ mit Mess- und Beispieldaten.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { exampleModels, EXAMPLES_DIR } from './example-models';
import { runCSharpScript, syncEvaluator } from '../src/csharp/dotnet';
import { createScriptHost, type HostIO } from '../src/script/host';
import { simulateIn } from '../src/engine/sim-core';
import type { Model } from '../src/engine/model';
import { dn } from './core';

const models = exampleModels(), S = 'schwebekörper/';
const dfrs = models[`${S}praktikum-dfrs-strecke.mpm.json`];
const param = (m: Model, id: string, p: string) => m.blocks.find(b => b.id === id)?.params[p];
const byType = (m: Model, type: string) => m.blocks.filter(b => b.type === type);

describe('Schwebekörper-Beispiele (examples/schwebekörper)', () => {
  it('alle Schwebekörper-Modelle liegen im Ordner schwebekörper', () => {
    const here = Object.keys(models).filter(f => f.startsWith(S)).map(f => f.slice(S.length));
    expect(here).toEqual(['handbetrieb.mpm.json', 'kennlinie-klappe.mpm.json', 'kennlinie-luefter.mpm.json', 'kennlinie-schwebekoerper.mpm.json',
      'praktikum-dfrs-strecke.mpm.json', 'schwebekoerper-mega.mpm.json', 'schwebekoerper.mpm.json']);
    expect(Object.keys(models).filter(f => /schwebe|dfrs|kennlinie-(luefter|klappe)|handbetrieb/.test(f) && !f.startsWith(S))).toEqual([]);
  });

  for (const name of ['handbetrieb', 'kennlinie-luefter', 'kennlinie-klappe']) {
    it(`${name}: Pins und Umrechnungen wie die DFRS-Strecke`, () => {
      const m = models[`${S}${name}.mpm.json`];
      expect(m.board).toBe('mega2560');
      // Lüfter D5 mit u in % · 2,55 · 4095/255, Klappe D9 (+ Trimmung), UB800 an A0 · 5/1023 · 13,8 → cm
      expect(byType(m, 'PwmOut').map(b => b.params.Pin)).toEqual([5]);
      expect(byType(m, 'Servo').map(b => b.params.Pin)).toEqual([9]);
      expect(byType(m, 'AnalogIn').map(b => [b.params.Pin, b.params.Max])).toEqual([[54, 1023]]);
      for (const [id, p] of [['u ×2.55', 'K'], ['0…255 → 0…4095', 'K'], ['A0 in V', 'K'], ['y in cm ×13.8', 'K']] as const)
        expect(param(m, id, p), `${name}: ${id}`).toBe(param(dfrs, id, p));
      expect(m.blocks.find(b => b.id === 'Trimmung Klappe')?.params).toEqual(dfrs.blocks.find(b => b.id === 'Trimmung Klappe')?.params);
    });
  }

  it('Kennlinie Klappe: Stellungen 0/30/60° und Lüfter 50 % wie im Praktikum', () => {
    const m = models[`${S}kennlinie-klappe.mpm.json`], k = m.blocks.find(b => b.type === 'CharacteristicSweep')!.params;
    expect([k.u_Start, k.u_Ende, k.Schrittweite]).toEqual([0, 60, 30]);
    expect([param(dfrs, '0°', 'Wert'), param(dfrs, '30°', 'Wert'), param(dfrs, '60°', 'Wert')]).toEqual([0, 30, 60]);
    expect(param(m, 'Lüfter 50 %', 'Wert')).toBe(param(dfrs, 'Step', 'Anfangswert'));
  });

  it('Handbetrieb: läuft bis Stopp, Schieber 0 … 100 % und 0 … 60°, schreibt u, phi, y', async () => {
    const m = models[`${S}handbetrieb.mpm.json`];
    expect(m.untilStop).not.toBe(false);   // Hardware-Läufe enden mit Stopp (Vorgabe)
    expect([param(m, 'Lüfter u in %', 'Min'), param(m, 'Lüfter u in %', 'Max'), param(m, 'Klappe φ in °', 'Max')]).toEqual([0, 100, 60]);
    // Ohne Board: Eingänge liefern den Testwert, gerechnet wird trotzdem
    const r = await simulateIn(dn, { ...m, untilStop: false, stopTime: 1 });
    expect([...r.recorded.keys()]).toEqual(expect.arrayContaining(['To Workspace u', 'To Workspace phi', 'To Workspace y', 'PWM Lüfter D5', 'Servo Klappe D9']));
    expect(r.recorded.get('To Workspace y')!.every(v => v === 0)).toBe(true);   // Testwert 0
    expect(r.recorded.get('PWM Lüfter D5')!.every(v => v === 0)).toBe(true);    // Schieber auf 0 %: Lüfter aus
  }, 60_000);
});

describe('Skript-Vorlage auswertung.cs', () => {
  const source = readFileSync(resolve(EXAMPLES_DIR, `${S}auswertung.cs`), 'utf8');
  const evaluate = syncEvaluator();

  async function run(files: Record<string, string>) {
    const printed: string[] = [];
    const io: HostIO = { simulate: mm => simulateIn(dn, mm), evaluate: await evaluate, print: s => printed.push(s), show: () => {}, current: () => dfrs, models, files, writeFile: () => {} };
    const h = createScriptHost(io);
    const r = await runCSharpScript(source, h.host);
    const errors = r.diagnostics.filter(d => d.severity === 'error').map(d => d.message);
    return { ok: r.success, error: r.error ?? errors.join('; '), printed, figures: h.figures };
  }

  it('ohne Messdaten: simulierte Beispieldaten, drei Diagramme, T_E und T_B', async () => {
    const r = await run({});
    expect(r.ok, r.error).toBe(true);
    expect(r.figures.map(f => f.title)).toEqual(['Verlauf', 'Sprungantwort', 'Kennlinien']);
    expect(r.printed.join('\n')).toMatch(/Keine Messung „messung“.*simulierte Beispieldaten/);
    // Beispielstrecke: zwei gleiche Zeitkonstanten 1,2 s, Totzeit 0,4 s → Wendetangente T_E ≈ 0,4 + 0,28·1,2, T_B ≈ e·1,2
    const m = /T_E = ([\d.]+) s, T_B = ([\d.]+) s/.exec(r.printed.join('\n'))!;
    expect(Number(m[1])).toBeCloseTo(0.4 + 0.282 * 1.2, 0);
    expect(Number(m[2])).toBeCloseTo(Math.E * 1.2, 0);
  }, 120_000);

  it('mit Kennlinien-CSV aus „Kennlinie messen“: Messpunkte statt Beispiel', async () => {
    const csv = 'u;y;Streuung;Wartezeit_s;Richtung;eingeschwungen\n0;40;0.2;3;auf;1\n50;30;0.3;3;auf;1\n100;20;0.4;3;auf;1\n';
    const r = await run({ 'Kennlinie_Lüfter-kennlinie.csv': csv });
    expect(r.ok, r.error).toBe(true);
    expect(r.printed.join('\n')).not.toMatch(/Keine Kennlinie „Kennlinie_Lüfter/);
    expect(r.printed.join('\n')).toMatch(/Keine Kennlinie „Kennlinie_Klappe/);
    expect(r.figures[2].axes[0].title).toBe('Lüfter → Abstand (Klappe 0°)');
  }, 120_000);
});
