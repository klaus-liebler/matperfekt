// Dokument „CAN-Messung“ (*.mpcan.json, docs/can-app-konzept.md Abschnitt 4.1): die ganze Messkonfiguration als JSON.
// Kanäle mit Adapterart und Bitrate, DBCs je Kanal, Filter, Ansicht des Trace. Spätere Stufen ergänzen Sendeliste,
// Graphen, Aufzeichnung, Gateway und Skripte; unbekannte Felder bleiben beim Speichern erhalten.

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

export interface Measurement {
  format: 'matperfekt-can/1';
  kanaele: MeasurementChannel[];
  filter: TraceFilterDef;
  trace: { modus: 'kennung' | 'fortlaufend'; zeit: 'absolut' | 'relativ' | 'delta'; geaenderteBytes: boolean };
  /** Größe des Ringpuffers in Botschaften */
  puffer: number;
  [more: string]: unknown;
}

export const NEW_MEASUREMENT: Measurement = {
  format: 'matperfekt-can/1',
  kanaele: [{ name: 'virtuell0', adapter: 'virtuell', bitrate: 500000, datenbitrate: 0, nurMithoeren: false, sendenGesperrt: false, dbc: [] }],
  filter: { text: '', kanal: '', richtung: 'alle' },
  trace: { modus: 'kennung', zeit: 'relativ', geaenderteBytes: true },
  puffer: 100_000,
};

/** Beispiel: zwei virtuelle Kanäle am selben Bus (einer hört nur mit) */
export const EXAMPLE_MEASUREMENT: Measurement = {
  ...NEW_MEASUREMENT,
  kanaele: [
    { name: 'virtuell0', adapter: 'virtuell', bitrate: 500000, datenbitrate: 0, nurMithoeren: false, sendenGesperrt: false, dbc: [] },
    { name: 'virtuell1', adapter: 'virtuell', bitrate: 500000, datenbitrate: 0, nurMithoeren: true, sendenGesperrt: false, dbc: [] },
  ],
  trace: { modus: 'fortlaufend', zeit: 'relativ', geaenderteBytes: true },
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
  return { m, errors };
}

/** Nächster freier Kanalname mit diesem Anfang */
export function freeChannelName(m: Measurement, prefix: string) {
  let i = 0;
  while (m.kanaele.some(c => c.name === prefix + i)) i++;
  return prefix + i;
}
