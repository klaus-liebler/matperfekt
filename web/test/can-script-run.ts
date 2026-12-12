// C#-Skripte an einer virtuellen CAN-Messung laufen lassen, wie Worker und engine.ts es tun (für can-script.test.ts und
// doc-examples.test.ts). Kanäle can0 (mit DBC) und can1 am selben Bus; FCU am Knoten 20h, virtuelles Fahrzeug, Feldspritze.
import { CanHub } from '../src/hw/can-hub';
import { CanSession } from '../src/can/session';
import { NEW_MEASUREMENT, NEW_OBD, type Measurement } from '../src/can/measurement';
import { ScriptLink, type ScriptOp } from '../src/can/script-link';
import { dispatchCan, runCSharpScript, type ScriptHost } from '../src/csharp/dotnet';
import { dn } from './core';

export const DBC = 'BO_ 256 Motor: 8 M\n SG_ Drehzahl : 0|16@1+ (0.25,0) [0|16383.75] "1/min" M\n SG_ Temperatur : 16|8@1+ (1,-40) [-40|215] "°C" M\n';

export function measurement(): Measurement {
  const ch = (name: string, dbc: string[]) => ({ name, adapter: 'virtuell' as const, bitrate: 500000, datenbitrate: 0, nurMithoeren: false, sendenGesperrt: false, dbc });
  return { ...structuredClone(NEW_MEASUREMENT), kanaele: [ch('can0', ['motor.dbc']), ch('can1', [])],
    steuergeraete: [{ art: 'obd', kanal: 'can0' }, { art: 'j1939', kanal: 'can0' }], obd: { ...structuredClone(NEW_OBD), vorlage: 'VIRTUELL' },
    canopen: { kanal: 'can0', syncMs: 0, knoten: [{ id: 0x20, name: 'FCU', eds: 'FCU', virtuell: true, ueberwachungMs: 0 }] } };
}

export interface CanRun { s: CanSession; link: ScriptLink; printed: string[]; files: Record<string, string>; asked: string[]; logs: string[]; error?: string; line?: number; stopped?: boolean;
  /** Skript zu Ende (kein await, kein Rückruf mehr) */ finished: Promise<void>; close(): void }

/** Startet Messung und Skript; host: weitere Aufrufe (Plot …); confirm: Antwort auf Rückfragen */
export async function startCanScript(source: string, o: { change?: (m: Measurement) => void; running?: boolean; confirm?: boolean; host?: ScriptHost; files?: Record<string, string> } = {}): Promise<CanRun> {
  const s = new CanSession(new CanHub(20000)), m = measurement();
  o.change?.(m);
  await s.apply(m, async p => { if (p === 'motor.dbc') return DBC; throw new Error('gibt es nicht'); });
  if (o.running !== false) await s.startMeasurement();
  const r = { s, printed: [], files: o.files ?? {}, asked: [], logs: [] } as unknown as CanRun;
  let end = () => {}, busy = true;
  r.finished = new Promise(res => { end = res; });
  const look = () => { if (!busy && !r.link.active) end(); };
  const host: ScriptHost = (op, json) => {
    if (op === 'can') { r.link.handle(JSON.parse(json) as ScriptOp[]); return 'null'; }
    if (op === 'print') { r.printed.push(JSON.parse(json)); return 'null'; }
    return o.host?.(op, json) ?? 'null';
  };
  r.link = new ScriptLink(s, {
    post: json => {
      if (busy) return false;
      setTimeout(() => void dispatchCan(json, host).then(x => {
        if (!x.error) { r.link.answered(); look(); return; }
        r.error = x.error; r.line = x.line; r.stopped = x.stopped;
        r.link.close(); look();
      }), 0);
      return true;
    },
    confirm: async q => { r.asked.push(`${q.title} ${q.message}`); return o.confirm ?? false; },
    read: async p => { if (p in r.files) return r.files[p]; throw new Error(`${p} gibt es nicht`); },
    write: async (p, t) => { r.files[p] = t; },
    onLog: t => r.logs.push(t),
    onChange: look,
  });
  r.close = () => { r.link.close(); s.close(); };
  dn.CanStart(JSON.stringify(r.link.state(true)), true);
  const res = await runCSharpScript(source, host);
  busy = false;
  if (!res.success) { r.error = res.error ?? res.diagnostics.filter(d => d.severity === 'error').map(d => `Zeile ${d.line + 1}: ${d.message}`).join('; '); r.line = res.errorLine; r.link.close(); }
  look();
  return r;
}

/** Skript bis zum Ende */
export async function runCanScript(source: string, o: Parameters<typeof startCanScript>[1] = {}) {
  const r = await startCanScript(source, o);
  await r.finished;
  await dispatchCan(undefined, (op, json) => o.host?.(op, json) ?? 'null');
  r.close();
  return r;
}
