// Eingebaute Bauteilbibliothek des Schaltplans: Modelle zum Auswählen (Diode, Transistor, Operationsverstärker …) und die
// Modellparameter mit Bedeutung für den Eigenschaften-Dialog. Die Modelle sind bewusst generisch („typische Werte“, selbst
// festgelegt, keine Herstellermodelle): echte Typen kommen später aus .lib-Dateien im Projekt. Ohne DOM, testbar.
import type { PartKind } from './model';

/** SPICE-Modelltyp in .model (D, NPN, …) bzw. SUBCKT für Unterschaltungen */
export type ModelType = 'D' | 'NPN' | 'PNP' | 'NMOS' | 'PMOS' | 'SUBCKT';

export interface LibModel {
  name: string;
  type: ModelType;
  /** Für welche Symbole das Modell passt; das erste ist das Symbol beim Platzieren aus der Auswahl */
  kinds: PartKind[];
  /** Parameter wie in .model (leer: SPICE-Standardwerte) bzw. Rumpf der Unterschaltung */
  params: Record<string, string>;
  body?: string;
  label: string;
}

/** Modelltyp, den ein Symbol erwartet (undefined: Bauteil ohne Modell, Wert ist eine Zahl oder Quellenangabe) */
export const MODEL_TYPE: Partial<Record<PartKind, ModelType>> = {
  D: 'D', ZD: 'D', LED: 'D', NPN: 'NPN', PNP: 'PNP', NMOS: 'NMOS', PMOS: 'PMOS', OPAMP5: 'SUBCKT', IC: 'SUBCKT',
};

export const LIBRARY: LibModel[] = [
  // Standardwerte wie LTspice ohne .model
  { name: 'D', type: 'D', kinds: ['D'], params: {}, label: 'Diode mit SPICE-Standardwerten' },
  { name: 'NPN', type: 'NPN', kinds: ['NPN'], params: {}, label: 'NPN mit SPICE-Standardwerten' },
  { name: 'PNP', type: 'PNP', kinds: ['PNP'], params: {}, label: 'PNP mit SPICE-Standardwerten' },
  { name: 'NMOS', type: 'NMOS', kinds: ['NMOS'], params: {}, label: 'N-MOSFET mit SPICE-Standardwerten (VTO = 0)' },
  { name: 'PMOS', type: 'PMOS', kinds: ['PMOS'], params: {}, label: 'P-MOSFET mit SPICE-Standardwerten (VTO = 0)' },
  // generische Typen mit typischen Werten
  { name: 'DSI', type: 'D', kinds: ['D'], params: { IS: '4n', N: '1.9', RS: '0.5', CJO: '4p', TT: '10n', BV: '100', IBV: '100u' }, label: 'Silizium-Kleinsignaldiode (generisch, ≈ 0,7 V bei 10 mA)' },
  { name: 'DGL', type: 'D', kinds: ['D'], params: { IS: '10n', N: '1.8', RS: '0.03', CJO: '30p', TT: '5u', BV: '1000', IBV: '5u' }, label: 'Gleichrichterdiode 1 A (generisch)' },
  { name: 'DSCH', type: 'D', kinds: ['D'], params: { IS: '30n', N: '1.05', RS: '0.1', CJO: '50p', BV: '40', IBV: '10u' }, label: 'Schottky-Diode (generisch, ≈ 0,35 V bei 10 mA)' },
  { name: 'Z5V1', type: 'D', kinds: ['ZD'], params: { IS: '1n', N: '1.5', RS: '1', BV: '5.1', IBV: '5m', CJO: '100p' }, label: 'Z-Diode 5,1 V (generisch)' },
  { name: 'Z12', type: 'D', kinds: ['ZD'], params: { IS: '1n', N: '1.5', RS: '2', BV: '12', IBV: '5m', CJO: '50p' }, label: 'Z-Diode 12 V (generisch)' },
  { name: 'LEDROT', type: 'D', kinds: ['LED'], params: { IS: '3.2e-19', N: '1.7', RS: '5', CJO: '20p', BV: '5', IBV: '10u' }, label: 'LED rot (generisch, ≈ 1,8 V bei 20 mA)' },
  { name: 'LEDGRUEN', type: 'D', kinds: ['LED'], params: { IS: '1.8e-20', N: '1.9', RS: '8', CJO: '20p', BV: '5', IBV: '10u' }, label: 'LED grün (generisch, ≈ 2,2 V bei 20 mA)' },
  { name: 'LEDBLAU', type: 'D', kinds: ['LED'], params: { IS: '8e-24', N: '2.2', RS: '10', CJO: '20p', BV: '5', IBV: '10u' }, label: 'LED blau/weiß (generisch, ≈ 3 V bei 20 mA)' },
  { name: 'NPNKS', type: 'NPN', kinds: ['NPN'], params: { IS: '10f', BF: '250', BR: '5', VAF: '80', IKF: '100m', RB: '10', RC: '1', CJE: '10p', CJC: '4p', TF: '400p', TR: '50n' }, label: 'NPN-Kleinsignaltransistor (generisch, B ≈ 250)' },
  { name: 'PNPKS', type: 'PNP', kinds: ['PNP'], params: { IS: '10f', BF: '220', BR: '5', VAF: '60', IKF: '100m', RB: '10', RC: '1', CJE: '12p', CJC: '6p', TF: '500p', TR: '50n' }, label: 'PNP-Kleinsignaltransistor (generisch, B ≈ 220)' },
  { name: 'NPNLEIST', type: 'NPN', kinds: ['NPN'], params: { IS: '1p', BF: '80', BR: '3', VAF: '100', IKF: '3', RB: '2', RC: '0.05', RE: '0.02', CJE: '300p', CJC: '100p', TF: '10n', TR: '1u' }, label: 'NPN-Leistungstransistor (generisch, B ≈ 80, einige A)' },
  { name: 'NMOSKS', type: 'NMOS', kinds: ['NMOS'], params: { VTO: '2', KP: '0.1', LAMBDA: '0.01', RD: '1', RS: '0.5', CGSO: '20p', CGDO: '5p' }, label: 'N-MOSFET Kleinsignal (generisch, U_th ≈ 2 V)' },
  { name: 'NMOSLL', type: 'NMOS', kinds: ['NMOS'], params: { VTO: '1.5', KP: '20', LAMBDA: '0.01', RD: '0.01', RS: '0.01', CGSO: '1n', CGDO: '200p' }, label: 'N-MOSFET Logikpegel, Leistung (generisch, U_th ≈ 1,5 V, einige 10 A)' },
  { name: 'PMOSKS', type: 'PMOS', kinds: ['PMOS'], params: { VTO: '-2', KP: '0.05', LAMBDA: '0.01', RD: '2', RS: '1', CGSO: '20p', CGDO: '5p' }, label: 'P-MOSFET Kleinsignal (generisch, U_th ≈ −2 V)' },
  // Operationsverstärker mit Versorgung: Ausgang begrenzt auf die Versorgung, Leerlaufverstärkung 100 000, ein Pol bei 10 Hz
  { name: 'OPV', type: 'SUBCKT', kinds: ['OPAMP5'], params: {}, label: 'Operationsverstärker mit Versorgung (generisch: A = 10⁵, GBW 1 MHz, Ausgang bis an die Versorgung)',
    body: `.subckt OPV inp inn vcc vee out
G1 0 n1 inp inn 1m
R1 n1 0 100Meg
C1 n1 0 159p
B1 nb 0 V=max(min(V(n1), V(vcc)-0.05), V(vee)+0.05)
R2 nb out 10
.ends OPV` },
];

/** Bibliotheksmodell nach Namen (Groß-/Kleinschreibung egal) */
export const libModel = (name: string) => LIBRARY.find(m => m.name.toUpperCase() === name.trim().toUpperCase());

export interface ParamInfo { name: string; label: string; unit: string; def: string }

/** Wichtigste Modellparameter je Typ (Level 1 / Gummel-Poon) mit SPICE-Standardwert */
export const PARAMS: Record<Exclude<ModelType, 'SUBCKT'>, ParamInfo[]> = {
  D: [
    { name: 'IS', label: 'Sättigungsstrom', unit: 'A', def: '1e-14' },
    { name: 'N', label: 'Emissionskoeffizient', unit: '', def: '1' },
    { name: 'RS', label: 'Bahnwiderstand', unit: 'Ω', def: '0' },
    { name: 'CJO', label: 'Sperrschichtkapazität bei 0 V', unit: 'F', def: '0' },
    { name: 'VJ', label: 'Diffusionsspannung', unit: 'V', def: '1' },
    { name: 'M', label: 'Kapazitätsexponent', unit: '', def: '0.5' },
    { name: 'TT', label: 'Transitzeit', unit: 's', def: '0' },
    { name: 'BV', label: 'Durchbruchspannung (Z-Spannung)', unit: 'V', def: '∞' },
    { name: 'IBV', label: 'Strom bei BV', unit: 'A', def: '1e-3' },
  ],
  NPN: [
    { name: 'IS', label: 'Transportsättigungsstrom', unit: 'A', def: '1e-16' },
    { name: 'BF', label: 'Stromverstärkung vorwärts (B)', unit: '', def: '100' },
    { name: 'BR', label: 'Stromverstärkung rückwärts', unit: '', def: '1' },
    { name: 'VAF', label: 'Early-Spannung', unit: 'V', def: '∞' },
    { name: 'IKF', label: 'Knickstrom (Hochstrom)', unit: 'A', def: '∞' },
    { name: 'RB', label: 'Basisbahnwiderstand', unit: 'Ω', def: '0' },
    { name: 'RC', label: 'Kollektorbahnwiderstand', unit: 'Ω', def: '0' },
    { name: 'RE', label: 'Emitterbahnwiderstand', unit: 'Ω', def: '0' },
    { name: 'CJE', label: 'Sperrschichtkapazität B-E', unit: 'F', def: '0' },
    { name: 'CJC', label: 'Sperrschichtkapazität B-C', unit: 'F', def: '0' },
    { name: 'TF', label: 'Transitzeit vorwärts', unit: 's', def: '0' },
    { name: 'TR', label: 'Transitzeit rückwärts', unit: 's', def: '0' },
  ],
  PNP: [],
  NMOS: [
    { name: 'VTO', label: 'Schwellspannung', unit: 'V', def: '0' },
    { name: 'KP', label: 'Steilheitsparameter', unit: 'A/V²', def: '2e-5' },
    { name: 'LAMBDA', label: 'Kanallängenmodulation', unit: '1/V', def: '0' },
    { name: 'RD', label: 'Drain-Bahnwiderstand', unit: 'Ω', def: '0' },
    { name: 'RS', label: 'Source-Bahnwiderstand', unit: 'Ω', def: '0' },
    { name: 'CGSO', label: 'Gate-Source-Überlappkapazität', unit: 'F/m', def: '0' },
    { name: 'CGDO', label: 'Gate-Drain-Überlappkapazität', unit: 'F/m', def: '0' },
    { name: 'CBD', label: 'Kapazität Bulk-Drain', unit: 'F', def: '0' },
  ],
  PMOS: [],
};
PARAMS.PNP = PARAMS.NPN;
PARAMS.PMOS = PARAMS.NMOS;

/** .model-Zeile zerlegen: „.model Name Typ(P=W …)“ oder „.model Name Typ P=W …“ */
export function parseModel(line: string): { name: string; type: string; params: Record<string, string> } | undefined {
  const m = /^\.model\s+(\S+)\s+([A-Za-z]+)\s*\(?(.*?)\)?\s*$/i.exec(line.trim());
  if (!m) return undefined;
  const params: Record<string, string> = {};
  for (const [, k, v] of m[3].matchAll(/([A-Za-z_][A-Za-z0-9_]*)\s*=\s*([^\s,()]+)/g)) params[k.toUpperCase()] = v;
  return { name: m[1], type: m[2].toUpperCase(), params };
}

export function formatModel(name: string, type: string, params: Record<string, string>): string {
  const p = Object.entries(params).filter(([, v]) => v.trim() !== '').map(([k, v]) => `${k}=${v.trim()}`).join(' ');
  return `.model ${name} ${type}(${p})`;
}

/** SPICE-Text eines Bibliotheksmodells (.model-Zeile bzw. .subckt-Block) */
export function modelText(m: LibModel): string {
  return m.type === 'SUBCKT' ? m.body! : formatModel(m.name, m.type, m.params);
}

/** Modelle, die im Plan per .model definiert sind (Name → Zeile, Typ, Parameter, Index der Notiz) */
export function planModels(directives: { text: string; comment?: boolean }[]) {
  const out: { name: string; type: string; params: Record<string, string>; note: number; line: number; pins?: string[] }[] = [];
  directives.forEach((n, i) => {
    if (n.comment) return;
    n.text.split(/\r?\n/).forEach((l, j) => {
      const m = parseModel(l);
      if (m) out.push({ ...m, note: i, line: j });
      const sub = /^\.subckt\s+(\S+)/i.exec(l.trim());
      if (sub) out.push({ name: sub[1], type: 'SUBCKT', params: {}, note: i, line: j,
        pins: l.trim().split(/\s+/).slice(2).filter(t => !/[=:]/.test(t) && !/^params$/i.test(t)) });
    });
  });
  return out;
}
