// Fahrzeugvorlagen (*.diag.json, Format matperfekt-diag/1, docs/can-obd.md): lesen, prüfen, Schreibschutz bestimmen.
import alhambra from '../../../examples/fahrzeuge/seat-alhambra-7n-2020.diag.json?raw';
import id7 from '../../../examples/fahrzeuge/vw-id7-2027.diag.json?raw';
import virtuell from '../../../examples/fahrzeuge/virtuell.diag.json?raw';

export interface VehicleEcu { adresse: string; name: string; /** CAN-Kennungen; fehlen sie, ist das Steuergerät noch nicht erreichbar */ tx?: number; rx?: number; /** Grund, warum hier nie geschrieben wird */ gesperrt?: string }
export interface VehicleDid { did: number; name: string; typ: string }
export interface VehicleSetting { steuergeraet: string; name: string; /** DID der Codierung; fehlt sie, ist die Einstellung nur beschrieben */ did?: number; byte: number; bit: number; werte: Record<string, string>; quelle: string }
export interface Vehicle { name: string; /** Antwortkennung = Anfrage + Versatz (Suche im Fahrzeugscan) */ versatz?: number; /** Grund, warum am ganzen Fahrzeug nur gelesen wird */ nurLesen?: string; ecus: VehicleEcu[]; dids: VehicleDid[]; settings: VehicleSetting[] }

/** Mitgelieferte Vorlagen: Wert im Feld obd.vorlage */
export const BUILTIN_VEHICLES: Record<string, { label: string; text: string }> = {
  VIRTUELL: { label: 'Virtuelles Fahrzeug', text: virtuell },
  ALHAMBRA: { label: 'SEAT Alhambra 7N (2020)', text: alhambra },
  ID7: { label: 'VW ID.7 (2027)', text: id7 },
};

/** Sicherheitsrelevante Steuergeräte: gesperrt, auch wenn eine Vorlage das nicht sagt */
const SAFETY = /airbag|rückhalte|brems|\babs\b|\besp\b|lenkhilfe|lenkwinkel|servolenk|wegfahrsperre|abstandsregel|radar|fahrerassist|frontkamera/i;
const SAFETY_ADR = new Set(['03', '04', '13', '15', '25', '44', '53']);

const num = (v: unknown, at: string): number | undefined => {
  if (v === undefined) return undefined;
  const n = typeof v === 'string' && /^(0x)?[0-9a-f]+$/i.test(v) ? parseInt(v, 16) : NaN;
  if (!(n >= 0 && n <= 0x1fffffff)) throw new Error(`${at}: Hex-Zahl als Text erwartet, nicht ${JSON.stringify(v)}`);
  return n;
};
const list = (v: unknown, at: string): Record<string, unknown>[] => {
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.some(x => !x || typeof x !== 'object')) throw new Error(`${at}: Liste von Objekten erwartet`);
  return v;
};

export function parseVehicle(text: string): Vehicle {
  const r = JSON.parse(text);
  if (r?.format !== 'matperfekt-diag/1') throw new Error('keine Fahrzeugvorlage (format: matperfekt-diag/1 erwartet)');
  const f = r.fahrzeug ?? {}, d = r.diagnose ?? {}, sfd = String(d.sfd ?? '');
  return {
    name: [f.marke, f.modell, f.baujahr && `(${f.baujahr})`].filter(Boolean).join(' '),
    versatz: num(d.antwort_versatz, 'diagnose.antwort_versatz'),
    nurLesen: /^SFD/i.test(sfd) ? `${sfd}: Einstellen braucht die Freischaltung durch den Hersteller, MatPerfekt liest nur` : undefined,
    ecus: list(r.steuergeraete, 'steuergeraete').map((e, i) => {
      const adresse = String(e.adresse ?? '').toUpperCase(), name = String(e.name ?? ''), s = e.schreiben;
      return { adresse, name, tx: num(e.anfrage, `steuergeraete[${i}].anfrage`), rx: num(e.antwort, `steuergeraete[${i}].antwort`),
        gesperrt: typeof s === 'string' && /^gesperrt/i.test(s) ? s : SAFETY_ADR.has(adresse) || SAFETY.test(name) ? 'gesperrt (sicherheitsrelevant)' : undefined };
    }),
    dids: list(r.kennungen, 'kennungen').filter(k => k.lesen === true).map((k, i) => ({ did: num(k.did, `kennungen[${i}].did`) ?? 0, name: String(k.name ?? ''), typ: String(k.typ ?? 'hex') })),
    settings: list(r.einstellungen, 'einstellungen').map((s, i) => ({ steuergeraet: String(s.steuergeraet ?? '').toUpperCase(), name: String(s.name ?? ''), did: num(s.kennung, `einstellungen[${i}].kennung`),
      byte: Number(s.byte), bit: Number(s.bit), werte: (s.werte ?? {}) as Record<string, string>, quelle: String(s.quelle ?? '') })),
  };
}

/** Warum sich eine Einstellung nicht schreiben lässt; undefined: geht */
export function settingBlocked(v: Vehicle, s: VehicleSetting): string | undefined {
  const e = v.ecus.find(x => x.adresse === s.steuergeraet);
  if (v.nurLesen) return v.nurLesen;
  if (!e) return `Steuergerät ${s.steuergeraet} steht nicht in der Vorlage`;
  if (e.gesperrt) return e.gesperrt;
  if (!s.quelle) return 'ohne Quelle';
  if (e.tx === undefined || e.rx === undefined) return 'CAN-Kennungen des Steuergeräts unbekannt';
  if (s.did === undefined) return 'Kennung der Codierung unbekannt';
  if (!(Number.isInteger(s.byte) && s.byte >= 0 && Number.isInteger(s.bit) && s.bit >= 0 && s.bit <= 7)) return 'Byte oder Bit fehlt';
  return undefined;
}
