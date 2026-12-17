// Beispiele im Ordner examples/schwebekörper: Pins, Umrechnungen und Relais wie DFRS_Strecke_26a.slx (Klaus' aktuelles
// Simulink-Modell), Rechnen ohne Board, Skript-Vorlage „auswertung“ mit Mess- und Beispieldaten.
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
    expect(here).toEqual(['handbetrieb.mpm.json', 'kennlinie-klappe.mpm.json', 'kennlinie-luefter.mpm.json',
      'praktikum-dfrs-strecke.mpm.json', 'regelkreis.mpm.json', 'schwebekoerper-mega.mpm.json', 'schwebekoerper.mpm.json']);
    expect(Object.keys(models).filter(f => /schwebe|dfrs|kennlinie-(luefter|klappe)|handbetrieb/.test(f) && !f.startsWith(S))).toEqual([]);
  });

  it('Regelkreise: Höhe A0 direkt in cm, Maximum 69 cm (y_max, Klaus 9.12.2026; 1023 · 0,0674 = 68,95)', () => {
    for (const name of ['regelkreis', 'schwebekoerper-mega'])
      expect(byType(models[`${S}${name}.mpm.json`], 'AnalogIn').map(b => [b.params.Pin, b.params.Min, b.params.Max])).toEqual([[54, 0, 69]]);
  });

  // Werte aus DFRS_Strecke_26a.slx (Klaus, 9.12.2026; die Datei liegt nicht im Repo):
  //   A0 (0…1023) · 0,0674 → Höhe h in cm; Schieber u 0…100 % (Start 20) · 2,55 → PWM D5; Handschalter 1/0 → Digitaler Ausgang
  //   D4 (Relais Ventilator, Start ein); Schieber φ 0…90° (Start 30) + Kalibrierung 90 → Standard Servo Write D9; Abtastzeit 0,1 s
  const S26A = { cm: 0.0674, pwm: 2.55, uStart: 20, phiMax: 90, phiStart: 30, kalibrierung: 90, step: 0.1 };
  for (const name of ['handbetrieb', 'kennlinie-luefter', 'kennlinie-klappe']) {
    it(`${name}: Pins, Umrechnungen und Relais wie DFRS_Strecke_26a`, () => {
      const m = models[`${S}${name}.mpm.json`];
      expect([m.board, m.step]).toEqual(['mega2560', S26A.step]);
      expect(byType(m, 'PwmOut').map(b => b.params.Pin)).toEqual([5]);
      expect(byType(m, 'DigitalOut').map(b => b.params.Pin)).toEqual([4]);
      expect(byType(m, 'Servo').map(b => [b.params.Pin, b.params.MinPuls, b.params.MaxPuls])).toEqual([[9, 544, 2400]]);
      expect(byType(m, 'AnalogIn').map(b => [b.params.Pin, b.params.Max])).toEqual([[54, 1023]]);
      expect([param(m, 'A0 → cm ×0.0674', 'K'), param(m, 'u ×2.55', 'K'), param(m, '0…255 → 0…4095', 'K')]).toEqual([S26A.cm, S26A.pwm, 16.058824]);
      expect([param(m, 'Kalibrierung Klappe', 'Startwert'), param(m, 'Kalibrierung Klappe', 'Min'), param(m, 'Kalibrierung Klappe', 'Max')]).toEqual([S26A.kalibrierung, 0, 180]);
    });
  }

  it('Ohne Board: Relais D4 ein, Servo bekommt φ + 90°, PWM = u · 2,55 · 4095/255, h = A0 · 0,0674', async () => {
    const m = models[`${S}handbetrieb.mpm.json`];
    expect(m.untilStop).not.toBe(false);   // Hardware-Läufe enden mit Stopp (Vorgabe)
    expect([param(m, 'Ventilatorleistung u in %', 'Startwert'), param(m, 'Ventilatorleistung u in %', 'Max'), param(m, 'Klappenposition φ in °', 'Startwert'), param(m, 'Klappenposition φ in °', 'Max')])
      .toEqual([S26A.uStart, 100, S26A.phiStart, S26A.phiMax]);
    const withA0 = { ...m, untilStop: false, stopTime: 1, blocks: m.blocks.map(b => b.id === 'A0' ? { ...b, params: { ...b.params, Testwert: 2048 } } : b) };
    const r = await simulateIn(dn, withA0), last = (id: string) => r.recorded.get(id)!.at(-1)!;
    expect(last('Relais Ventilator D4')).toBe(1);
    expect(last('Servo Klappe D9')).toBe(S26A.phiStart + S26A.kalibrierung);
    expect(last('PWM Ventilator D5')).toBeCloseTo(S26A.uStart * 2.55 * 4095 / 255, 3);
    expect(last('To Workspace h')).toBeCloseTo(Math.round(2048 / 4095 * 1023) * S26A.cm, 1);   // Testwert 0…4095 → 0…1023
    expect([...r.recorded.keys()]).toEqual(expect.arrayContaining(['To Workspace u', 'To Workspace phi', 'To Workspace h']));
    // Handschalter auf „Aus“: Relais aus
    const off = { ...withA0, blocks: withA0.blocks.map(b => b.id === 'Schalter Ventilator Ein/Aus' ? { ...b, params: { Stellung: 1 } } : b) };
    expect((await simulateIn(dn, off)).recorded.get('Relais Ventilator D4')!.every(v => v === 0)).toBe(true);
  }, 60_000);

  it('Kennlinie Klappe: 0 … 90° in Schritten von 30° bei Ventilator 20 % (Schieberbereich und Startwert in 26a)', () => {
    const m = models[`${S}kennlinie-klappe.mpm.json`], k = m.blocks.find(b => b.type === 'CharacteristicSweep')!.params;
    expect([k.u_Start, k.u_Ende, k.Schrittweite]).toEqual([0, S26A.phiMax, 30]);
    expect(param(m, 'Ventilator 20 %', 'Wert')).toBe(S26A.uStart);
  });

  it('PI-Regler am Mega: Ausgang in % (−100 … +100), Arbeitspunkt dazu, Verstärkung 4095/100 vor dem PWM-Ausgang D5 (Klaus, 9.12.2026)', () => {
    for (const f of ['regelkreis', 'schwebekoerper-mega']) {
      const m = models[`${S}${f}.mpm.json`], pid = byType(m, 'PID')[0], pwm = byType(m, 'PwmOut')[0];
      expect([pid.params.u_min, pid.params.u_max, pid.params.AntiWindup], f).toEqual([-100, 100, 2]);
      const into = (id: string) => m.lines.find(l => l.to.block === id)!.from.block;
      const gain = m.blocks.find(b => b.id === into(pwm.id))!;
      expect([gain.type, gain.params.K, pwm.params.Pin], f).toEqual(['Gain', '4095/100', 5]);
      expect(m.blocks.find(b => b.id === into(gain.id))!.type, f).toBe('Sum');
    }
  });

  it('alle Mega-Modelle im Ordner schalten das Relais D4 ein (sonst läuft der Ventilator nicht)', () => {
    for (const [f, m] of Object.entries(models).filter(([f, m]) => f.startsWith(S) && m.board === 'mega2560'))
      expect(byType(m, 'DigitalOut').map(b => b.params.Pin), f).toEqual([4]);
  });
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
    const r = await run({ 'Kennlinie_Ventilator-kennlinie.csv': csv });
    expect(r.ok, r.error).toBe(true);
    expect(r.printed.join('\n')).not.toMatch(/Keine Kennlinie „Kennlinie_Ventilator/);
    expect(r.printed.join('\n')).toMatch(/Keine Kennlinie „Kennlinie_Klappe/);
    expect(r.figures[2].axes[0].title).toBe('Ventilator → Höhe (Klappe 0°)');
  }, 120_000);
});
