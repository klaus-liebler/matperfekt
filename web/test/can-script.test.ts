// C#-Skripte an der CAN-Messung (can/script-link.ts und Api/CanBus.cs zusammen) und das Format ASC (can/asc.ts)
import { describe, expect, it } from 'vitest';
import { ascText } from '../src/can/asc';
import { parseMeasurement } from '../src/can/measurement';
import { runCSharpScript } from '../src/csharp/dotnet';
import { createScriptHost, type HostIO } from '../src/script/host';
import { measurement, runCanScript, startCanScript } from './can-script-run';

const ok = (r: { error?: string }) => expect(r.error).toBeUndefined();
const frames = (r: Awaited<ReturnType<typeof runCanScript>>) => r.s.hub.ring.toArray().filter(f => f.tx);

describe('Can', () => {
  it('Senden, Empfangen, DBC, zyklisch, Warten', async () => {
    const r = await runCanScript(`
var a = Can.Bus("can0"); var b = Can.Bus("can1");
var got = 0;
b.OnReceive(0x321, f => { got++; b.Send(0x322, f.Data[0]); });
a.OnReceive(0x322, f => Print($"zurück {f}"));
a.OnReceive("Motor", s => Print($"{s["Drehzahl"]} {s["Temperatur"]}"));
a.Send(0x321, 0xAB);
b.Send(a.Databases[0].Encode("Motor", new { Drehzahl = 1000, Temperatur = 20 }));
await Can.Wait(60);
Print(await Can.Signal("Motor.Drehzahl"));
var n = 0;
var h = a.Every(10, () => { n++; a.Send(0x100, (byte)n); });
await Can.Wait(200);
h.Stop();
var m = n;
await Can.Wait(50);
Print($"{n == m} {n >= 5} {got}");
foreach (var x in a.Databases[0].Messages) Print(x.Name);
await Can.Stop();`);
    ok(r);
    expect(r.printed).toEqual(expect.arrayContaining(['zurück 322#AB', '1000 20', '1000', 'True True 1', 'Motor']));
    expect(r.s.running).toBe(false);
  }, 60_000);

  it('startet die Messung, speichert den Mitschnitt, CanLog liest ihn', async () => {
    const files: Record<string, string> = {};
    const r = await runCanScript(`
Print(Can.Running);
await Can.Start();
Print(Can.Running);
Can.Bus().Send(new CanFrame(0x123, 1, 2, 3));
Can.Bus().Send(new CanFrame(0x18DA00F1, 4));
await Can.Wait(20);
var t = await Can.Trace();
Print(t.Count(f => f.Sent && f.Channel == "can0"));
await Can.SaveTrace("x.asc");
await Can.SaveTrace("x.log");
try { await Can.SaveTrace("../x.log"); } catch (InvalidOperationException e) { Print(e.Message); }`, { running: false, files, change: m => { m.steuergeraete = []; delete m.canopen; } });
    ok(r);
    expect(r.printed).toEqual(['False', 'True', '2', 'Can.SaveTrace: Dateiname mit .asc oder .log, im Projektordner']);
    const out: string[] = [], io: HostIO = { simulate: () => { throw new Error(); }, show: () => {}, current: () => { throw new Error(); }, print: s => out.push(s), files };
    const x = await runCSharpScript('foreach (var n in new[] { "x.asc", "x.log" }) Print(string.Join(" ", CanLog.Load(n).Select(f => $"{f.Channel}:{f}:{f.Sent}")));', createScriptHost(io).host);
    expect(x.error).toBeNull();
    expect(out).toEqual(['1:123#010203:True 2:123#010203:False 1:18DA00F1#04:True 2:18DA00F1#04:False', 'can0:123#010203:False can1:123#010203:False can0:18DA00F1#04:False can1:18DA00F1#04:False']);
  }, 60_000);

  it('Stopp der Messung beendet das Skript ohne Fehler', async () => {
    const r = await startCanScript('Can.Every(10, () => { });\nawait Can.Wait(60000);\nPrint("nie");');
    expect(r.link.active).toBe(true);
    setTimeout(() => r.s.stopMeasurement(), 50);
    await r.finished;
    expect([r.stopped, r.error, r.printed]).toEqual([true, 'Messung gestoppt', []]);
    r.close();
  }, 60_000);

  it('Fehler im Rückruf beendet das Skript mit Zeile', async () => {
    const r = await runCanScript('var a = new int[1];\nCan.Every(10, () => {\n  Print(a[2]);\n});');
    expect(r.error).toContain('IndexOutOfRange');
    expect(r.link.active).toBe(false);
  }, 60_000);

  it('viele Botschaften gehen gebündelt ohne Verlust ans Skript', async () => {
    const r = await runCanScript('var n = 0;\nCan.Bus("can1").OnReceive(0x200, f => n++);\nfor (var i = 0; i < 5000; i++) Can.Bus("can0").Send(0x200, 1);\nwhile (n < 5000) await Can.Wait(20);\nPrint(n);\nawait Can.Stop();', { change: m => { m.steuergeraete = []; delete m.canopen; } });
    ok(r);
    expect(r.printed).toEqual(['5000']);
  }, 60_000);

  it('hört der Kanal nur mit, sendet auch CANopen nicht', async () => {
    const r = await runCanScript('await CanOpen.Connect("can0").Node(0x20).Sdo.Read(0x1000);', { change: m => { m.kanaele[0].nurMithoeren = true; } });
    expect(r.error).toMatch(/hört nur mit/);
    expect(frames(r).filter(f => f.ch === 'can0')).toEqual([]);
  }, 60_000);
});

describe('Protokolle', () => {
  it('CANopen: SDO, NMT, PDO, EDS', async () => {
    const r = await runCanScript(`
var net = CanOpen.Connect("can0", allowWrite: true); var fcu = net.Node(0x20);
Print((await net.Nodes())[0]);
Print(Convert.ToHexString((await fcu.Sdo.Read(0x1018, 1)).Bytes));
net.OnHeartbeat(s => Print(s));
var pdos = 0; net.OnPdo(p => pdos++);
await fcu.Nmt(Nmt.Start);
await fcu.Sdo.Write(0x1017, 0, 200);
double hb = await fcu.Sdo.Read(0x1017);
Print(hb);
await Can.Wait(600);
Print(pdos > 0);
var eds = await Eds.Load("FCU");
Print(eds[0x1017]);
try { await fcu.Sdo.Read(0x5FFF); } catch (InvalidOperationException e) { Print(e.Message); }
await Can.Stop();`, { confirm: true });
    ok(r);
    expect(r.asked).toEqual(['NMT senden? NMT Start (Operational) an Knoten 32 auf can0. (aus dem Skript)', expect.stringMatching(/^Per SDO schreiben\? 1017h:00h .+ = 200 an Knoten 32 auf can0/)]);
    expect(r.printed[0]).toBe('Knoten 32: Pre-Operational');
    expect(r.printed).toContain('200');
    expect(r.printed).toContain('Knoten 32: Operational');
    expect(r.printed).toContain('True');
    expect(r.printed.at(-2)).toMatch(/^1017h:00h /);
    expect(r.printed.at(-1)).toMatch(/5FFF/);
  }, 60_000);

  it('CANopen schreiben: nur mit allowWrite und Bestätigung', async () => {
    const write = ['await n.Nmt(Nmt.Stop);', 'await n.Sdo.Write(0x1017, 0, 200);', 'await CanOpen.Connect("can0", ERLAUBT).Sync();'], sent = (r: Awaited<ReturnType<typeof runCanScript>>) => frames(r).filter(f => [0, 0x80, 0x620].includes(f.id));
    for (const w of write) {
      const run = (allow: boolean) => runCanScript(`var n = CanOpen.Connect("can0", ${allow}).Node(0x20);\n${w.replace('ERLAUBT', String(allow))}`, { confirm: false });
      const a = await run(false), b = await run(true);
      expect(a.error).toContain('allowWrite: true'); expect(a.asked).toEqual([]); expect(sent(a)).toEqual([]);
      expect(b.error).toContain('abgelehnt'); expect(b.asked).toHaveLength(1); expect(sent(b)).toEqual([]);
    }
  }, 60_000);

  it('CANopen: SDO fragt je Objekt und Skriptlauf einmal', async () => {
    const ramp = `
var n = CanOpen.Connect("can0", allowWrite: true).Node(0x20);
for (var v = 100; v <= 500; v += 100) await n.Sdo.Write(0x1017, 0, v);
double hb = await n.Sdo.Read(0x1017); Print(hb);`;
    const r = await startCanScript(`${ramp}\nawait n.Sdo.Write(0x1400, 2, 254);\nawait n.Sdo.Write(0x1400, 2, 255);\nawait n.Sdo.Write(0x1401, 2, 254);`, { confirm: true });
    await r.finished;
    ok(r);
    expect(r.printed).toEqual(['500']);
    expect(r.asked.map(q => /schreiben\? (\w+h:\w+h)/.exec(q)![1])).toEqual(['1017h:00h', '1400h:02h', '1401h:02h']);
    expect(r.asked[0]).toContain('= 100 an Knoten 32');
    expect(r.logs.filter(l => l.includes('1017h:00h') && l.includes('geschrieben'))).toHaveLength(5);
    // Danach, an derselben Verbindung (Befehl im Command Window): neue Rückfrage
    r.link.handle([{ op: 'co-write', id: 9001, ch: 'can0', node: 0x20, index: 0x1017, sub: 0, value: 700, allowWrite: true }]);
    await new Promise(res => setTimeout(res, 50));
    expect(r.asked).toHaveLength(4);
    r.close();
  }, 60_000);

  it('CANopen: eine offene Rückfrage je Objekt, eine Ablehnung gilt nicht für später', async () => {
    const both = await runCanScript('var n = CanOpen.Connect("can0", true).Node(0x20);\nvar a = n.Sdo.Write(0x1017, 0, 100); var b = n.Sdo.Write(0x1017, 0, 200);\nawait a; await b;', { confirm: true });
    ok(both); expect(both.asked).toHaveLength(1);
    const no = await runCanScript('var n = CanOpen.Connect("can0", true).Node(0x20);\nfor (var i = 0; i < 2; i++) try { await n.Sdo.Write(0x1017, 0, 100); } catch (InvalidOperationException e) { Print(e.Message); }', { confirm: false });
    expect(no.asked).toHaveLength(2); expect(no.printed).toHaveLength(2);
    expect(frames(no).filter(f => f.id === 0x620)).toEqual([]);
  }, 60_000);

  const uds = (allow: boolean, tx = '0x710, 0x77A') => `var k = Uds.Connect("can0", ${tx}, allowWrite: ${allow});\nPrint(Convert.ToHexString(await k.Read(0x0600)));\nawait k.Write(0x0600, [0x12, 0x00, 0x40]);\nPrint(Convert.ToHexString(await k.Read(0x0600)));`;
  it('OBD-2 und UDS: lesen', async () => {
    const r = await runCanScript(`
var auto = await Obd.Connect();
Print(auto.Vin.Length); Print(auto.Ecus.Length);
var v = await auto.Read("Motordrehzahl"); Print(v.Unit); double w = await auto.Read(0x0C); Print(w > 0);
foreach (var d in await auto.Dtcs()) Print(d.Code);
var bild = (await auto.FreezeFrames())[0]; Print(bild["Motordrehzahl"]); Print(bild.Code);
foreach (var m in await auto.MonitorTests()) if (!m.Passed) Print(m);
var log = await auto.Log(["Motordrehzahl"], 0.3);
Print(log["Motordrehzahl"].T.Length > 2);
Print(await Uds.Connect("can0", 0x710, 0x77A).ReadText(0xF197));
foreach (var d in await Uds.Connect("can0", 0x710, 0x77A).Dtcs()) Print(d.Code);
try { await auto.ClearDtcs(); } catch (InvalidOperationException e) { Print(e.Message); }
try { await Obd.Connect("can1"); } catch (InvalidOperationException e) { Print(e.Message); }`);
    ok(r);
    expect(r.printed.slice(0, 4)).toEqual(['17', '1', '1/min', 'True']);
    expect(r.printed).toEqual(expect.arrayContaining(['KOMFORT VIRTUELL', 'B1000-11', '2400', 'Fehlzündungen Zylinder 1, Fehlzündungen, letzte oder laufende Fahrt: 37 (0 … 20) Zählwerte, außerhalb', 'Änderungen am Gerät brauchen allowWrite: true beim Verbinden']));
    expect(r.printed.at(-1)).toMatch(/arbeitet in dieser Messung an can0/);
    expect(r.asked).toEqual([]);
  }, 60_000);
  it('UDS schreiben: nur mit allowWrite und Bestätigung, mit altem und neuem Wert', async () => {
    const no = await runCanScript(uds(false), { confirm: true });
    expect([no.error, no.asked]).toEqual([expect.stringContaining('allowWrite: true'), []]);
    const refused = await runCanScript(uds(true), { confirm: false });
    expect(refused.error).toContain('abgelehnt, nichts gesendet');
    expect(frames(refused).some(f => f.data[1] === 0x2e)).toBe(false);
    const yes = await runCanScript(uds(true), { confirm: true });
    ok(yes);
    expect(yes.printed).toEqual(['120840', '120040']);
    expect(yes.asked[0]).toContain('Alt: 12 08 40, neu: 12 00 40');
  }, 60_000);
  it('UDS schreiben: Sicherheitssteuergerät, unbekanntes Gerät und fehlende Vorlage sind gesperrt, ohne eine Rückfrage', async () => {
    const write = (tx: string) => `await Uds.Connect("can0", ${tx}, allowWrite: true).Write(0xF187, [1]);`;
    const a = await runCanScript(write('0x715, 0x77F'), { confirm: true }), b = await runCanScript(write('0x714, 0x77E'), { confirm: true });
    const c = await runCanScript(write('0x710, 0x77A'), { confirm: true, change: m => { m.obd!.vorlage = ''; } });
    expect(a.error).toMatch(/Airbag: gesperrt/); expect(b.error).toMatch(/gesperrt/); expect(c.error).toMatch(/Fahrzeugvorlage/);
    for (const r of [a, b, c]) { expect(r.asked).toEqual([]); expect(frames(r).some(f => f.data[1] === 0x10 || f.data[1] === 0x2e)).toBe(false); }
  }, 60_000);

  it('ISOBUS: Teilnehmer, Fehler, Task Controller, Sollwert nach Rückfrage', async () => {
    const r = await runCanScript(`
var bus = await Isobus.Join(allowWrite: true);
var spritze = (await bus.Members()).First(m => !m.Self);
Print($"{spritze.Address:X2}");
Print((await spritze.ActiveFaults()).Length > 0);
await bus.StartTaskController();
for (var i = 0; i < 50 && (await bus.Devices()).Length == 0; i++) await Can.Wait(100);
var g = (await bus.Devices())[0];
Print(g.Values.Length > 0);
var n = 0; bus.OnValue(v => n++);
await Can.Wait(1500);
Print(n > 0);
var s = g.Values.First(v => v.Settable);
await g.SetValue(s.Element, s.Ddi, s.Value);
await g.Booms[0].SetAuto(true);
await g.Booms[0].Switch(false, 1, 2);
Print((await bus.Devices())[0].Booms[0]);
await Can.Stop();`, { confirm: true });
    ok(r);
    expect(r.printed).toEqual(['80', 'True', 'True', 'True', 'Gestänge (Automatik): 1 aus, 2 aus, 3 an, 4 an, 5 an, 6 an']);
    expect(r.asked).toHaveLength(3);
    expect(r.asked[0]).toContain('Sollwert senden?');
    expect(r.asked[2]).toContain('Abschnitt 1: an → aus, Abschnitt 2: an → aus');
  }, 60_000);

  const terminal = (write: boolean, rest: string) => `
var bus = await Isobus.Join(allowWrite: ${write});
await bus.StartTerminal();
while ((await bus.Screens()).Length == 0) await Can.Wait(100);
await Can.Wait(300);
var S = async () => (await bus.Screens())[0];
${rest}
await Can.Stop();`;
  it('ISOBUS: Virtual Terminal lesen und bedienen, eine Rückfrage je Bedienelement', async () => {
    const r = await runCanScript(terminal(true, `
Print((await S()).Text.Contains("Sollmenge 200,0 l/ha"));
for (var i = 0; i < 3; i++) await (await S())["Menge +10"].Press();
await Can.Wait(100);
var z = (await S()).Controls.First(c => c.Kind == "Zahl");
Print(z.Value);
await z.Enter(120.5); await Can.Wait(100);
Print((await S())[z.Id].Text);
await (await S())["Teil- breiten"].Press(); await Can.Wait(100);
var s = await S();
await s.Controls.First(c => c.Kind == "Text").Enter("Nordfeld");
await s.Controls.First(c => c.Kind == "Liste").Enter(1);
await Can.Wait(100);
Print(string.Join("|", (await S()).Controls.Where(c => c.Kind is "Text" or "Liste").Select(c => c.Text)));`), { confirm: true });
    ok(r);
    expect(r.printed).toEqual(['True', '230', '120,5', 'ISO 03 blau|Nordfeld']);
    expect(r.asked).toHaveLength(5);
    expect(r.asked[0]).toContain('Taste 5001 „Menge +10“');
    expect(r.asked[1]).toContain('auf 120,5 an 80h');
  }, 60_000);
  it('ISOBUS: Virtual Terminal ohne allowWrite oder nach einer Ablehnung bedient nichts', async () => {
    const press = 'await (await S())["Menge +10"].Press();';
    const a = await runCanScript(terminal(false, press), { confirm: true }), b = await runCanScript(terminal(true, press), { confirm: false });
    expect(a.error).toMatch(/allowWrite/); expect(a.asked).toEqual([]);
    expect(b.error).toMatch(/abgelehnt, nichts gesendet/);
    for (const r of [a, b]) expect(frames(r).some(f => (f.id! >>> 16 & 255) === 0xe6 && f.data[0] === 0)).toBe(false);
  }, 60_000);
});

describe('ASC und Autostart', () => {
  it('schreibt klassisch, FD, RTR, Fehler', () => {
    const f = { t: 5, id: 0x123, ext: false, data: Uint8Array.of(1, 0xab), ch: 'a' };
    const lines = ascText([f, { ...f, t: 5.5, id: 0x18da00f1, ext: true, tx: true, ch: 'b' }, { ...f, t: 6, rtr: true, data: new Uint8Array() }, { ...f, t: 7, fd: true, brs: true, data: new Uint8Array(12) }, { ...f, t: 8, err: true }], ['a', 'b'], new Date(2026, 11, 12, 9, 8, 7)).split('\n');
    expect(lines.slice(0, 2)).toEqual(['date Sat Dec 12 09:08:07.000 2026', 'base hex  timestamps absolute']);
    expect(lines.slice(5, 10).map(l => l.trim().replace(/ +/g, ' '))).toEqual(['0.000000 1 123 Rx d 2 01 AB', '0.500000 2 18DA00F1x Tx d 2 01 AB', '1.000000 1 123 Rx r',
      '2.000000 CANFD 1 Rx 123 1 0 9 12 00 00 00 00 00 00 00 00 00 00 00 00 0 0 3000 0 0 0 0 0', '3.000000 1 ErrorFrame']);
  });
  it('autostart in der Messung: nur .cs', () => {
    expect(parseMeasurement(JSON.stringify({ ...measurement(), autostart: 'a.cs' }))).toMatchObject({ m: { autostart: 'a.cs' }, errors: [] });
    const bad = parseMeasurement(JSON.stringify({ ...measurement(), autostart: 'a.txt' }));
    expect(bad.m.autostart).toBeUndefined(); expect(bad.errors).toHaveLength(1);
  });
});
