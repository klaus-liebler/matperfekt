// Dokument „CAN-Messung“ (*.mpcan.json, docs/can-app-konzept.md Abschnitt 4.1): die ganze Messkonfiguration als JSON.
// Kanäle mit Adapterart und Bitrate, DBCs je Kanal, Filter, Ansicht des Trace, Sendeliste, Signale. Spätere Stufen ergänzen
// Aufzeichnung, Gateway und Skripte; unbekannte Felder bleiben beim Speichern erhalten.

import { ECU_KINDS, type EcuKind } from './diag-virtual';

export type AdapterKind = 'virtuell' | 'gs_usb' | 'slcan';
export const ADAPTER_LABEL: Record<AdapterKind, string> = { virtuell: 'virtuell', gs_usb: 'candleLight (gs_usb)', slcan: 'slcan' };

export interface MeasurementChannel {
  /** Name im CAN-Hub (can0, virtuell0 …) */
  name: string;
  adapter: AdapterKind;
  /** Virtuelle Kanäle mit gleichem bus hören einander (Standard: alle am Bus „virtuell“) */
  bus?: string;
  bitrate: number;
  /** 0: klassisches CAN */
  datenbitrate: number;
  nurMithoeren: boolean;
  sendenGesperrt: boolean;
  /** .dbc-Dateien im Projekt (Pfade) */
  dbc: string[];
}

/** Filter im Trace: Text wie „100-1FF“, „18DA00F1/1FFF00FF“, „Motor“; leer = alles */
export interface TraceFilterDef {
  text: string;
  /** Kanalname, leer: alle */
  kanal: string;
  richtung: 'alle' | 'rx' | 'tx';
}

/** Knoten im CANopen-Netz der Messung (App „CANopen“, docs/canopen.md) */
export interface CanopenNodeDef {
  /** Node-ID 1 … 127 */
  id: number;
  name: string;
  /** EDS/DCF im Projekt (Pfad), „FCU“ für die mitgelieferte EDS der Factory Control Unit, leer: ohne */
  eds: string;
  /** Als virtuellen Knoten am Bus des Kanals simulieren (nur virtuelle Kanäle) */
  virtuell: boolean;
  /** Heartbeat überwachen: Ausfall nach so vielen ms (0 = nicht) */
  ueberwachungMs: number;
}

export interface CanopenDef {
  /** Kanal des Netzes (leer: der erste der Messung) */
  kanal: string;
  /** SYNC-Zyklus in ms beim Start der Messung (0 = keine SYNC) */
  syncMs: number;
  knoten: CanopenNodeDef[];
}

/** Zeile der Sendeliste (Modus „Senden“) */
export interface TxRow {
  kanal: string;
  /** Wie candump („123#DEADBEEF“) oder Name einer Botschaft aus der DBC des Kanals */
  botschaft: string;
  /** Signalwerte (physikalisch) bei einer DBC-Botschaft; fehlende sind 0 */
  signale?: Record<string, number>;
  /** 0: nur von Hand */
  zyklusMs: number;
  /** Bei „Zyklisch senden“ dabei */
  aktiv: boolean;
  /** Dieses Byte zählt mit jeder Botschaft hoch */
  zaehlerByte?: number;
  /** Datenbytes zufällig, gesetzte Signale und der Zähler bleiben */
  zufall?: boolean;
  /** Sendet bei dieser Taste, solange der Modus „Senden“ vorne ist */
  taste?: string;
}

/** Modus „Signale“: gewählte Verläufe und ihre Darstellung */
/** Anzeige eines Signals; min und max fehlen: Bereich aus DBC, Prozent oder Messung. Lampe: ab schwelle (0,5), farbe 0 … 3 */
export interface GaugeDef { art: 'balken' | 'lampe' | 'rund'; min?: number; max?: number; schwelle?: number; farbe?: number }
export interface SignalsDef { /** Anzeigen je Signal, zusätzlich zum Verlauf */ anzeigen?: Record<string, GaugeDef>; liste: string[]; /** gezeigte Sekunden, 0: alles */ fensterS: number; darstellung: 'getrennt' | 'gemeinsam' | 'xy' }

export interface Measurement {
  format: 'matperfekt-can/1';
  kanaele: MeasurementChannel[];
  filter: TraceFilterDef;
  trace: { modus: 'kennung' | 'fortlaufend'; zeit: 'absolut' | 'relativ' | 'delta'; geaenderteBytes: boolean;
    /** Höheres Protokoll im Trace deuten und lange Botschaften zusammensetzen */
    protokoll: 'ohne' | 'isotp' | 'j1939' };
  /** Größe des Ringpuffers in Botschaften */
  puffer: number;
  /** CANopen-Netz (fehlt: kein CANopen) */
  canopen?: CanopenDef;
  /** Modus OBD-2: Kanal (leer: der erste), Fahrzeugvorlage (mitgelieferter Name oder Datei), Live-Daten */
  obd?: { kanal: string; vorlage: string; pids: number[]; zyklusMs: number };
  /** Modus ISOBUS: Kanal (leer: der erste), eigene Wunschadresse, Abfrage der Prozessdaten */
  isobus?: { kanal: string; adresse: number; zyklusMs: number };
  /** C#-Skript im Projekt, das beim Start der Messung losläuft (docs/can-skripte.md) */
  autostart?: string;
  sendeliste?: TxRow[];
  signale?: SignalsDef;
  /** Virtuelle Steuergeräte; sie laufen nur an virtuellen Kanälen */
  steuergeraete?: { art: EcuKind; kanal: string }[];
  [more: string]: unknown;
}

export const NEW_MEASUREMENT: Measurement = {
  format: 'matperfekt-can/1',
  kanaele: [{ name: 'virtuell0', adapter: 'virtuell', bitrate: 500000, datenbitrate: 0, nurMithoeren: false, sendenGesperrt: false, dbc: [] }],
  filter: { text: '', kanal: '', richtung: 'alle' },
  trace: { modus: 'kennung', zeit: 'relativ', geaenderteBytes: true, protokoll: 'ohne' },
  puffer: 100_000,
};

/** Beispiel: zwei virtuelle Kanäle am selben Bus (einer hört nur mit) */
export const EXAMPLE_MEASUREMENT: Measurement = {
  ...NEW_MEASUREMENT,
  kanaele: [
    { name: 'virtuell0', adapter: 'virtuell', bitrate: 500000, datenbitrate: 0, nurMithoeren: false, sendenGesperrt: false, dbc: [] },
    { name: 'virtuell1', adapter: 'virtuell', bitrate: 500000, datenbitrate: 0, nurMithoeren: true, sendenGesperrt: false, dbc: [] },
  ],
  trace: { modus: 'fortlaufend', zeit: 'relativ', geaenderteBytes: true, protokoll: 'ohne' },
};

export const measurementText = (m: Measurement) => JSON.stringify(m, null, 2) + '\n';

/** Liest den Dateiinhalt; fehlende Angaben kommen aus NEW_MEASUREMENT, Fehler stehen in errors */
export function parseMeasurement(text: string): { m: Measurement; errors: string[] } {
  const errors: string[] = [];
  let raw: Record<string, unknown>;
  try { raw = JSON.parse(text || '{}'); } catch (e) { return { m: structuredClone(NEW_MEASUREMENT), errors: [`kein gültiges JSON: ${(e as Error).message}`] }; }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { m: structuredClone(NEW_MEASUREMENT), errors: ['kein gültiges JSON: Objekt erwartet'] };
  const d = NEW_MEASUREMENT;
  const m: Measurement = { ...structuredClone(d), ...raw, format: 'matperfekt-can/1' } as Measurement;
  if (raw.format !== undefined && raw.format !== d.format) errors.push(`format: „${String(raw.format)}“ unbekannt, erwartet „${d.format}“`);
  m.filter = { ...d.filter, ...(typeof raw.filter === 'object' && raw.filter ? raw.filter : {}) } as TraceFilterDef;
  m.trace = { ...d.trace, ...(typeof raw.trace === 'object' && raw.trace ? raw.trace : {}) } as Measurement['trace'];
  if (!['kennung', 'fortlaufend'].includes(m.trace.modus)) { errors.push(`trace.modus: „${m.trace.modus}“ (kennung oder fortlaufend)`); m.trace.modus = 'kennung'; }
  if (!['absolut', 'relativ', 'delta'].includes(m.trace.zeit)) { errors.push(`trace.zeit: „${m.trace.zeit}“ (absolut, relativ oder delta)`); m.trace.zeit = 'relativ'; }
  if (!['ohne', 'isotp', 'j1939'].includes(m.trace.protokoll)) { errors.push(`trace.protokoll: „${m.trace.protokoll}“ (ohne, isotp oder j1939)`); m.trace.protokoll = 'ohne'; }
  if (!['alle', 'rx', 'tx'].includes(m.filter.richtung)) { errors.push(`filter.richtung: „${m.filter.richtung}“`); m.filter.richtung = 'alle'; }
  if (!Number.isInteger(m.puffer) || m.puffer < 100 || m.puffer > 2_000_000) { errors.push('puffer: ganze Zahl von 100 bis 2 000 000'); m.puffer = d.puffer; }
  const list = Array.isArray(raw.kanaele) ? raw.kanaele : (raw.kanaele === undefined ? d.kanaele : (errors.push('kanaele: Liste erwartet'), []));
  const seen = new Set<string>();
  m.kanaele = [];
  list.forEach((c: Partial<MeasurementChannel>, i: number) => {
    const at = `kanaele[${i}]`;
    const ch: MeasurementChannel = { name: '', adapter: 'virtuell', bitrate: 500000, datenbitrate: 0, nurMithoeren: false, sendenGesperrt: false, dbc: [], ...c };
    if (!/^[A-Za-z_][\w-]*$/.test(ch.name)) { errors.push(`${at}.name: „${ch.name}“ (Buchstaben, Ziffern, _ und -)`); return; }
    if (seen.has(ch.name)) { errors.push(`${at}.name: „${ch.name}“ doppelt`); return; }
    if (!(ch.adapter in ADAPTER_LABEL)) { errors.push(`${at}.adapter: „${ch.adapter}“ (virtuell, gs_usb oder slcan)`); return; }
    if (!(ch.bitrate > 0)) errors.push(`${at}.bitrate: positive Zahl erwartet`);
    if (!Array.isArray(ch.dbc)) { errors.push(`${at}.dbc: Liste von Dateien erwartet`); ch.dbc = []; }
    seen.add(ch.name);
    m.kanaele.push(ch);
  });
  if (raw.steuergeraete !== undefined) {
    if (!Array.isArray(raw.steuergeraete)) errors.push('steuergeraete: Liste erwartet');
    m.steuergeraete = (Array.isArray(raw.steuergeraete) ? raw.steuergeraete : []).filter((g: { art?: string; kanal?: string } | null, i: number) => {
      const ok = !!g && typeof g.art === 'string' && Object.hasOwn(ECU_KINDS, g.art) && typeof g.kanal === 'string';
      if (!ok) errors.push(`steuergeraete[${i}]: art (${Object.keys(ECU_KINDS).join(' oder ')}) und kanal erwartet`);
      return ok;
    });
  }
  if (raw.obd !== undefined) {
    const o = { ...NEW_OBD, ...(typeof raw.obd === 'object' && raw.obd ? raw.obd : (errors.push('obd: Objekt erwartet'), {})) } as NonNullable<Measurement['obd']>;
    if (typeof o.kanal !== 'string') { errors.push('obd.kanal: Text erwartet'); o.kanal = ''; }
    if (typeof o.vorlage !== 'string') { errors.push('obd.vorlage: Text erwartet'); o.vorlage = ''; }
    if (!Array.isArray(o.pids) || o.pids.some(p => !Number.isInteger(p) || p < 1 || p > 255)) { errors.push('obd.pids: Liste ganzer Zahlen von 1 bis 255'); o.pids = []; }
    if (!(Number.isFinite(o.zyklusMs) && o.zyklusMs >= 50)) { errors.push('obd.zyklusMs: Zahl ab 50'); o.zyklusMs = NEW_OBD.zyklusMs; }
    m.obd = o;
  }
  if (raw.isobus !== undefined) {
    const o = { ...NEW_ISOBUS, ...(typeof raw.isobus === 'object' && raw.isobus ? raw.isobus : (errors.push('isobus: Objekt erwartet'), {})) } as NonNullable<Measurement['isobus']>;
    if (typeof o.kanal !== 'string') { errors.push('isobus.kanal: Text erwartet'); o.kanal = ''; }
    if (!Number.isInteger(o.adresse) || o.adresse < 0 || o.adresse > 253) { errors.push('isobus.adresse: 0 … 253'); o.adresse = NEW_ISOBUS.adresse; }
    if (!(Number.isFinite(o.zyklusMs) && o.zyklusMs >= 100)) { errors.push('isobus.zyklusMs: Zahl ab 100'); o.zyklusMs = NEW_ISOBUS.zyklusMs; }
    m.isobus = o;
  }
  if (raw.autostart !== undefined && (typeof raw.autostart !== 'string' || (raw.autostart && !/\.cs$/i.test(raw.autostart)))) { errors.push('autostart: Pfad eines C#-Skripts (.cs) erwartet'); delete m.autostart; }
  if (raw.sendeliste !== undefined) {
    if (!Array.isArray(raw.sendeliste)) errors.push('sendeliste: Liste erwartet');
    m.sendeliste = [];
    (Array.isArray(raw.sendeliste) ? raw.sendeliste : []).forEach((r: Partial<TxRow> | null, i: number) => {
      const at = `sendeliste[${i}]`, t: TxRow = { kanal: m.kanaele[0]?.name ?? '', botschaft: '', zyklusMs: 0, aktiv: false, ...r };
      if (typeof t.kanal !== 'string' || typeof t.botschaft !== 'string' || !t.botschaft) { errors.push(`${at}: kanal und botschaft erwartet`); return; }
      if (!Number.isFinite(t.zyklusMs) || t.zyklusMs < 0 || (t.zyklusMs > 0 && t.zyklusMs < 5)) { errors.push(`${at}.zyklusMs: 0 (von Hand) oder ab 5`); t.zyklusMs = 0; }
      if (t.zaehlerByte !== undefined && !(Number.isInteger(t.zaehlerByte) && t.zaehlerByte >= 0 && t.zaehlerByte < 64)) { errors.push(`${at}.zaehlerByte: 0 … 63`); delete t.zaehlerByte; }
      if (t.signale !== undefined && (!t.signale || typeof t.signale !== 'object' || Object.values(t.signale).some(v => !Number.isFinite(v)))) { errors.push(`${at}.signale: Zahlen je Signalname erwartet`); delete t.signale; }
      if (t.taste !== undefined && (typeof t.taste !== 'string' || t.taste.length !== 1)) { errors.push(`${at}.taste: ein Zeichen`); delete t.taste; }
      t.aktiv = t.aktiv === true;
      m.sendeliste!.push(t);
    });
  }
  if (raw.signale !== undefined) {
    const s = { ...structuredClone(NEW_SIGNALS), ...(typeof raw.signale === 'object' && raw.signale ? raw.signale : (errors.push('signale: Objekt erwartet'), {})) } as SignalsDef;
    if (!Array.isArray(s.liste) || s.liste.some(k => typeof k !== 'string')) { errors.push('signale.liste: Liste von Signalnamen erwartet'); s.liste = []; }
    s.liste = [...new Set(s.liste)];
    if (!(Number.isFinite(s.fensterS) && s.fensterS >= 0)) { errors.push('signale.fensterS: Zahl ab 0'); s.fensterS = NEW_SIGNALS.fensterS; }
    if (!['getrennt', 'gemeinsam', 'xy'].includes(s.darstellung)) { errors.push('signale.darstellung: getrennt, gemeinsam oder xy'); s.darstellung = 'getrennt'; }
    if (s.anzeigen !== undefined) {
      if (!s.anzeigen || typeof s.anzeigen !== 'object' || Array.isArray(s.anzeigen)) { errors.push('signale.anzeigen: Objekt je Signalname erwartet'); delete s.anzeigen; }
      else for (const [k, a] of Object.entries(s.anzeigen)) {
        const ok = a && ['balken', 'lampe', 'rund'].includes(a.art) && [a.min, a.max, a.schwelle, a.farbe].every(v => v === undefined || Number.isFinite(v));
        if (!ok) { errors.push(`signale.anzeigen „${k}“: art balken, lampe oder rund; min, max, schwelle, farbe als Zahl`); delete s.anzeigen[k]; }
      }
    }
    m.signale = s;
  }
  if (raw.canopen !== undefined) m.canopen = parseCanopen(raw.canopen, errors);
  return { m, errors };
}

/** Vorauswahl der Live-Daten: Drehzahl, Geschwindigkeit, Kühlmittel */
export const NEW_OBD: NonNullable<Measurement['obd']> = { kanal: '', vorlage: '', pids: [0x0c, 0x0d, 0x05], zyklusMs: 500 };
export const NEW_ISOBUS: NonNullable<Measurement['isobus']> = { kanal: '', adresse: 0xf7, zyklusMs: 1000 };
export const NEW_SIGNALS: SignalsDef = { liste: [], fensterS: 20, darstellung: 'getrennt' };
export const NEW_CANOPEN: CanopenDef = { kanal: '', syncMs: 0, knoten: [] };

function parseCanopen(raw: unknown, errors: string[]): CanopenDef {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) { errors.push('canopen: Objekt erwartet'); return structuredClone(NEW_CANOPEN); }
  const r = raw as Partial<CanopenDef>, c: CanopenDef = { ...structuredClone(NEW_CANOPEN), ...r, knoten: [] };
  if (typeof c.kanal !== 'string') { errors.push('canopen.kanal: Text erwartet'); c.kanal = ''; }
  if (!(Number.isFinite(c.syncMs) && c.syncMs >= 0)) { errors.push('canopen.syncMs: Zahl ≥ 0 erwartet'); c.syncMs = 0; }
  const seen = new Set<number>();
  (Array.isArray(r.knoten) ? r.knoten : []).forEach((k: Partial<CanopenNodeDef>, i: number) => {
    const n: CanopenNodeDef = { id: 0, name: '', eds: '', virtuell: false, ueberwachungMs: 0, ...k };
    if (!Number.isInteger(n.id) || n.id < 1 || n.id > 127) { errors.push(`canopen.knoten[${i}].id: 1 … 127`); return; }
    if (seen.has(n.id)) { errors.push(`canopen.knoten[${i}].id: ${n.id} doppelt`); return; }
    seen.add(n.id);
    c.knoten.push(n);
  });
  if (r.knoten !== undefined && !Array.isArray(r.knoten)) errors.push('canopen.knoten: Liste erwartet');
  return c;
}

/** Beispiel: virtueller Kanal mit einer virtuellen Factory Control Unit (Node 20h), Heartbeat überwacht */
export const CANOPEN_EXAMPLE: Measurement = {
  ...NEW_MEASUREMENT,
  canopen: { kanal: 'virtuell0', syncMs: 0, knoten: [{ id: 0x20, name: 'FCU', eds: 'FCU', virtuell: true, ueberwachungMs: 1500 }] },
};

/** Nächster freier Kanalname mit diesem Anfang */
export function freeChannelName(m: Measurement, prefix: string) {
  let i = 0;
  while (m.kanaele.some(c => c.name === prefix + i)) i++;
  return prefix + i;
}
