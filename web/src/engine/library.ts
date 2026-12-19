// Eingebaute Blöcke. Parameternamen sind Teil des Dateiformats (.mpm.json): nicht umbenennen.
import { sumSigns } from './sum-round';
import { FIAB_ACTUATORS, FIAB_SENSORS } from './fiab';
import { PWM_HZ, RGB_BRIGHTNESS, RGB_PIN, SERVO_PIN, SERVO_US } from './io';
import { EXTRAPOLATION, INTERPOLATION, lookup, lookupProblem, splineM } from './lookup';
import { ptnOf } from './ptn';
import { CHIP_DS2482, CHIP_MS4525, DEFAULT_CHIP, I2C_BUSES, I2C_CHIPS, i2cChip, ONE_WIRE_PIN } from './sensors';
import { SCALES, WINDOWS } from './spectrum';
import obdPids from '../can/diag-tables/obd-pids.json';
import { type BlockType, type Domain, type ParamDef, type Resolved } from './block';

/** Normierte Koeffizienten einer Übertragungsfunktion Zähler/Nenner (absteigende Potenzen). */
export function tfCoeffs(num: number[], den: number[]) {
  const d = [...den]; while (d.length > 1 && d[0] === 0) d.shift();
  const nn = [...num]; while (nn.length > 1 && nn[0] === 0) nn.shift();
  if (!d.length || d[0] === 0) throw new Error('Übertragungsfunktion: Nenner ist null');
  if (nn.length > d.length) throw new Error('Übertragungsfunktion: Zählergrad größer als Nennergrad (nicht kausal)');
  const n = d.length - 1;
  const a = d.map(x => x / d[0]);                                   // a[0] = 1
  const b = [...Array(n + 1 - nn.length).fill(0), ...nn.map(x => x / d[0])];
  return { n, a, b };
}

const ptnStates = (r: Resolved) => { try { return ptnOf(r.p).n; } catch { return 1; } };

const tfStates = (r: Resolved) => { try { return tfCoeffs(r.v.Zaehler, r.v.Nenner).n; } catch { return 0; } };

/** Polynom mit den Wurzeln re ± j·im (im ≠ 0: konjugiertes Paar), absteigende Potenzen */
export function rootsPoly(re: number[], im: number[] = []): number[] {
  let p = [1];
  const mul = (q: number[]) => { const r = new Array(p.length + q.length - 1).fill(0); p.forEach((a, i) => q.forEach((b, j) => { r[i + j] += a * b; })); p = r; };
  re.forEach((r, i) => { const m = im[i] ?? 0; mul(m ? [1, -2 * r, r * r + m * m] : [1, -r]); });
  return p;
}
/** Übertragungsfunktion des Blocks Nullstellen/Pole */
export function zpkTf(r: Resolved) {
  const num = rootsPoly(r.v.Nullstellen ?? [], r.v.Nullstellen_Im ?? []).map(c => c * (r.p.K ?? 1)), den = rootsPoly(r.v.Pole ?? [], r.v.Pole_Im ?? []);
  if (num.length > den.length) throw new Error('Nullstellen/Pole: mehr Nullstellen als Pole (nicht kausal)');
  return { num, den };
}
const SS_PARAMS = (help: string): ParamDef[] => [{ name: 'A', default: [-1], help: `${help}. A zeilenweise (n·n Werte)` }, { name: 'B', default: [1], help: 'n Werte (ein Eingang)' },
  { name: 'C', default: [1], help: 'n Werte (ein Ausgang)' }, { name: 'D', default: [0], help: 'Durchgriff' }, { name: 'Anfangszustand', default: [], help: 'x(0), leer: 0' }];

const RELATIONS = ['==', '≠', '<', '≤', '>', '≥'];
/** Zahl der Eingänge 2 … 8 */
const many = (n: number) => Math.max(2, Math.min(8, Math.round(n)));

const parallel = (p: Record<string, number>) => p.Struktur !== 1, ideal = (p: Record<string, number>) => p.Struktur === 1;

/** PID mit einem Eingang (Regelfehler) oder zwei (2-DOF: Sollwert und Istwert, Sollwertgewichte b und c) */
const EINGANG: ParamDef = { name: 'Eingang', default: 0, options: ['Regelfehler e', 'Sollwert w und Istwert y (2-DOF)'], help: '2-DOF: P- und D-Anteil wirken mit den Gewichten b und c auf den Sollwert, der I-Anteil auf den ganzen Regelfehler' };
const WEIGHT_B: ParamDef = { name: 'b', default: 1, tunable: true, when: p => p.Eingang === 1, help: 'Sollwertgewicht des P-Anteils: Kp·(b·w − y). Kleiner als 1: weniger Überschwingen auf Sollwertsprünge' };
const WEIGHT_C: ParamDef = { name: 'c', default: 0, tunable: true, when: p => p.Eingang === 1, help: 'Sollwertgewicht des D-Anteils: 0 vermeidet den Stoß bei Sollwertsprüngen' };

const pidBlock = (type: string, label: string, filter: ParamDef, d = { Kd: 0, Tv: 0 }): BlockType => (
  { type, category: 'Kontinuierlich', label, inputs: r => (r.p.Eingang === 1 ? 2 : 1), outputs: 1, states: 2, directFeedthrough: true,
    params: [{ name: 'Struktur', default: 0, options: ['Parallel', 'Ideal'], help: 'Parallel: Kp + Ki/s + Kd·s. Ideal: Kp·(1 + 1/(Tn·s) + Tv·s)' },
      EINGANG, WEIGHT_B, WEIGHT_C,
      { name: 'Kp', default: 2, tunable: true },
      { name: 'I_aktiv', default: 1, tunable: true, check: true },
      { name: 'Ki', default: 1, tunable: true, when: parallel },
      { name: 'Tn', default: 1, tunable: true, when: ideal, help: 'Nachstellzeit in s' },
      { name: 'D_aktiv', default: 1, tunable: true, check: true },
      { name: 'Kd', default: d.Kd, tunable: true, when: parallel },
      { name: 'Tv', default: d.Tv, tunable: true, when: ideal, help: 'Vorhaltzeit in s' },
      filter,
      { name: 'AntiWindup', default: 0, options: ['keiner', 'Integrator beschränken', 'Anhalten an der Stellgrößenbeschränkung', 'Löschen bei Vorzeichenwechsel des Regelfehlers'] },
      { name: 'I_min', default: -10, tunable: true, when: p => p.AntiWindup === 1, help: 'Kleinster I-Anteil der Stellgröße' },
      { name: 'I_max', default: 10, tunable: true, when: p => p.AntiWindup === 1, help: 'Größter I-Anteil der Stellgröße' },
      { name: 'u_min', default: -10, tunable: true, when: p => p.AntiWindup === 2, help: 'Kleinste Stellgröße' },
      { name: 'u_max', default: 10, tunable: true, when: p => p.AntiWindup === 2, help: 'Größte Stellgröße' }] });

const STELLZEIT: ParamDef = { name: 'Stellzeit', default: 5, tunable: true, help: 'Zeit in s für den ganzen Stellbereich von Min bis Max' };
const STELLBEREICH: ParamDef[] = [{ name: 'Min', default: 0, help: 'Unterer Anschlag' }, { name: 'Max', default: 1, help: 'Oberer Anschlag' },
  { name: 'Startwert', default: 0, help: 'Stellung bei t = 0' }];
/** µs als ms mit Komma: 1000 → „1,0“, 1250 → „1,25“ */
const ms = (us: number) => (us / 1000).toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 3 });
const TEST = { name: 'Testwert', default: 0, tunable: true, help: 'Wert, wenn kein Gerät mitläuft' };
/** Speicherglieder: Ausgänge Q (oben) und Q̄ (unten); Takt ist der unterste Eingang, er zählt mit steigender Flanke */
const FF_START: ParamDef = { name: 'Startwert', default: 0, options: ['Q = 0', 'Q = 1'], help: 'Eingänge (von oben): RS: S, R. D: D, Takt. JK: J, K, Takt. Als 1 gilt jeder Wert ≠ 0' };

/** Parameter der Trigger: Schmitt-Trigger mit Schwelle ± Hysterese/2 */
const TRIGGER: ParamDef[] = [{ name: 'Flanke', default: 0, options: ['steigend', 'fallend', 'beide'] },
  { name: 'Schwelle', default: 0.5, help: 'Die Flanke zählt, wenn der Eingang diese Schwelle kreuzt' },
  { name: 'Hysterese', default: 0, help: 'Erst über Schwelle + Hysterese/2 an, erst unter Schwelle − Hysterese/2 aus: Rauschen löst nicht mehrfach aus' }];

/** Ports des Fuzzy-Reglers: je „input“- bzw. „output“-Zeile einer (wie FuzzyBlock.Count im Kern) */
const fuzzyPorts = (r: Resolved, kind: string) =>
  Math.max(1, Math.min(16, (r.s?.Regler ?? '').split('\n').filter(l => new RegExp(`^\\s*${kind}\\s+\\S`, 'i').test(l)).length));
/** Signale (SG_-Zeilen) einer Botschaft im DBC-Text, leer: der ersten. Dieselbe Zählung wie CanBlock.Count im Kern (Simulation/CanBlocks.cs) */
export function canSignals(dbc: string, message: string): string[] {
  const want = message.trim().toLowerCase(), names: string[] = [];
  let inside = false, any = false;
  for (const line of dbc.split('\n')) {
    const bo = /^\s*BO_\s+\d+\s+([A-Za-z_]\w*)\s*:/.exec(line);
    if (bo) {
      if (any && inside) break;
      inside = want ? bo[1].toLowerCase() === want : !any;
      any ||= inside;
      continue;
    }
    const sg = inside && /^\s*SG_\s+(\S+)/.exec(line);
    if (sg) names.push(sg[1]);
  }
  return names;
}
const canPorts = (r: Resolved) => Math.max(1, Math.min(64, canSignals(r.s?.DBC ?? '', r.s?.Botschaft ?? '').length));
const canNames = (r: Resolved) => canSignals(r.s?.DBC ?? '', r.s?.Botschaft ?? '').join(', ') || 'keine Signale gefunden';

/** Einträge einer PDO-Abbildung („Index:Subindex Datentyp Name“ je Zeile, # Kommentar): Namen; Zählung wie CanopenMap.Count in C# */
export function canopenMapNames(text: string): string[] {
  return text.split('\n').map(l => l.replace(/#.*/, '').trim()).filter(Boolean).map(l => { const p = l.split(/\s+/); return p[2] ?? p[0]; });
}
/** Messwert zum Text im Block (hex, „0C“); dieselbe Tabelle liest der Kern (ObdBlocks.cs) */
export const obdPidOf = (text: unknown) => { const t = String(text ?? '').trim().replace(/h$/i, ''), n = /^[0-9a-f]+$/i.test(t) ? parseInt(t, 16) : -1; return obdPids.pids.find(p => parseInt(p.pid, 16) === n); };
const canopenPorts = (r: Resolved) => Math.max(1, Math.min(64, canopenMapNames(r.s?.Abbildung ?? '').length));
const canopenNames = (r: Resolved) => canopenMapNames(r.s?.Abbildung ?? '').join(', ') || 'Abbildung leer';
/** Vorgaben: TPDO 3 und RPDO 3 der Factory Control Unit (examples/canopen/FactoryControlUnit.eds) */
const FCU_TPDO3 = '6032:01 UNSIGNED32 CAN_TX_COUNT\n6032:02 UNSIGNED32 CAN_RX_COUNT';
const FCU_RPDO3 = '7028:01 UNSIGNED16 CONVEYOR_PWM\n7028:02 UNSIGNED16 COMPRESSOR_PWM';
const CANOPEN_PARAMS = (tpdo: boolean): ParamDef[] => [
  { name: 'Knoten', default: 32, help: 'Node-ID des Knotens (1 … 127); 32 (20h) ist die Factory Control Unit' },
  { name: 'PDO', default: 3, help: `${tpdo ? 'TPDO' : 'RPDO'}-Nummer 1 … 4 der vorbelegten Zuordnung (Kennung ${tpdo ? '180h' : '200h'} + 100h·(PDO−1) + Knoten)` },
  { name: 'COB_ID', default: 0, help: 'Andere Kennung (dezimal, z. B. 1056 für 420h); 0: vorbelegte Kennung aus Knoten und PDO' },
  { name: 'Abbildung', default: tpdo ? FCU_TPDO3 : FCU_RPDO3, code: true, help: 'Je Zeile ein Eintrag „Index:Subindex Datentyp Name“ (hex), in der Reihenfolge im PDO, zusammen höchstens 8 Byte. Die App CANopen kopiert sie aus der EDS (Knopf „Abbildung kopieren“). Siehe Hilfe „CANopen“' },
  { name: 'Kanal', default: '', coreText: true, help: 'Kanal im CAN-Hub (z. B. can0, virtuell0); leer: der erste Kanal' }];
/** Beispiel-DBC der CAN-Blöcke (wie in docs/can.md) */
export const CAN_DBC = `VERSION ""
BU_: Steuerung Motor
BO_ 256 Motor: 8 Motor
 SG_ Drehzahl : 0|16@1+ (0.25,0) [0|16383.75] "1/min" Steuerung
 SG_ Temp : 16|8@1- (1,-40) [-168|87] "°C" Steuerung
 SG_ Gang : 24|4@1+ (1,0) [0|15] "" Steuerung
BO_ 512 Sollwert: 8 Steuerung
 SG_ Drehzahl_Soll : 0|16@1+ (0.25,0) [0|16383.75] "1/min" Motor
BA_ "GenMsgCycleTime" BO_ 256 20;
BA_ "GenMsgCycleTime" BO_ 512 10;
VAL_ 256 Gang 0 "Leerlauf" 1 "Erster" 2 "Zweiter" 3 "Dritter" ;
`;
const CAN_PARAMS: ParamDef[] = [{ name: 'DBC', default: CAN_DBC, code: true, help: 'CAN-Datenbank im DBC-Format (Vector): BO_-Zeilen sind Botschaften, die SG_-Zeilen darunter ihre Signale. Eine .dbc-Datei mit einem Texteditor öffnen und den Inhalt hier einfügen. Siehe Hilfe „CAN und DBC“' },
  { name: 'Botschaft', default: 'Motor', coreText: true, help: 'Name der Botschaft (BO_) in der DBC; leer: die erste. Je Signal der Botschaft ein Port, in der Reihenfolge der SG_-Zeilen' },
  { name: 'Kanal', default: '', coreText: true, help: 'Kanal im CAN-Hub (z. B. can0, can1, virtuell0); leer: der erste Kanal. Ohne Adapter an diesem Kanal bleibt alles in der Simulation: Senden-Blöcke mit demselben Kanal kommen beim Empfangen an' }];

const FUZZY_PD = `// Fuzzy-PD-Regler: e Regelabweichung, de ihre Änderung, u Stellgröße
input e [-1 1]
  N trimf [-2 -1 0]
  Z trimf [-1 0 1]
  P trimf [0 1 2]
input de [-1 1]
  N trimf [-2 -1 0]
  Z trimf [-1 0 1]
  P trimf [0 1 2]
output u [-1 1]
  NB trimf [-1.5 -1 -0.5]
  N trimf [-1 -0.5 0]
  Z trimf [-0.5 0 0.5]
  P trimf [0 0.5 1]
  PB trimf [0.5 1 1.5]
if e is N and de is N then u is NB
if e is N and de is Z then u is N
if e is N and de is P then u is Z
if e is Z and de is N then u is N
if e is Z and de is Z then u is Z
if e is Z and de is P then u is P
if e is P and de is N then u is Z
if e is P and de is Z then u is P
if e is P and de is P then u is PB`;

/** Physikalischer Block: Signaleingänge zuerst, dann die linken Anschlüsse; Signalausgänge zuerst, dann die rechten */
const phys = (type: string, category: string, label: string, left: Domain[], right: Domain[], params: ParamDef[], signalIn = 0, signalOut = 0): BlockType =>
  ({ type, category, label, inputs: signalIn + left.length, outputs: signalOut + right.length, directFeedthrough: false, physical: { left, right }, params });
const MB = 'Physik: Mehrkörper', HY = 'Physik: Hydraulik', DL = 'Physik: Antriebsstrang';
/** Farben der Körper in der 3D-Ansicht (ui/mechanics-view.ts) */
export const MB_COLORS: [string, string][] = [['Grau', '#94a3b8'], ['Blau', '#3b82f6'], ['Rot', '#ef4444'], ['Grün', '#22c55e'], ['Gelb', '#eab308'], ['Orange', '#f97316']];
/** Blende: Q = Cd·A·√(2Δp/ρ), unter dem Übergangsdruck linear */
const HY_ORIFICE: ParamDef[] = [{ name: 'Flaeche', default: 10, help: 'Öffnungsfläche in mm² (verstellbar: bei Eingang 1)' }, { name: 'Cd', default: 0.7, help: 'Durchflusszahl' },
  { name: 'Dichte', default: 850, help: 'in kg/m³' }, { name: 'Uebergang', default: 0.1, help: 'Druckdifferenz in bar, unter der die Blende laminar (linear) rechnet' }];
const HY_CYLINDER: ParamDef[] = [{ name: 'Kolbenflaeche', default: 20, help: 'Fläche der Kolbenseite A in cm². Links die Kammern, rechts Stange und Gehäuse' },
  { name: 'Hub', default: 0.5, help: 'in m; an beiden Enden ein Anschlag' }, { name: 'x0', default: 0, help: 'Ausfahrweg bei t = 0 in m' },
  { name: 'Totvolumen', default: 0.05, help: 'Ölvolumen je Kammer bei eingefahrenem bzw. ausgefahrenem Kolben in L' },
  { name: 'Kompressionsmodul', default: 14000, help: 'β in bar' }, { name: 'Anschlagsteifigkeit', default: 1e8, help: 'in N/m' }, { name: 'Anschlagdaempfung', default: 1e5, help: 'in N·s/m' }];
const HY_MACHINE = (ports: string): ParamDef[] => [{ name: 'Foerdervolumen', default: 10, help: `in cm³ je Umdrehung; ${ports}` },
  { name: 'Leckleitwert', default: 0.01, help: 'innere Leckage in (L/min)/bar' }, { name: 'Wirkungsgrad', default: 1, help: 'hydraulisch-mechanisch, 0 bis 1' }];
/** Gelenk: Eingang Moment bzw. Kraft (frei lassen: 0), Ausgänge q und q̇, Feder und Dämpfer im Gelenk */
const MB_JOINT = (q: string, qd: string, k: string, b: string): ParamDef[] => [
  { name: 'q0', default: 0, help: `Gelenkkoordinate bei t = 0 in ${q}. Gelenke drehen bzw. schieben um bzw. längs z des Basisrahmens (links). Eingang: Moment bzw. Kraft, Ausgänge: q in ${q} und q̇ in ${qd}` },
  { name: 'qd0', default: 0, help: `Geschwindigkeit bei t = 0 in ${qd}` },
  { name: 'Federsteifigkeit', default: 0, help: `Feder im Gelenk in ${k}` }, { name: 'Ruhelage', default: 0, help: `Lage der entspannten Feder in ${q}` },
  { name: 'Daempfung', default: 0, help: `Dämpfung im Gelenk in ${b}` }];
const EL = 'Physik: Elektrik', ROT = 'Physik: Mechanik rotatorisch', TR = 'Physik: Mechanik translatorisch', WANDLER = 'Physik: Wandler';
const SOURCE_HELP = 'Plus rechts: setzt rechts gegen links auf den Wert; mit der Referenz links treibt sie das Netz rechts';
const FLOW_HELP = 'Fluss geht links hinein und rechts ins Netz hinaus; mit der Referenz links treibt sie das Netz rechts';
const SENSOR_HELP = 'Misst rechts gegen links. Ausgang ist ein Signal';

export const library: BlockType[] = [
  // ---- Quellen ------------------------------------------------------------------------------------
  { type: 'Sine', category: 'Quellen', label: 'Sinus', inputs: 0, outputs: 1, directFeedthrough: false,
    params: [{ name: 'Amplitude', default: 1, tunable: true }, { name: 'Frequenz_Hz', default: 1, tunable: true },
      { name: 'Phase_rad', default: 0 }, { name: 'Offset', default: 0, tunable: true }] },
  { type: 'Step', category: 'Quellen', label: 'Sprung', inputs: 0, outputs: 1, directFeedthrough: false,
    params: [{ name: 'Zeit', default: 1 }, { name: 'Endwert', default: 1, tunable: true }, { name: 'Anfangswert', default: 0 }] },
  { type: 'Ramp', category: 'Quellen', label: 'Rampe', inputs: 0, outputs: 1, directFeedthrough: false,
    params: [{ name: 'Steigung', default: 1, tunable: true }, { name: 'Startzeit', default: 0 }, { name: 'Anfangswert', default: 0 }] },
  { type: 'Pulse', category: 'Quellen', label: 'Puls', inputs: 0, outputs: 1, directFeedthrough: false,
    params: [{ name: 'Amplitude', default: 1, tunable: true }, { name: 'Periode', default: 2 }, { name: 'Breite_Prozent', default: 50 },
      { name: 'Verzoegerung', default: 0 }] },
  { type: 'RepeatingSequence', category: 'Quellen', label: 'Wiederholte Folge', inputs: 0, outputs: 1, directFeedthrough: false,
    params: [{ name: 'Zeiten', default: [0, 1, 2], help: 'Zeitpunkte in s, steigend, ab 0. Die letzte Zeit ist die Periode' },
      { name: 'Werte', default: [0, 1, 0], help: 'Werte zu den Zeitpunkten, dazwischen linear (Sägezahn, Dreieck, Treppe mit doppelten Zeiten)' }] },
  { type: 'SignalEditor', category: 'Quellen', label: 'Signalverlauf', inputs: 0, outputs: 1, directFeedthrough: false,
    params: [{ name: 'Zeiten', default: [0, 1, 2, 4, 5], help: 'Zeitpunkte in s, steigend (gleiche Zeit zweimal: Sprung). Im Eigenschaftenfenster mit der Maus zeichnen' },
      { name: 'Werte', default: [0, 0, 1, 1, 0], help: 'Werte zu den Zeitpunkten' },
      { name: 'Interpolation', default: 0, options: ['linear', 'Treppe (Wert bis zum nächsten Punkt halten)'] },
      { name: 'Ende', default: 0, options: ['letzten Wert halten', 'wiederholen (Periode = letzte Zeit)', '0'], help: 'Was nach dem letzten Punkt kommt' }] },
  { type: 'PwmGenerator', category: 'Quellen', label: 'PWM-Generator', inputs: 1, outputs: 1, directFeedthrough: true,
    params: [{ name: 'Frequenz_Hz', default: 10, tunable: true }, { name: 'Amplitude', default: 1, tunable: true },
      { name: 'Eingang', default: 0, options: ['Tastgrad 0 … 1', 'Tastgrad in %'], help: 'Am Eingang: Anteil der Periode, in dem der Ausgang die Amplitude hat' }] },
  { type: 'Constant', category: 'Quellen', label: 'Konstante', inputs: 0, outputs: 1, directFeedthrough: false,
    params: [{ name: 'Wert', default: 1, tunable: true }] },
  { type: 'Clock', category: 'Quellen', label: 'Zeit', inputs: 0, outputs: 1, directFeedthrough: false, params: [] },
  { type: 'Noise', category: 'Quellen', label: 'Rauschen', inputs: 0, outputs: 1, directFeedthrough: false,
    params: [{ name: 'Standardabweichung', default: 0.1, tunable: true }, { name: 'Mittelwert', default: 0 },
      { name: 'Abtastzeit', default: 0.01 }, { name: 'Startwert_Zufall', default: 1 }] },

  // ---- Mathematik ---------------------------------------------------------------------------------
  { type: 'Gain', category: 'Mathematik', label: 'Verstärkung', inputs: 1, outputs: 1, directFeedthrough: true,
    params: [{ name: 'K', default: 2, tunable: true }] },
  { type: 'Sum', category: 'Mathematik', label: 'Summe', inputs: r => (r.p.Vorzeichen3 ? 3 : 2), outputs: 1, directFeedthrough: true,
    params: [{ name: 'Vorzeichen2', default: -1, help: '+1 oder −1 für den zweiten Eingang' },
      { name: 'Vorzeichen3', default: 0, help: '0: zwei Eingänge. +1 oder −1: dritter Eingang mit diesem Vorzeichen (wie „+++“ oder „+-+“ in Simulink)' }] },
  // Runder Summierer: Eingänge auf dem Kreis (engine/sum-round.ts). Winkel: 0° oben, gegen den Uhrzeigersinn positiv
  { type: 'SumRound', category: 'Mathematik', label: 'Summe (rund)', inputs: r => { try { return sumSigns(r.s?.Operatoren ?? '+ -').length; } catch { return 0; } }, outputs: 1, directFeedthrough: true,
    params: [{ name: 'Operatoren', default: '+ -', coreText: true, help: 'Vorzeichen der Eingänge der Reihe nach, nur + und - (Leerzeichen egal), z. B. „+ -“ oder „+ + -“' },
      { name: 'Startwinkel', default: 90, help: 'Lage des ersten Eingangs in Grad: 0° oben, 90° links, 180° unten, 270° rechts (dort ist der Ausgang). Gezählt gegen den Uhrzeigersinn' },
      { name: 'Drehrichtung', default: 0, options: ['gegen den Uhrzeigersinn', 'im Uhrzeigersinn'], help: 'In welche Richtung die weiteren Eingänge folgen' },
      { name: 'Schrittwinkel', default: 90, help: 'Winkel zwischen zwei Eingängen in Grad. Vorgabe (90°, gegen den Uhrzeigersinn, „+ -“): + links, − unten wie im Standard-Regelkreis' }] },
  // Wie MATLAB Function: Code im Block, übersetzt im C#-Kern (dotnet/MatPerfekt.Compiler/Simulation/FunctionBlock.cs)
  { type: 'CsFunction', category: 'Mathematik', label: 'C#-Funktion', inputs: r => Math.max(0, Math.min(8, Math.round(r.p.Eingaenge))), outputs: r => Math.max(1, Math.min(8, Math.round(r.p.Ausgaenge))),
    directFeedthrough: r => Math.round(r.p.Eingaenge) > 0,
    params: [{ name: 'Code', default: 'y = u;', code: true, help: 'C#-Anweisungen. Eingänge u (bei mehreren u1, u2 …), Ausgänge y (y1, y2 …), Zeit t; Sin, Exp, Abs, Max … ohne Math davor. Ohne Gedächtnis zwischen den Schritten. Läuft nur in der Simulation' },
      { name: 'Eingaenge', default: 1, help: '0 bis 8 (0: Quelle, die nur von t abhängt)' }, { name: 'Ausgaenge', default: 1, help: '1 bis 8' }] },
  { type: 'Product', category: 'Mathematik', label: 'Produkt', inputs: 2, outputs: 1, directFeedthrough: true, params: [] },
  { type: 'Abs', category: 'Mathematik', label: 'Betrag', inputs: 1, outputs: 1, directFeedthrough: true, params: [] },
  { type: 'Sqrt', category: 'Mathematik', label: 'Wurzel', inputs: 1, outputs: 1, directFeedthrough: true, params: [] },
  { type: 'MathFcn', category: 'Mathematik', label: 'Mathematische Funktion', inputs: 1, outputs: 1, directFeedthrough: true,
    params: [{ name: 'Funktion', default: 0, options: ['sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'exp', 'ln', 'log10', 'u²', '1/u', 'sign', 'floor', 'ceil', 'round'], help: 'Winkel im Bogenmaß. ln, log10, 1/u: außerhalb des Definitionsbereichs NaN bzw. ±∞. floor/ceil/round: ab- bzw. aufrunden, round wie in Simulink (0,5 weg von 0), wie „Data Type Conversion“ mit Rundung' }] },
  { type: 'Switch', category: 'Mathematik', label: 'Umschalter', inputs: 3, outputs: 1, directFeedthrough: true,
    params: [{ name: 'Schwelle', default: 0, tunable: true }] },
  { type: 'MinMax', category: 'Mathematik', label: 'Minimum/Maximum', inputs: r => many(r.p.Eingaenge), outputs: 1, directFeedthrough: true,
    params: [{ name: 'Funktion', default: 0, options: ['min', 'max'] }, { name: 'Eingaenge', default: 2, help: '2 bis 8' }] },
  { type: 'Divide', category: 'Mathematik', label: 'Division', inputs: 2, outputs: 1, directFeedthrough: true, params: [] },
  { type: 'Statistics', category: 'Mathematik', label: 'Statistik', inputs: r => (r.p.Reset > 0 ? 2 : 1), outputs: 1, directFeedthrough: true,
    params: [{ name: 'Funktion', default: 0, options: ['Mittelwert', 'Effektivwert', 'Standardabweichung', 'Varianz'], help: 'Seit dem Start (oder dem letzten Rücksetzen), zeitgewichtet: Mittelwert = (1/t)·∫u dt, Effektivwert = √((1/t)·∫u² dt)' },
      { name: 'Reset', default: 0, check: true, help: 'Zweiter Eingang: solange ≠ 0, beginnt die Statistik neu' }] },
  { type: 'Extremum', category: 'Mathematik', label: 'Extremwert', inputs: r => (r.p.Reset > 0 ? 2 : 1), outputs: 1, directFeedthrough: true,
    params: [{ name: 'Funktion', default: 0, options: ['Maximum', 'Minimum', 'Spitze-Spitze'], help: 'Größter bzw. kleinster Wert seit dem Start (oder dem letzten Rücksetzen), Spitze-Spitze = Maximum − Minimum' },
      { name: 'Reset', default: 0, check: true, help: 'Zweiter Eingang: solange ≠ 0, beginnt die Suche neu' }] },

  // ---- Logik ---------------------------------------------------------------------------------------
  // Wahr ist 1, falsch 0; als Eingang gilt jeder Wert ungleich 0 als wahr
  { type: 'RelationalOperator', category: 'Logik', label: 'Vergleich', inputs: 2, outputs: 1, directFeedthrough: true,
    params: [{ name: 'Operator', default: 4, options: RELATIONS, help: 'Erster Eingang gegen den zweiten: 1, wenn die Beziehung gilt, sonst 0' }] },
  { type: 'CompareToConstant', category: 'Logik', label: 'Vergleich mit Konstante', inputs: 1, outputs: 1, directFeedthrough: true,
    params: [{ name: 'Operator', default: 5, options: RELATIONS }, { name: 'Konstante', default: 0, tunable: true }] },
  { type: 'LogicalOperator', category: 'Logik', label: 'Logikgatter', inputs: r => (r.p.Operator === 5 ? 1 : many(r.p.Eingaenge)), outputs: 1, directFeedthrough: true,
    params: [{ name: 'Operator', default: 0, options: ['AND', 'OR', 'XOR', 'NAND (AND negiert)', 'NOR (OR negiert)', 'NOT'], help: 'Namen nach IEC 61131-3. XOR: 1 bei einer ungeraden Zahl wahrer Eingänge' },
      { name: 'Eingaenge', default: 2, when: p => p.Operator !== 5, help: '2 bis 8' }] },
  { type: 'TruthTable', category: 'Logik', label: 'Wahrheitstabelle', inputs: r => Math.max(1, Math.min(4, Math.round(r.p.Eingaenge))), outputs: 1, directFeedthrough: true,
    params: [{ name: 'Eingaenge', default: 2, help: '1 bis 4' },
      { name: 'Tabelle', default: [0, 0, 0, 1], help: 'Ausgang je Eingangskombination, 2^n Werte; Eingang 1 ist das höchstwertige Bit: 00, 01, 10, 11 … (Vorgabe: AND)' }] },
  { type: 'RSFlipFlop', category: 'Logik', label: 'RS-Flip-Flop (RS/SR)', inputs: 2, outputs: 2, directFeedthrough: true,
    params: [{ name: 'Vorrang', default: 0, options: ['Rücksetzen (RS)', 'Setzen (SR)'], help: 'Was bei S = R = 1 gilt. Der vorrangige Eingang heißt nach IEC 61131-3 R1 bzw. S1' }, FF_START] },
  { type: 'DFlipFlop', category: 'Logik', label: 'D-Flip-Flop', inputs: 2, outputs: 2, directFeedthrough: true,
    params: [FF_START] },
  { type: 'JKFlipFlop', category: 'Logik', label: 'JK-Flip-Flop', inputs: 3, outputs: 2, directFeedthrough: true,
    params: [FF_START] },
  { type: 'Monoflop', category: 'Logik', label: 'Monoflop', inputs: 1, outputs: 1, directFeedthrough: true,
    params: [{ name: 'Dauer', default: 1, tunable: true, help: 'Länge des Impulses in s nach einer steigenden Flanke' },
      { name: 'Nachtriggerbar', default: 0, check: true, help: 'Eine Flanke während des Impulses verlängert ihn' }] },
  // Zeitglieder und Flankenerkennung nach IEC 61131-3 wie in der SPS (dotnet/MatPerfekt.Compiler/Simulation/IecBlocks.cs)
  { type: 'TON', category: 'Logik', label: 'Einschaltverzögerung (TON)', inputs: 1, outputs: 2, directFeedthrough: true,
    params: [{ name: 'PT', default: 1, tunable: true, help: 'Verzögerungszeit in s. Q (oben) wird 1, wenn IN ununterbrochen PT lang 1 war; kürzere Impulse werden ausgeblendet. ET (unten): abgelaufene Zeit in s, höchstens PT' }] },
  { type: 'TOF', category: 'Logik', label: 'Ausschaltverzögerung (TOF)', inputs: 1, outputs: 2, directFeedthrough: true,
    params: [{ name: 'PT', default: 1, tunable: true, help: 'Nachlaufzeit in s. Q (oben) wird mit IN sofort 1 und fällt PT nach dem Abfallen von IN ab; erneutes IN = 1 startet die Zeit neu. ET (unten): abgelaufene Zeit in s' }] },
  { type: 'TP', category: 'Logik', label: 'Impuls (TP)', inputs: 1, outputs: 2, directFeedthrough: true,
    params: [{ name: 'PT', default: 1, tunable: true, help: 'Impulslänge in s. Eine steigende Flanke an IN erzeugt einen Impuls der Länge PT an Q (oben), IN wird währenddessen nicht beachtet. ET (unten): abgelaufene Zeit in s' }] },
  { type: 'EdgeDetect', category: 'Logik', label: 'Flankenerkennung (R_TRIG/F_TRIG)', inputs: 1, outputs: 1, directFeedthrough: true,
    params: [{ name: 'Flanke', default: 0, options: ['steigend (R_TRIG)', 'fallend (F_TRIG)', 'beide'], help: 'Ausgang ist für genau einen Grundschritt (einen SPS-Zyklus) 1, wenn der Eingang so umschaltet' }] },
  { type: 'CTU', category: 'Logik', label: 'Aufwärtszähler (CTU)', inputs: 2, outputs: 2, directFeedthrough: true,
    params: [{ name: 'PV', default: 10, tunable: true, help: 'Vorgabewert. Jede steigende Flanke an CU (oben) zählt CV um 1 hoch, R (unten) = 1 setzt CV auf 0. Ausgänge: Q = 1, wenn CV ≥ PV; CV (unten) ist der Zählerstand' }] },
  { type: 'CTD', category: 'Logik', label: 'Abwärtszähler (CTD)', inputs: 2, outputs: 2, directFeedthrough: true,
    params: [{ name: 'PV', default: 10, tunable: true, help: 'Vorgabewert. LD (unten) = 1 lädt CV mit PV, jede steigende Flanke an CD (oben) zählt CV um 1 herunter. Ausgänge: Q = 1, wenn CV ≤ 0; CV (unten) ist der Zählerstand' }] },
  { type: 'CTUD', category: 'Logik', label: 'Auf- und Abwärtszähler (CTUD)', inputs: 4, outputs: 3, directFeedthrough: true,
    params: [{ name: 'PV', default: 10, tunable: true, help: 'Vorgabewert. Eingänge von oben: CU zählt auf, CD zählt ab (steigende Flanken), R setzt auf 0, LD lädt PV (R hat Vorrang). Ausgänge: QU = 1, wenn CV ≥ PV; QD = 1, wenn CV ≤ 0; CV ist der Zählerstand' }] },
  { type: 'Counter', category: 'Logik', label: 'Zähler', inputs: r => (r.p.Reset > 0 ? 2 : 1), outputs: 1, directFeedthrough: true,
    params: [{ name: 'Richtung', default: 0, options: ['aufwärts', 'abwärts'], help: 'Jede steigende Flanke am Eingang zählt um 1' },
      { name: 'Startwert', default: 0 }, { name: 'Modulo', default: 0, help: '0: ohne Grenze. Sonst zählt der Zähler 0 … Modulo − 1 im Kreis' },
      { name: 'Reset', default: 0, check: true, help: 'Zweiter Eingang: solange ≠ 0, steht der Zähler auf dem Startwert' }] },

  // Wie Stateflow (Teilmenge): Automat als Text, übersetzt im C#-Kern (dotnet/MatPerfekt.Compiler/Simulation/StateChart.cs)
  { type: 'StateChart', category: 'Logik', label: 'Zustandsautomat', inputs: r => Math.max(0, Math.min(8, Math.round(r.p.Eingaenge))),
    outputs: r => Math.max(1, Math.min(8, Math.round(r.p.Ausgaenge))) + (r.p.Zustand_ausgeben ? 1 : 0), directFeedthrough: r => Math.round(r.p.Eingaenge) > 0,
    params: [{ name: 'Diagramm', default: '// Zweipunktregler mit Mindestlaufzeit: u Temperatur in °C, y Heizung (0/1)\nvar schaltungen = 0;\nAus:\n  entry: y = 0;\nEin:\n  entry: y = 1; schaltungen = schaltungen + 1;\nAus -> Ein [u < 19]\nEin -> Aus [u > 21 && after(5)]', code: true,
      help: 'Zustände „Name:“ (der erste ist der Anfangszustand) mit „entry:“, „during:“, „exit:“ und C#-Anweisungen; Übergänge „A -> B [Bedingung] { Aktion; }“, geprüft in der Reihenfolge der Zeilen; after(s), before(s), et (Zeit im Zustand), t; Daten „var n = 0;“. Eingänge u (u1, u2 …), Ausgänge y (y1, y2 …) halten ihren Wert. Ein Schritt je Grundschritt. Läuft nur in der Simulation' },
      { name: 'Eingaenge', default: 1, help: '0 bis 8' }, { name: 'Ausgaenge', default: 1, help: '1 bis 8' },
      { name: 'Zustand_ausgeben', default: 0, check: true, help: 'Zusätzlicher letzter Ausgang: Nummer des aktiven Zustands (1 = erster)' }] },

  // Wie der Fuzzy Logic Controller (Mamdani): Regler als Text, gerechnet im C#-Kern (dotnet/MatPerfekt.Compiler/Simulation/FuzzyBlock.cs)
  { type: 'FuzzyLogic', category: 'Logik', label: 'Fuzzy-Regler', inputs: r => fuzzyPorts(r, 'input'), outputs: r => fuzzyPorts(r, 'output'), directFeedthrough: true,
    params: [{ name: 'Regler', default: FUZZY_PD, code: true,
      help: 'Je Eingang „input Name [min max]“, je Ausgang „output Name [min max]“ (in dieser Reihenfolge die Ports), darunter eingerückt die Zugehörigkeitsfunktionen „N trimf [a b c]“ (trimf, trapmf, gaussmf, gbellmf, sigmf, zmf, smf, pimf …); Regeln „if e is N and de is not P then u is NB (0.5)“. Einstellungen and min|prod, or max|probor, implication min|prod, aggregation max|sum|probor, defuzz centroid|bisector|mom|som|lom. Eingänge außerhalb des Bereichs zählen als Grenze. Dasselbe Format wie Fis.ToText() im Skript. Läuft nur in der Simulation' }] },

  // ---- Unstetigkeiten ---------------------------------------------------------------------------
  { type: 'Saturation', category: 'Unstetigkeiten', label: 'Begrenzung', inputs: 1, outputs: 1, directFeedthrough: true,
    params: [{ name: 'Min', default: -1, tunable: true }, { name: 'Max', default: 1, tunable: true }] },
  { type: 'DeadZone', category: 'Unstetigkeiten', label: 'Totzone', inputs: 1, outputs: 1, directFeedthrough: true,
    params: [{ name: 'Start', default: -0.5, tunable: true }, { name: 'Ende', default: 0.5, tunable: true }] },
  { type: 'Relay', category: 'Unstetigkeiten', label: 'Relais (Hysterese)', inputs: 1, outputs: 1, directFeedthrough: true,
    params: [{ name: 'Ein_ab', default: 0.1, tunable: true }, { name: 'Aus_ab', default: -0.1, tunable: true },
      { name: 'Wert_Ein', default: 1, tunable: true }, { name: 'Wert_Aus', default: 0, tunable: true }] },
  { type: 'ThreePoint', category: 'Unstetigkeiten', label: 'Dreipunktglied (Hysterese)', inputs: 1, outputs: 1, directFeedthrough: true,
    params: [{ name: 'Ansprechwert', default: 0.5, tunable: true, help: 'Ab |u| ≥ Ansprechwert schaltet der Ausgang auf +Wert bzw. −Wert' },
      { name: 'Hysterese', default: 0.1, tunable: true, help: 'Zurück auf 0 erst, wenn |u| unter Ansprechwert − Hysterese fällt' },
      { name: 'Wert', default: 1, tunable: true, help: 'Betrag des Ausgangs' }] },
  { type: 'Preload', category: 'Unstetigkeiten', label: 'Vorlast', inputs: 1, outputs: 1, directFeedthrough: true,
    params: [{ name: 'Vorlast', default: 0.5, tunable: true, help: 'y = u + Vorlast·sign(u): Sprung um ±Vorlast bei u = 0' }] },
  { type: 'Quantizer', category: 'Unstetigkeiten', label: 'Quantisierer', inputs: 1, outputs: 1, directFeedthrough: true,
    params: [{ name: 'Intervall', default: 0.5, tunable: true, help: 'y = Intervall·round(u/Intervall), Hälften vom Nullpunkt weg' }] },
  { type: 'Backlash', category: 'Unstetigkeiten', label: 'Lose (Getriebespiel)', inputs: 1, outputs: 1, directFeedthrough: true,
    params: [{ name: 'Totgang', default: 1, tunable: true, help: 'Breite des Spiels: der Ausgang folgt erst, wenn der Eingang um die halbe Breite weitergelaufen ist' },
      { name: 'Anfangswert', default: 0 }] },
  { type: 'RateLimiter', category: 'Unstetigkeiten', label: 'Steigungsbegrenzer', inputs: 1, outputs: 1, directFeedthrough: true,
    params: [{ name: 'Steigend', default: 1, tunable: true }, { name: 'Fallend', default: -1, tunable: true }] },

  { type: 'ActuatorRate', category: 'Unstetigkeiten', label: 'Stellglied Typ I (Anstiegsbegrenzung)', inputs: 1, outputs: 1, directFeedthrough: true,
    params: [STELLZEIT, ...STELLBEREICH] },
  { type: 'ActuatorMotor', category: 'Unstetigkeiten', label: 'Stellglied Typ II (Stellmotor)', inputs: 1, outputs: 1, states: 1, directFeedthrough: false,
    params: [STELLZEIT, ...STELLBEREICH] },
  { type: 'Comparator', category: 'Mathematik', label: 'Vergleichsglied (w − x)', inputs: 2, outputs: 1, directFeedthrough: true,
    params: [] },

  // ---- Signalführung (Vektorsignale) ---------------------------------------------------------------
  // Blöcke mit einem Vektor am Eingang rechnen elementweise; Scopes zeigen jedes Element als eigenen Kanal.
  { type: 'Mux', category: 'Signalführung', label: 'Mux', inputs: r => Math.max(2, Math.min(16, Math.round(r.p.Eingaenge))), outputs: 1, directFeedthrough: true,
    params: [{ name: 'Eingaenge', default: 2, help: '2 bis 16 Signale, auch Vektoren: werden zu einem Vektor zusammengefasst' }] },
  { type: 'Goto', category: 'Signalführung', label: 'Goto', inputs: 1, outputs: 0, directFeedthrough: true,
    params: [{ name: 'Name', default: 'A', help: 'Ein From mit demselben Namen gibt das Signal aus, ohne Leitung' },
      { name: 'Sichtbarkeit', default: 0, options: ['lokal', 'global'], help: 'Lokal: nur Froms auf derselben Ebene (Submodell). Global: im ganzen Modell' }] },
  { type: 'From', category: 'Signalführung', label: 'From', inputs: 0, outputs: 1, directFeedthrough: true,
    params: [{ name: 'Name', default: 'A', help: 'Name des Goto-Blocks' }] },
  { type: 'ManualSwitch', category: 'Signalführung', label: 'Handschalter', inputs: 2, outputs: 1, directFeedthrough: true,
    params: [{ name: 'Stellung', default: 0, tunable: true, options: ['oberer Eingang', 'unterer Eingang'], help: 'Doppelklick auf den Block schaltet um, auch während der Simulation' }] },
  { type: 'MultiportSwitch', category: 'Signalführung', label: 'Mehrfachschalter', inputs: r => 1 + Math.max(2, Math.min(7, Math.round(r.p.Eingaenge))), outputs: 1, directFeedthrough: true,
    params: [{ name: 'Eingaenge', default: 3, help: '2 bis 7 Dateneingänge' },
      { name: 'Zaehlung', default: 0, options: ['ab 1', 'ab 0'], help: 'Der oberste Eingang wählt: gerundet, außerhalb des Bereichs der erste bzw. letzte Dateneingang' }] },
  { type: 'Demux', category: 'Signalführung', label: 'Demux', inputs: 1, outputs: r => Math.max(2, Math.min(16, Math.round(r.p.Ausgaenge))), directFeedthrough: true,
    params: [{ name: 'Ausgaenge', default: 2, help: '2 bis 16: teilt den Vektor gleichmäßig auf (Breite 6 auf 3 Ausgänge: je 2)' }] },

  // ---- Kontinuierlich -----------------------------------------------------------------------------
  { type: 'Integrator', category: 'Kontinuierlich', inputs: r => (r.p.Reset > 0 ? 2 : 1), outputs: 1, states: 1, directFeedthrough: false,
    params: [{ name: 'Startwert', default: 0 },
      { name: 'Reset', default: 0, options: ['keiner', 'steigende Flanke', 'fallende Flanke', 'beide Flanken', 'Pegel ≠ 0'], help: 'Zweiter Eingang setzt den Integrator auf den Startwert zurück. Pegel: hält ihn dort, solange der Eingang ungleich 0 ist' }] },
  { type: 'Derivative', category: 'Kontinuierlich', label: 'Differenzierer du/dt', inputs: 1, outputs: 1, directFeedthrough: true,
    params: [] },
  { type: 'IntegratorLimited', category: 'Kontinuierlich', label: 'Integrator (begrenzt)', inputs: 1, outputs: 1, states: 1, directFeedthrough: false,
    params: [{ name: 'Startwert', default: 0 }, { name: 'Min', default: 0, help: 'Untere Grenze des Ausgangs' }, { name: 'Max', default: 1, help: 'Obere Grenze des Ausgangs' }] },
  { type: 'PT1', category: 'Kontinuierlich', inputs: 1, outputs: 1, states: 1, directFeedthrough: false,
    params: [{ name: 'K', default: 1, tunable: true }, { name: 'T', default: 0.5, tunable: true }] },
  { type: 'PT1T2', category: 'Kontinuierlich', label: 'PT1T2 (aperiodisch)', inputs: 1, outputs: 1, states: 2, directFeedthrough: false,
    params: [{ name: 'K', default: 1, tunable: true }, { name: 'T1', default: 1, tunable: true, help: 'Erste Zeitkonstante in s' },
      { name: 'T2', default: 0.2, tunable: true, help: 'Zweite Zeitkonstante in s' }] },
  { type: 'PT2', category: 'Kontinuierlich', label: 'PT2 (D, ω0)', inputs: 1, outputs: 1, states: 2, directFeedthrough: false,
    params: [{ name: 'K', default: 1, tunable: true }, { name: 'D', default: 0.3, tunable: true, help: 'Dämpfung: unter 1 schwingt die Sprungantwort über' },
      { name: 'w0', default: 2, tunable: true, help: 'Kennkreisfrequenz ω0 in 1/s: K·ω0²/(s² + 2·D·ω0·s + ω0²)' }] },
  { type: 'AsymPT1', category: 'Kontinuierlich', label: 'PT1 asymmetrisch', inputs: 1, outputs: 1, states: 1, directFeedthrough: false,
    params: [{ name: 'K', default: 1, tunable: true }, { name: 'T_auf', default: 0.5, tunable: true, help: 'Zeitkonstante in s, solange der Ausgang steigt (z. B. Heizen)' },
      { name: 'T_ab', default: 2, tunable: true, help: 'Zeitkonstante in s, solange er fällt (z. B. Abkühlen)' }, { name: 'Anfangswert', default: 0 }] },
  { type: 'LeadLag', category: 'Kontinuierlich', label: 'Lead-/Lag-Glied', inputs: 1, outputs: 1, states: 1, directFeedthrough: true,
    params: [{ name: 'K', default: 1, tunable: true }, { name: 'T1', default: 1, tunable: true, help: 'Zählerzeitkonstante: K·(1 + T1·s)/(1 + T2·s). T1 > T2: Vorhalt (Lead, PD-T1), T1 < T2: Verzögerung (Lag, PP-T1)' },
      { name: 'T2', default: 0.2, tunable: true, help: 'Nennerzeitkonstante in s, größer als 0' }] },
  { type: 'Allpass', category: 'Kontinuierlich', label: 'Allpass', inputs: 1, outputs: 1, states: r => (r.p.Ordnung === 1 ? 2 : 1), directFeedthrough: true,
    params: [{ name: 'Ordnung', default: 0, options: ['1. Ordnung (Typ I)', '2. Ordnung (Typ II)'], help: '(1 − T·s)/(1 + T·s) bzw. (1 − 2D·T·s + T²s²)/(1 + 2D·T·s + T²s²): Betrag 1, die Phase dreht bis −180° bzw. −360°. Die Sprungantwort läuft erst in die Gegenrichtung' },
      { name: 'T', default: 0.5, tunable: true, help: 'Zeitkonstante in s' }, { name: 'D', default: 0.7, tunable: true, when: p => p.Ordnung === 1, help: 'Dämpfung (Typ II)' }] },
  { type: 'DT1', category: 'Kontinuierlich', label: 'DT1 (Differenzierer)', inputs: 1, outputs: 1, states: 1, directFeedthrough: true,
    params: [{ name: 'K', default: 1, tunable: true }, { name: 'T', default: 0.01, tunable: true }] },
  { type: 'TransferFcn', category: 'Kontinuierlich', label: 'Übertragungsfunktion', inputs: 1, outputs: 1,
    states: tfStates,
    directFeedthrough: r => { try { const { b } = tfCoeffs(r.v.Zaehler, r.v.Nenner); return b[0] !== 0; } catch { return true; } },
    params: [{ name: 'Zaehler', default: [1], help: 'Koeffizienten in absteigenden Potenzen von s, z. B. 2 1 für 2s+1' },
      { name: 'Nenner', default: [1, 2, 1], help: 'z. B. 1 2 1 für s²+2s+1' }] },
  { type: 'ZeroPole', category: 'Kontinuierlich', label: 'Nullstellen/Pole', inputs: 1, outputs: 1,
    states: r => { try { return zpkTf(r).den.length - 1; } catch { return 0; } },
    directFeedthrough: r => { try { const { num, den } = zpkTf(r); return num.length === den.length; } catch { return true; } },
    params: [{ name: 'Nullstellen', default: [], help: 'Realteile der Nullstellen' }, { name: 'Nullstellen_Im', default: [], help: 'Imaginärteile (leer: alle reell). Ein Wert ungleich 0 steht für das konjugiert komplexe Paar' },
      { name: 'Pole', default: [-1, -2], help: 'Realteile der Pole' }, { name: 'Pole_Im', default: [], help: 'Imaginärteile, z. B. Pole −1 und Pole_Im 2 für −1 ± 2j' },
      { name: 'K', default: 2, tunable: true, help: 'K·(s − z₁)…/((s − p₁)…)' }] },
  { type: 'StateSpace', category: 'Kontinuierlich', label: 'Zustandsraum', inputs: 1, outputs: 1,
    states: r => r.v.B?.length ?? 0, directFeedthrough: r => (r.v.D?.[0] ?? 0) !== 0,
    params: SS_PARAMS('ẋ = A·x + B·u, y = C·x + D·u') },
  { type: 'Luenberger', category: 'Kontinuierlich', label: 'Beobachter (Luenberger)', inputs: 2, outputs: 1,
    states: r => r.v.B?.length ?? 0, directFeedthrough: false,
    params: [{ name: 'A', default: [0, 1, -2, -3], help: 'Modell der Strecke ẋ = A·x + B·u, y = C·x + D·u. A zeilenweise (n·n Werte). Eingänge: u (oben), Messung y (unten); Ausgang x̂ als Vektor (Demux)' },
      { name: 'B', default: [0, 1], help: 'n Werte' }, { name: 'C', default: [1, 0], help: 'n Werte' }, { name: 'D', default: [0], help: 'Durchgriff' },
      { name: 'L', default: [7, 9], help: 'Beobachterverstärkung (n Werte): x̂′ = A·x̂ + B·u + L·(y − C·x̂ − D·u). Aus der Polvorgabe: Place(A′, C′, Pole)′ im Command Window' },
      { name: 'Anfangszustand', default: [], help: 'x̂(0), leer: 0' }] },
  pidBlock('PID', 'PID-Regler', { name: 'N', default: 100, help: 'Filterkoeffizient des D-Anteils in 1/s. Wirkt höchstens bis 1/Schrittweite' }),
  pidBlock('PIDT1', 'PIDT1-Regler', { name: 'T1', default: 0.1, tunable: true, help: 'Verzögerung des D-Anteils in s. 0: so klein wie möglich (eine Schrittweite)' }, { Kd: 0.5, Tv: 0.25 }),
  { type: 'IndustrialPID', category: 'Kontinuierlich', label: 'Industrie-PID-Regler', inputs: 1, outputs: 1, states: 2, directFeedthrough: true,
    params: [{ name: 'Sollwert', default: 1, tunable: true, help: 'Sollwert w wie am Kompaktregler eingestellt. Eingang: Istwert x, Ausgang: Stellgröße u' },
      { name: 'Betriebsart', default: 0, tunable: true, options: ['Automatik', 'Hand'], help: 'Hand: u = Handwert. Umschalten in beide Richtungen ist stoßfrei (der I-Anteil folgt im Handbetrieb)' },
      { name: 'Handwert', default: 0, tunable: true, help: 'Stellgröße im Handbetrieb, auch Startwert des I-Anteils' },
      { name: 'Kp', default: 1, tunable: true },
      { name: 'Tn', default: 2, tunable: true, help: 'Nachstellzeit in s, 0: ohne I-Anteil' },
      { name: 'Tv', default: 0, tunable: true, help: 'Vorhaltzeit in s, 0: ohne D-Anteil. Der D-Anteil wirkt auf den Istwert: kein Stoß bei Sollwertsprüngen' },
      { name: 'T1', default: 0.1, tunable: true, when: p => p.Tv > 0, help: 'Verzögerung des D-Anteils in s' },
      { name: 'u_min', default: 0, tunable: true, help: 'Kleinste Stellgröße' }, { name: 'u_max', default: 100, tunable: true, help: 'Größte Stellgröße; an den Grenzen hält der I-Anteil an (Anti-Windup)' },
      { name: 'Wirkungssinn', default: 0, options: ['normal (u steigt, wenn x < w)', 'invers (u steigt, wenn x > w, z. B. Kühlen)'] }] },
  { type: 'TransportDelay', category: 'Kontinuierlich', label: 'Totzeit', inputs: 1, outputs: 1,
    directFeedthrough: r => !(r.p.Totzeit > 0),
    params: [{ name: 'Totzeit', default: 0.5 }, { name: 'Anfangswert', default: 0 }] },
  { type: 'PTn', category: 'Kontinuierlich', label: 'PTn (T_E, T_B)', inputs: 1, outputs: 1, states: ptnStates, directFeedthrough: false,
    params: [{ name: 'K', default: 1, tunable: true, help: 'Verstärkung (Endwert der Sprungantwort)' },
      { name: 'Eingabe', default: 0, options: ['T_E und T_B', 'n und T'], help: 'Aus Ersatztotzeit und Ausgleichszeit der Wendetangente (Strejc) oder direkt Ordnung und Zeitkonstante' },
      { name: 'T_E', default: 1, help: 'Ersatztotzeit T_E in s (Wendetangente schneidet die Nulllinie)', when: p => p.Eingabe !== 1 },
      { name: 'T_B', default: 5, help: 'Ausgleichszeit T_B in s (Wendetangente von 0 bis zum Endwert)', when: p => p.Eingabe !== 1 },
      { name: 'n', default: 3, help: 'Ordnung: n gleiche PT1-Glieder in Reihe', when: p => p.Eingabe === 1 },
      { name: 'T', default: 1, help: 'Zeitkonstante je PT1-Glied in s', when: p => p.Eingabe === 1 },
      { name: 'Totzeit', default: 0, help: 'Zusätzliche Totzeit in s', when: p => p.Eingabe === 1 }] },

  // ---- Diskret ------------------------------------------------------------------------------------
  { type: 'UnitDelay', category: 'Diskret', label: 'Verzögerung z⁻¹', inputs: 1, outputs: 1, directFeedthrough: false,
    params: [{ name: 'Abtastzeit', default: 0.1 }, { name: 'Anfangswert', default: 0 }] },
  { type: 'ZOH', category: 'Diskret', label: 'Halteglied', inputs: 1, outputs: 1, directFeedthrough: true,
    params: [{ name: 'Abtastzeit', default: 0.1 }] },
  { type: 'SampleHold', category: 'Diskret', label: 'Abtast-/Halteglied (gesteuert)', inputs: 2, outputs: 1, directFeedthrough: true,
    params: [{ name: 'Modus', default: 0, options: ['folgen, solange s ≠ 0 (Track & Hold)', 'abtasten bei steigender Flanke von s'], help: 'Eingänge: u (oben) und Steuersignal s (unten). Sonst hält der Ausgang den letzten Wert' },
      { name: 'Anfangswert', default: 0 }] },
  { type: 'RateTransition', category: 'Diskret', label: 'Rate Transition', inputs: 1, outputs: 1, directFeedthrough: true,
    params: [{ name: 'Abtastzeit', default: 0.1, help: 'Abtastzeit des Ausgangs in s. Schnell → langsam: tastet ab und hält; langsam → schnell: hält den letzten Wert' }] },
  { type: 'DiscreteIntegrator', category: 'Diskret', label: 'Diskreter Integrator', inputs: 1, outputs: 1, directFeedthrough: false,
    params: [{ name: 'K', default: 1, tunable: true }, { name: 'Abtastzeit', default: 0.1 }, { name: 'Anfangswert', default: 0 }] },
  { type: 'DiscretePID', category: 'Diskret', label: 'Diskreter PID-Regler', inputs: r => (r.p.Eingang === 1 ? 2 : 1), outputs: 1, directFeedthrough: true,
    params: [EINGANG,
      { name: 'Kp', default: 2, tunable: true },
      { name: 'Ki', default: 1, tunable: true },
      { name: 'Kd', default: 0, tunable: true },
      { name: 'N', default: 10, tunable: true, help: 'Filterkoeffizient des D-Anteils in 1/s. Bei Vorwärts-Euler stabil nur mit N·Abtastzeit < 2' },
      WEIGHT_B, WEIGHT_C,
      { name: 'Abtastzeit', default: 0.1, help: 'Abtastzeit Ts in s. Zwischen den Abtastzeitpunkten hält der Regler die Stellgröße' },
      { name: 'Methode', default: 0, options: ['Vorwärts-Euler', 'Rückwärts-Euler', 'Trapez (Tustin)'], help: 'Diskretisierung von I-Anteil und D-Filter: Ts/(z−1), Ts·z/(z−1) oder Ts/2·(z+1)/(z−1)' },
      { name: 'Begrenzung', default: 0, check: true, help: 'Stellgröße auf u_min … u_max begrenzen' },
      { name: 'u_min', default: -10, tunable: true, when: p => p.Begrenzung === 1, help: 'Kleinste Stellgröße' },
      { name: 'u_max', default: 10, tunable: true, when: p => p.Begrenzung === 1, help: 'Größte Stellgröße' },
      { name: 'AntiWindup', default: 1, options: ['keiner', 'Clamping (I-Anteil anhalten)', 'Back-Calculation (zurückrechnen)'], when: p => p.Begrenzung === 1 },
      { name: 'Kb', default: 1, tunable: true, when: p => p.Begrenzung === 1 && p.AntiWindup === 2, help: 'Rückführverstärkung der Back-Calculation in 1/s, üblich etwa Ki/Kp' }] },

  { type: 'Lookup', category: 'Unstetigkeiten', label: 'Kennlinie', inputs: 1, outputs: 1, directFeedthrough: true,
    params: [{ name: 'X', default: [0, 1], help: 'Stützpunkte x, streng steigend (Tabelle unten, CSV-Import)' }, { name: 'Y', default: [0, 1], help: 'Werte an den Stützpunkten' },
      { name: 'Interpolation', default: 0, options: INTERPOLATION }, { name: 'Extrapolation', default: 0, options: EXTRAPOLATION, help: 'Außerhalb der Stützpunkte: letzten Wert halten oder den Randabschnitt verlängern' }] },

  { type: 'DiscreteTransferFcn', category: 'Diskret', label: 'Diskrete Übertragungsfunktion', inputs: 1, outputs: 1,
    directFeedthrough: r => { try { const { b } = tfCoeffs(r.v.Zaehler, r.v.Nenner); return b[0] !== 0; } catch { return true; } },
    params: [{ name: 'Zaehler', default: [0.2], help: 'Koeffizienten in absteigenden Potenzen von z, z. B. 1 0 für z' },
      { name: 'Nenner', default: [1, -0.8], help: 'z. B. 1 −0.8 für z − 0,8' }, { name: 'Abtastzeit', default: 0.1 }] },
  { type: 'DiscreteStateSpace', category: 'Diskret', label: 'Diskreter Zustandsraum', inputs: 1, outputs: 1,
    directFeedthrough: r => (r.v.D?.[0] ?? 0) !== 0,
    params: [...SS_PARAMS('x(k+1) = A·x(k) + B·u(k), y(k) = C·x(k) + D·u(k)'), { name: 'Abtastzeit', default: 0.1 }] },
  { type: 'RecursiveArx', category: 'Diskret', label: 'Online-Identifikation (RLS)', inputs: 2, outputs: 2, directFeedthrough: true,
    params: [{ name: 'na', default: 2, help: 'Ordnung von A(q): Zahl der Koeffizienten a1 … ana (0 bis 10). Eingänge: u (oben), y (unten)' },
      { name: 'nb', default: 2, help: 'Zahl der Koeffizienten b1 … bnb (1 bis 10)' }, { name: 'nk', default: 1, help: 'Totzeit in Abtastschritten' },
      { name: 'Vergessensfaktor', default: 1, tunable: true, help: 'λ: 1 gewichtet alles gleich, 0,98 vergisst nach etwa 50 Schritten (für langsam veränderliche Strecken)' },
      { name: 'P0', default: 1e4, help: 'Anfangskovarianz P(0) = P0·I: groß, wenn die Startwerte unsicher sind' },
      { name: 'Startwerte', default: [], help: 'θ(0) = a1 … ana b1 … bnb, leer: 0' }, { name: 'Abtastzeit', default: 0.1 }] },
  { type: 'KalmanFilter', category: 'Diskret', label: 'Kalman-Filter', inputs: 2, outputs: 2, directFeedthrough: true,
    params: [{ name: 'A', default: [1, 0.1, 0, 1], help: 'Zeitdiskretes Modell x[k+1] = A·x + B·u + w, y = C·x + D·u + v. A zeilenweise (n·n Werte). Eingänge: u (oben), Messung y (unten); Ausgänge x̂ (Vektor) und ŷ' },
      { name: 'B', default: [0, 0.1], help: 'n Werte' }, { name: 'C', default: [1, 0], help: 'n Werte' }, { name: 'D', default: [0], help: 'Durchgriff' },
      { name: 'Q', default: [0.01], help: 'Kovarianz des Prozessrauschens w: eine Zahl (mal Einheitsmatrix) oder n·n Werte zeilenweise' },
      { name: 'R', default: 1, help: 'Varianz des Messrauschens v' },
      { name: 'x0', default: [], help: 'Anfangsschätzung x̂(0), leer: 0' }, { name: 'P0', default: [1], help: 'Anfangskovarianz: eine Zahl (mal Einheitsmatrix) oder n·n Werte' },
      { name: 'Form', default: 0, options: ['zeitvariant (P mitrechnen)', 'stationär (feste Verstärkung)'], help: 'Zeitvariant startet mit P0 und wird schneller sicher; stationär nimmt gleich die Verstärkung des eingeschwungenen Filters (wie Kalman im Skript)' },
      { name: 'Abtastzeit', default: 0.1 }] },
  { type: 'Mpc', category: 'Diskret', label: 'MPC-Regler', inputs: 2, outputs: 1, directFeedthrough: true,
    params: [{ name: 'Zaehler', default: [2], help: 'Streckenmodell, mit dem der Regler vorhersagt: Zähler (absteigende Potenzen), Zählergrad kleiner als Nennergrad. Eingänge: Messung y (oben), Sollwert r (unten); Ausgang: Stellgröße u' },
      { name: 'Nenner', default: [1, 3, 2] },
      { name: 'Modell', default: 0, options: ['in s (wird mit Halteglied diskretisiert)', 'in z (schon zeitdiskret)'] },
      { name: 'p', default: 10, help: 'Prädiktionshorizont: so viele Abtastschritte sagt der Regler voraus' },
      { name: 'm', default: 2, help: 'Stellhorizont: so viele Stellgrößenänderungen plant er (1 … p), danach hält u' },
      { name: 'GewichtY', default: 1, help: 'Gewicht der Regelabweichung' },
      { name: 'GewichtDu', default: 0.1, help: 'Gewicht der Stellgrößenänderung: größer = ruhiger und langsamer' },
      { name: 'GewichtU', default: 0, help: 'Gewicht der Stellgröße selbst (> 0 lässt eine bleibende Abweichung)' },
      { name: 'UMin', default: [], help: 'Untere Grenze von u (hart), leer: keine' }, { name: 'UMax', default: [], help: 'Obere Grenze von u (hart), leer: keine' },
      { name: 'DuMin', default: [], help: 'Kleinste Änderung je Schritt (hart), leer: keine' }, { name: 'DuMax', default: [], help: 'Größte Änderung je Schritt (hart), leer: keine' },
      { name: 'YMin', default: [], help: 'Untere Grenze von y (weich: wird nur verletzt, wenn es nicht anders geht), leer: keine' },
      { name: 'YMax', default: [], help: 'Obere Grenze von y (weich), leer: keine' },
      { name: 'Abtastzeit', default: 0.1 }] },
  { type: 'AdcSampling', category: 'Diskret', label: 'Rauschen durch Abtasten', inputs: 1, outputs: 1, directFeedthrough: true,
    params: [{ name: 'Min', default: 0, help: 'Kleinster Wert, den der Wandler misst' }, { name: 'Max', default: 10, help: 'Größter Wert' },
      { name: 'Bits', default: 12, help: 'Auflösung des Wandlers: 2^Bits Stufen' }, { name: 'Abtastintervall', default: 0.01, help: 'In s' }] },

  // ---- Senken -------------------------------------------------------------------------------------
  { type: 'Scope', category: 'Senken', inputs: r => Math.max(1, Math.min(8, Math.round(r.p.Eingaenge))), outputs: 0, directFeedthrough: true,
    params: [{ name: 'Eingaenge', default: 4, help: '1 bis 8 Signale' },
      { name: 'Achsen', default: 0, options: ['gemeinsam', 'je Eingang'], help: 'Alle Signale in einem Diagramm oder jeder Eingang in einem eigenen, untereinander mit gleicher Zeitachse' },
      { name: 'Zeitfenster', default: 0, tunable: true, help: 'Nur die letzten so vielen Sekunden zeigen, die Zeitachse rollt mit (wie „Time span“ in Simulink). 0: alles, bei Stoppzeit inf die letzten 10 s. Im Scope-Fenster schnell umschaltbar' }] },
  // Phasenporträt, Lissajous-Figur, Ortskurve: y über x, Doppelklick öffnet das Fenster
  { type: 'XYGraph', category: 'Senken', label: 'XY-Graph', inputs: 2, outputs: 0, directFeedthrough: true,
    params: [{ name: 'Gleich_skaliert', default: 0, check: true, help: 'Beide Achsen gleich viele Einheiten je Pixel: Kreise bleiben rund' }] },
  // Anzeigen wie in BORIS: zeigen den Wert am Ende, beim schrittweisen Simulieren den des Schritts, in Echtzeit laufend
  // Trigger wie beim Oszilloskop: Flanke am Eingang startet oder beendet den Lauf (engine/trigger.ts)
  { type: 'TriggerStart', category: 'Senken', label: 'Trigger Start', inputs: 1, outputs: 0, directFeedthrough: true, record: true, params: [...TRIGGER,
    { name: 'Vorlauf', default: 0, help: 'So viele Sekunden vor der Flanke bleiben erhalten. Bis zur Flanke wartet der Lauf, Anzeigen laufen schon mit' }] },
  { type: 'TriggerStop', category: 'Senken', label: 'Trigger Stop', inputs: 1, outputs: 0, directFeedthrough: true, record: true, params: [...TRIGGER,
    { name: 'Nachlauf', default: 0, help: 'So viele Sekunden nach der Flanke endet der Lauf' }] },
  { type: 'StopSimulation', category: 'Senken', label: 'Simulation beenden', inputs: 1, outputs: 0, directFeedthrough: true, record: true, params: [] },
  { type: 'Terminator', category: 'Senken', label: 'Abschluss (Terminator)', inputs: 1, outputs: 0, directFeedthrough: true, params: [] },
  { type: 'Display', category: 'Senken', label: 'Anzeige', inputs: 1, outputs: 0, directFeedthrough: true, record: true,
    params: [{ name: 'Stellen', default: 3, help: 'Nachkommastellen' }, { name: 'Einheit', default: '', help: 'Text hinter der Zahl, z. B. m oder V' }] },
  { type: 'Bargraph', category: 'Senken', label: 'Bargraph', inputs: 1, outputs: 0, directFeedthrough: true, record: true,
    params: [{ name: 'Min', default: 0, help: 'Wert bei leerem Balken' }, { name: 'Max', default: 1, help: 'Wert bei vollem Balken' }] },
  { type: 'Lamp', category: 'Senken', label: 'Lampe (LED)', inputs: 1, outputs: 0, directFeedthrough: true, record: true,
    params: [{ name: 'Schwelle', default: 0.5, help: 'Leuchtet ab diesem Wert' }, { name: 'Farbe', default: 0, options: ['Grün', 'Rot', 'Gelb', 'Blau'] }] },
  { type: 'Spectrum', category: 'Senken', label: 'FFT (Spektrum)', inputs: 1, outputs: 0, directFeedthrough: true, record: true,
    params: [{ name: 'Start', default: 0, help: 'Erst ab dieser Zeit in s auswerten, z. B. nach dem Einschwingen' },
      { name: 'Fenster', default: 1, options: WINDOWS, help: 'Hann dämpft den Leckeffekt, Rechteck trifft Amplituden auf den Frequenzstützen genau' },
      { name: 'Skala', default: 0, options: SCALES }] },
  { type: 'ToWorkspace', category: 'Workspace', label: 'To Workspace', inputs: 1, outputs: 0, directFeedthrough: true, record: true,
    params: [{ name: 'Variable', default: 'simout', help: 'Name der Variablen im Workspace. Skripte lesen sie mit simout.T und simout.Y' }] },
  { type: 'FromWorkspace', category: 'Workspace', label: 'From Workspace', inputs: 0, outputs: 1, directFeedthrough: false,
    params: [{ name: 'Daten', default: [0, 0, 1, 1], help: 'Variable mit einer Zeitreihe oder einer Matrix [t y], oder Wertepaare t y t y …' }] },

  { type: 'VariableValue', category: 'Quellen', label: 'Variable Value', inputs: 0, outputs: 1, directFeedthrough: false,
    params: [{ name: 'Startwert', default: 1, tunable: true }, { name: 'Min', default: 0, tunable: true }, { name: 'Max', default: 10, tunable: true },
      { name: 'Skalierung', default: 0, tunable: true, options: ['linear', 'logarithmisch'] },
      { name: 'Schrittweite', default: 0.1, tunable: true, help: 'Je Tastendruck. Logarithmisch in Dekaden: 0.1 ändert den Wert um 26 %' },
      { name: 'TasteAuf', default: '', tunable: true, key: true }, { name: 'TasteAb', default: '', tunable: true, key: true }] },
  { type: 'Toggle', category: 'Quellen', label: 'Schalter (Toggle)', inputs: 0, outputs: 1, directFeedthrough: false,
    params: [{ name: 'Startwert', default: 0, tunable: true, options: ['Aus', 'Ein'], help: 'Stellung beim Start. Im Lauf schaltet ein Klick auf den Block um, auch auf dem Gerät' },
      { name: 'Ein', default: 1, help: 'Ausgang in Stellung „Ein“' }, { name: 'Aus', default: 0, help: 'Ausgang in Stellung „Aus“' },
      { name: 'Taste', default: '', tunable: true, key: true, help: 'Taste zum Umschalten' }] },

  // ---- Submodelle (engine/submodel.ts) --------------------------------------------------------------
  // Ein- und Ausgang reichen beim Rechnen nur durch. Den Block "Submodell" gibt es dann nicht mehr.
  { type: 'Submodel', category: 'Submodelle', label: 'Submodell', inputs: 0, outputs: 0, directFeedthrough: true, params: [] },
  { type: 'SubIn', category: 'Submodelle', label: 'Submodelleingang', inputs: 1, outputs: 1, directFeedthrough: true,
    params: [{ name: 'Nummer', default: 1, help: 'Reihenfolge der Eingänge am Submodell' }] },
  { type: 'SubOut', category: 'Submodelle', label: 'Ausgang (Outport)', inputs: 1, outputs: 1, directFeedthrough: true,
    params: [{ name: 'Nummer', default: 1, help: 'Reihenfolge der Ausgänge am Submodell. Im obersten Modell kommt das Signal nach dem Lauf als Variable mit dem Namen des Blocks in den Workspace (Outport-Logging)' }] },

  // ---- Hardware -----------------------------------------------------------------------------------
  // Mit dem Gerät verbunden sind sie nur in Echtzeit (engine/realtime.ts). Sonst liefern Eingänge den Testwert, Ausgänge werden aufgezeichnet.
  { type: 'DigitalIn', category: 'Hardware', label: 'Digitaler Eingang', inputs: 0, outputs: 1, directFeedthrough: false,
    range: 'Ausgang 0 oder 1 (nach Invertierung)',
    params: [{ name: 'Pin', default: 1, help: 'GPIO 0 ist der BOOT-Taster: gedrückt = 0 (low-aktiv), Pull-up ist dort immer an' }, { name: 'Pull', default: 0, options: ['keiner', 'Pull-up', 'Pull-down'] },
      { name: 'Invertiert', default: 0, options: ['nein', 'ja (low-aktiv)'], help: 'ja: Pegel 0 liefert 1, z. B. damit ein Taster gegen Masse gedrückt 1 ist' }, TEST] },
  { type: 'DigitalOut', category: 'Hardware', label: 'Digitaler Ausgang', inputs: 1, outputs: 0, directFeedthrough: true, record: true,
    range: 'Eingang ab 0,5: an (3,3 V), darunter aus',
    params: [{ name: 'Pin', default: 1, help: 'Ab 0.5 ist der Ausgang an' }] },
  { type: 'AnalogIn', category: 'Hardware', label: 'Analoger Eingang', inputs: 0, outputs: 1, directFeedthrough: false,
    range: 'Messwert 0 … 4095 (12 Bit), linear umgerechnet auf Min … Max (Standard: 0 … 4095)',
    params: [{ name: 'Pin', default: 1 }, { name: 'Min', default: 0, tunable: true, help: 'Ausgabe beim Messwert 0' }, { name: 'Max', default: 4095, tunable: true, help: 'Ausgabe beim Messwert 4095' },
      { ...TEST, help: 'Messwert 0 bis 4095, wenn kein Gerät mitläuft' }] },
  { type: 'EncoderIn', category: 'Hardware', label: 'Inkrementalgeber', inputs: 0, outputs: 1, directFeedthrough: false,
    range: 'Ausgang Zählerstand · Faktor; der Zählerstand zählt vierfach und wird bei Rückwärtsdrehen negativ',
    params: [{ name: 'PinA', default: 4, help: 'Spur A. Pull-ups sind eingeschaltet (Geber mit offenem Kollektor)' }, { name: 'PinB', default: 5, help: 'Spur B. Dreht der Geber falsch herum: A und B tauschen oder Faktor negativ' },
      { name: 'Faktor', default: 1, tunable: true, help: 'Ausgang = Zählerstand · Faktor. Gezählt wird vierfach: bei 100 Strichen je Umdrehung ergibt 360/400 den Winkel in Grad' },
      { ...TEST, help: 'Zählerstand, wenn kein Gerät mitläuft' }] },
  // Drehzahl aus einem Pulsgeber (Tacho): das Gerät zählt steigende Flanken, der Block rechnet je Schritt die Drehzahl aus
  { type: 'PulseIn', category: 'Hardware', label: 'Drehzahl (Pulszähler)', inputs: 0, outputs: 1, directFeedthrough: false,
    range: 'Ausgang Drehzahl in 1/min: Pulse seit dem letzten Schritt / Pulse je Umdrehung / Schrittweite · 60',
    params: [{ name: 'Pin', default: 2, help: 'Arduino Mega: D2, D3, D18 bis D21 (externe Interrupts). Steigende Flanke, Pull-up an' },
      { name: 'PulseJeUmdrehung', default: 1, help: 'Pulse des Gebers je Umdrehung' },
      { ...TEST, help: 'Drehzahl in 1/min, wenn kein Gerät mitläuft' }] },
  { type: 'PwmOut', category: 'Hardware', label: 'PWM-Ausgang', inputs: 1, outputs: 0, directFeedthrough: true, record: true,
    range: 'Eingang 0 … 4095 (12 Bit): 0 aus, 4095 dauernd an; gerundet, außerhalb begrenzt. Arduino Mega mit Standardfrequenz: auf 8 Bit (0 … 255) gerundet wie analogWrite',
    params: [{ name: 'Pin', default: 1, help: 'Eingang 0 bis 4095, 4095 ist dauernd an' },
      { name: 'Frequenz', default: 0, help: `In Hz. 0: Standard des Boards (Arduino Mega: wie analogWrite, 490 Hz, an D4 und D13 977 Hz; sonst ${PWM_HZ} Hz). Je nach Gerät teilen sich mehrere Ausgänge eine Frequenz` }] },
  // Modellbau-Servo: Puls alle 20 ms, Breite linear zwischen MinPuls (0°) und MaxPuls (180°)
  { type: 'Servo', category: 'Hardware', label: 'Modellbau-Servo', inputs: 1, outputs: 0, directFeedthrough: true, record: true,
    range: r => `0 … 180° → ${ms(r.p.MinPuls)} … ${ms(r.p.MaxPuls)} ms, alle 20 ms (50 Hz); auf ganze Grad gerundet, begrenzt`,
    params: [{ name: 'Pin', default: SERVO_PIN, help: 'Signalleitung des Servos (meist gelb oder weiß). Versorgung (rot, 5 V) besser nicht vom Board: Servos ziehen beim Anlaufen über 500 mA' },
      { name: 'MinPuls', default: SERVO_US.min, help: `Pulsbreite in µs bei 0°. Standard ${SERVO_US.min} … ${SERVO_US.max} µs wie die Arduino-Servo-Bibliothek (write(Winkel)) und Simulink. Brummt das Servo am Anschlag, den Bereich verkleinern (oft 1000 … 2000 µs für ±45°)` },
      { name: 'MaxPuls', default: SERVO_US.max, help: 'Pulsbreite in µs bei 180°. Kleiner als MinPuls dreht die Richtung um' }] },
  // CAN (Simulation/CanBlocks.cs): Ohne Adapter kommt beim Empfangen an, was im selben Modell gesendet wird; in Echtzeit
  // bringt ein CAN-Adapter (CANable, hw/can.ts) die Botschaften vom Bus. Läuft nur in der Simulation, nicht auf dem Gerät.
  { type: 'CanReceive', category: 'Hardware', label: 'CAN empfangen', inputs: 0, outputs: r => canPorts(r) + (r.p.Zaehler_ausgeben ? 1 : 0), directFeedthrough: false,
    range: r => `Ausgänge: ${canNames(r)}${r.p.Zaehler_ausgeben ? ', Zähler' : ''} (physikalische Werte der neuesten Botschaft)`,
    params: [...CAN_PARAMS, { name: 'Anfangswert', default: 0, help: 'Ausgänge, bis die erste Botschaft kommt' },
      { name: 'Zaehler_ausgeben', default: 0, check: true, help: 'Zusätzlicher letzter Ausgang: Zahl der bisher empfangenen Botschaften (zeigt, ob noch welche kommen)' }] },
  { type: 'CanSend', category: 'Hardware', label: 'CAN senden', inputs: r => canPorts(r), outputs: 0, directFeedthrough: true,
    range: r => `Eingänge: ${canNames(r)}; gerundet und auf den darstellbaren Rohwert begrenzt`,
    params: [...CAN_PARAMS.map(p => p.name === 'Botschaft' ? { ...p, default: 'Sollwert' } : p),
      { name: 'Periode', default: 0, help: 'Abstand der Sendungen in s. 0: Zykluszeit aus der DBC (GenMsgCycleTime), ohne die jeder Schritt' }] },
  // CANopen (Simulation/CanopenBlocks.cs, docs/canopen.md): PDOs nach einer Abbildung, SDO lesen zyklisch. Nur Simulation.
  { type: 'CanopenPdoReceive', category: 'Hardware', label: 'CANopen PDO empfangen', inputs: 0, outputs: r => canopenPorts(r) + (r.p.Zaehler_ausgeben ? 1 : 0), directFeedthrough: false,
    range: r => `Ausgänge: ${canopenNames(r)}${r.p.Zaehler_ausgeben ? ', Zähler' : ''} (Werte des neuesten TPDO)`,
    params: [...CANOPEN_PARAMS(true), { name: 'Anfangswert', default: 0, help: 'Ausgänge, bis das erste PDO kommt' },
      { name: 'Zaehler_ausgeben', default: 0, check: true, help: 'Zusätzlicher letzter Ausgang: Zahl der bisher empfangenen PDOs' }] },
  { type: 'CanopenPdoSend', category: 'Hardware', label: 'CANopen PDO senden', inputs: r => canopenPorts(r), outputs: 0, directFeedthrough: true,
    range: r => `Eingänge: ${canopenNames(r)}; ganzzahlige Typen gerundet und begrenzt. Der Knoten übernimmt RPDOs nur in OPERATIONAL`,
    params: [...CANOPEN_PARAMS(false), { name: 'Periode', default: 0.1, help: 'Abstand der Sendungen in s; 0: jeder Schritt' }] },
  { type: 'CanopenSdoRead', category: 'Hardware', label: 'CANopen SDO lesen', inputs: 0, outputs: 2, directFeedthrough: false,
    range: 'Ausgang 1: Wert (bis 4 Byte, beschleunigte Übertragung), Ausgang 2: Fehler (0 in Ordnung, sonst Abbruchcode; 84148224 = 05040000h Zeitüberschreitung)',
    params: [{ name: 'Knoten', default: 32, help: 'Node-ID des Knotens (1 … 127)' },
      { name: 'Objekt', default: '1018:02', coreText: true, help: 'Index:Subindex hex, z. B. 1018:02 (Produktcode) oder 6000:07' },
      { name: 'Datentyp', default: 'UNSIGNED32', coreText: true, help: 'BOOLEAN, INTEGER8/16/24/32, UNSIGNED8/16/24/32, REAL32 (wie in der EDS)' },
      { name: 'Periode', default: 0.5, help: 'Abstand der Anfragen in s (> 0). Kommt bis zur nächsten Anfrage keine Antwort: Fehler Zeitüberschreitung' },
      { name: 'Anfangswert', default: 0, help: 'Wert, bis die erste Antwort kommt' },
      { name: 'Kanal', default: '', coreText: true, help: 'Kanal im CAN-Hub; leer: der erste' }] },
  // OBD-2 (Simulation/ObdBlocks.cs, docs/can-obd.md): ein Messwert mit Dienst 01, zyklisch. Nur Simulation.
  { type: 'ObdPidRead', category: 'Hardware', label: 'OBD-PID lesen', inputs: 0, outputs: 2, directFeedthrough: false,
    range: r => { const p = obdPidOf(r.s?.PID); return `Ausgang 1: ${p ? `${p.name}${p.einheit ? ` in ${p.einheit}` : ''}` : 'PID steht nicht in der Tabelle'}, Ausgang 2: Fehler (0 in Ordnung, 1 keine Antwort, sonst Ablehnungsgrund des Steuergeräts)`; },
    params: [{ name: 'PID', default: '0C', coreText: true, help: 'Messwert hex, z. B. 0C Motordrehzahl, 0D Geschwindigkeit, 05 Kühlmitteltemperatur, 11 Drosselklappe. Alle: CAN-Messung, Modus OBD-2, und docs/can-obd.md' },
      { name: 'Steuergeraet', default: '7E8', coreText: true, help: 'Kennung seiner Antwort hex: 7E8 (meist der Motor) … 7EF, bei 29 Bit 18DAF1xx. Steht in der CAN-Messung nach „Steuergeräte suchen“' },
      { name: 'Periode', default: 0.5, help: 'Abstand der Anfragen in s (> 0). Mehrere Blöcke am selben Steuergerät fragen nacheinander' },
      { name: 'Anfangswert', default: 0, help: 'Wert, bis die erste Antwort kommt' },
      { name: 'Kanal', default: '', coreText: true, help: 'Kanal im CAN-Hub; leer: der erste' }] },
  // Sensoren an I2C und 1-Wire (engine/sensors.ts, firmware/common/mt_sensor.c): Die Firmware fragt sie im Hintergrund ab,
  // der Block liest in jedem Schritt die letzte Messung; ohne Gerät liefert er die Testwerte. Nur STM32G431.
  { type: 'I2cSensor', category: 'Hardware', label: 'I2C-Sensor', inputs: 0, outputs: r => i2cChip(r.p.Chip).values.length, directFeedthrough: false,
    range: r => { const c = i2cChip(r.p.Chip); return `Ausgänge: ${c.values.map(v => `${v.name}${v.unit ? ` in ${v.unit}` : ''}`).join(', ')}. Letzte Messung des Geräts${c.note ? `. ${c.note}` : ''}`; },
    params: [{ name: 'Chip', default: DEFAULT_CHIP, options: I2C_CHIPS.map(c => c.name), help: 'Baustein am I2C-Bus. Nur STM32G431 (HSOS MiniG431, WeAct G431). Anschluss: VCC 3,3 V, GND, SCL, SDA' },
      { name: 'Bus', default: 0, options: I2C_BUSES.map(b => b.label), help: 'I2C1 auf beiden Boards (WeAct: Pull-ups 4,7 kΩ nach 3,3 V, meist schon auf dem Breakout), I2C2 am Grove-Stecker des MiniG431' },
      { name: 'Adresse', default: 0, help: 'I2C-Adresse (7 Bit, z. B. 0x77 = 119). 0: Standard des Chips (BME280 0x76, BME680 0x77, MPU6050 0x68, …; Liste in docs/protocol.md)' },
      { name: 'Nummer', default: 0, help: 'Fühler am 1-Wire-Bus hinter dem DS2482: 0 ist der erste in der Reihenfolge der ROM-Suche', when: p => i2cChip(p.Chip).id === CHIP_DS2482 },
      { name: 'Messbereich_psi', default: 1, help: 'Messbereich des MS4525DO in psi (±, Typ A), steht in der Bestellnummer: 001 = 1 psi', when: p => i2cChip(p.Chip).id === CHIP_MS4525 },
      { name: 'Testwerte', default: [], help: 'Werte der Ausgänge, wenn kein Gerät mitläuft; leer: typische Werte des Chips' }] },
  { type: 'Ds18b20', category: 'Hardware', label: 'DS18B20 (1-Wire)', inputs: 0, outputs: 1, directFeedthrough: false,
    range: 'Ausgang Temperatur in °C (12 Bit, 0,0625 °C), eine Messung je Sekunde',
    params: [{ name: 'Pin', default: ONE_WIRE_PIN, help: 'Datenleitung (DQ) mit Pull-up 4,7 kΩ nach 3,3 V (am MiniG431 an PB10 auf der Platine). VDD an 3,3 V, keine parasitäre Speisung. Nur STM32G431' },
      { name: 'Nummer', default: 0, help: 'Mehrere Fühler am selben Pin: 0 ist der erste in der Reihenfolge der ROM-Suche (nach Seriennummer)' },
      { ...TEST, default: 21, help: 'Temperatur in °C, wenn kein Gerät mitläuft' }] },
  // USB-Leistungsmesser ALIENTEK C2 am Rechner (hw/power-meter.ts, docs/alientek-c2.md). Läuft im Browser, nicht auf dem Gerät.
  { type: 'PowerMeter', category: 'Hardware', label: 'USB-Leistungsmesser', inputs: 0, outputs: 3, directFeedthrough: false,
    range: 'Ausgang 1: Spannung in V, Ausgang 2: Strom in A (negativ bei umgekehrter Richtung), Ausgang 3: Leistung in W. Neuester von 50 Messwerten je Sekunde',
    params: [{ name: 'Testspannung', default: 5, help: 'Spannung in V, wenn kein Leistungsmesser verbunden ist (Apps ▸ USB-Leistungsmesser) und in der Simulation' },
      { name: 'Teststrom', default: 0, help: 'Strom in A, ebenso' }] },
  // Eingänge R, G, B je 0 bis 255. Der Block zeigt die Farbe auch ohne Gerät.
  { type: 'RgbLed', category: 'Hardware', label: 'On Board RGB LED', inputs: 3, outputs: 0, directFeedthrough: true, record: true,
    range: 'Eingänge R, G, B je 0 … 255 (8 Bit); gerundet, außerhalb begrenzt. Helligkeit 0 … 100 %',
    params: [{ name: 'Pin', default: RGB_PIN, help: 'WS2812-LED auf der Platine: GPIO 48 oder 38 beim ESP32-S3 DevKit. Beim Einschalten blitzt die LED rot, wenn sie an 48 hängt, grün bei 38' },
      { name: 'Farbfolge', default: 0, options: ['GRB (WS2812)', 'RGB'], help: 'Reihenfolge, in der die LED die Farben erwartet. Stimmen Rot und Grün nicht, umstellen' },
      { name: 'Helligkeit', default: RGB_BRIGHTNESS, help: 'Höchstens so viel Prozent der vollen Helligkeit (blendet sonst). Eingänge R, G, B je 0 bis 255' }] },
  // Kennlinie messen (App „Kennlinie erstellen“, ui/characteristic-window.ts): Eingang y vom Messglied, Ausgang u ans Stellglied.
  // Die Einstellungen der Messung stehen als Parameter im Block; im Lauf stellt die App den Stellwert über Startwert
  { type: 'CharacteristicSweep', category: 'Hardware', label: 'Kennlinie messen', inputs: 1, outputs: 1, directFeedthrough: false, record: true,
    range: 'Ausgang u im Bereich des Stellglieds (PWM 0 … 4095), Eingang y wie das Messglied liefert. Nur in Echtzeit im Browser, nicht „Auf Gerät“',
    params: [{ name: 'Startwert', default: 0, tunable: true, help: 'Sicherer Stellwert: liegt am Ausgang, solange nicht gemessen wird, und sofort bei Stopp, Abbruch oder Grenzverletzung' },
      { name: 'u_Start', default: 0, help: 'Erster Stellwert der Messung' }, { name: 'u_Ende', default: 4095, help: 'Letzter Stellwert (PWM: 4095 ist dauernd an)' },
      { name: 'Schrittweite', default: 256, help: 'Abstand der Stellwerte' },
      { name: 'Rueckweg', default: 0, check: true, help: 'Danach in denselben Schritten zurück (Hysterese)' },
      { name: 'T_Summe', default: 2, help: 'Geschätzte Summenzeitkonstante T_Σ der Strecke in s. Wartezeit je Stufe ohne intelligenten Modus 5·T_Σ' },
      { name: 'Mittelung', default: 1, help: 'Messwert einer Stufe: Mittelwert über die letzten … s' },
      { name: 'y_Min', default: '', help: 'Untere Grenze des Messwerts, leer: keine' }, { name: 'y_Max', default: '', help: 'Obere Grenze des Messwerts, leer: keine' },
      { name: 'Abstand', default: 0, help: 'Sicherheitsabstand zu den Grenzen: so nah heran wird u nicht weiter erhöht. Darüber hinaus: sofort sicherer Stellwert' },
      { name: 'Intelligent', default: 1, check: true, help: 'Wartezeit aus den ersten Stufen lernen: weiter, sobald der Messwert ruht' }] },
  // ---- Factory in a Box (engine/fiab.ts, docs/fiab.md): je Sensor und Aktuator der Anlage ein Block ----------------
  ...FIAB_SENSORS.map((s): BlockType => ({ type: s.type, category: 'Factory in a Box', label: s.label, inputs: 0, outputs: s.values.length, directFeedthrough: false,
    range: `${s.values.length > 1 ? 'Ausgänge' : 'Ausgang'}: ${s.values.map(v => `${v.name}${v.unit ? ` in ${v.unit}` : ''}`).join(', ')}${s.note ? `. ${s.note}` : ''}`,
    params: [s.values.length === 1 ? TEST : { name: 'Testwerte', default: s.values.map(() => 0), help: 'Werte der Ausgänge, wenn kein Gerät mitläuft' }] })),
  ...FIAB_ACTUATORS.map((a): BlockType => ({ type: a.type, category: 'Factory in a Box', label: a.label, inputs: a.inputs.length, outputs: 0, directFeedthrough: true, record: true, range: a.range, params: [] })),
  // ---- Physikalische Modellierung (Simscape-artig, akausal) ----------------------------------------------------
  phys('ElectricalReference', EL, 'Elektrische Masse', ['el'], [], []),
  phys('Resistor', EL, 'Widerstand', ['el'], ['el'], [{ name: 'R', default: 1000, help: 'Widerstand in Ω' }]),
  phys('Capacitor', EL, 'Kondensator', ['el'], ['el'], [{ name: 'C', default: 1e-6, help: 'Kapazität in F' }, { name: 'v0', default: 0, help: 'Spannung links gegen rechts bei t = 0 in V' }]),
  phys('Inductor', EL, 'Spule', ['el'], ['el'], [{ name: 'L', default: 1e-3, help: 'Induktivität in H' }, { name: 'i0', default: 0, help: 'Strom von links nach rechts bei t = 0 in A' }]),
  phys('VoltageSourceDC', EL, 'Gleichspannungsquelle', ['el'], ['el'], [{ name: 'U', default: 12, help: `Spannung in V. ${SOURCE_HELP}` }]),
  phys('CurrentSourceDC', EL, 'Gleichstromquelle', ['el'], ['el'], [{ name: 'I', default: 1, help: `Strom in A. ${FLOW_HELP}` }]),
  phys('ControlledVoltageSource', EL, 'Gesteuerte Spannungsquelle', ['el'], ['el'], [], 1),
  phys('ControlledCurrentSource', EL, 'Gesteuerte Stromquelle', ['el'], ['el'], [], 1),
  phys('VoltageSensor', EL, 'Spannungssensor', ['el'], ['el'], [], 0, 1),
  phys('CurrentSensor', EL, 'Stromsensor', ['el'], ['el'], [], 0, 1),
  phys('Diode', EL, 'Diode', ['el'], ['el'], [{ name: 'Vf', default: 0.6, help: 'Durchlassspannung in V (Anode links)' }, { name: 'Ron', default: 0.3, help: 'Widerstand im Durchlass in Ω' },
    { name: 'Goff', default: 1e-8, help: 'Leitwert gesperrt in S' }]),
  phys('ElectricalSwitch', EL, 'Schalter (gesteuert)', ['el'], ['el'], [{ name: 'Schwelle', default: 0.5, help: 'Geschlossen, solange das Signal am Eingang darüber liegt' },
    { name: 'Ron', default: 0.01, help: 'Widerstand geschlossen in Ω' }, { name: 'Goff', default: 1e-8, help: 'Leitwert offen in S' }], 1),
  phys('RotationalReference', ROT, 'Mechanische Referenz (rot.)', ['rot'], [], []),
  phys('Inertia', ROT, 'Trägheit', ['rot'], [], [{ name: 'J', default: 0.01, help: 'Trägheitsmoment in kg·m², gegen die Referenz' }, { name: 'w0', default: 0, help: 'Winkelgeschwindigkeit bei t = 0 in rad/s' }]),
  phys('RotationalSpring', ROT, 'Drehfeder', ['rot'], ['rot'], [{ name: 'k', default: 10, help: 'Federsteifigkeit in N·m/rad' }, { name: 'phi0', default: 0, help: 'Verdrehung bei t = 0 in rad' }]),
  phys('RotationalDamper', ROT, 'Drehdämpfer', ['rot'], ['rot'], [{ name: 'b', default: 0.01, help: 'Dämpfung in N·m·s/rad' }]),
  phys('RotationalFriction', ROT, 'Reibung (rot.)', ['rot'], ['rot'], [{ name: 'Coulomb', default: 0.1, help: 'Coulombsches Reibmoment in N·m' },
    { name: 'Viskos', default: 0, help: 'Viskose Reibung in N·m·s/rad' }, { name: 'Schwelle', default: 1e-3, help: 'Geschwindigkeit in rad/s, unter der die Coulomb-Reibung weich durch null geht (tanh)' }]),
  phys('TorqueSource', ROT, 'Momentenquelle (gesteuert)', ['rot'], ['rot'], [], 1),
  phys('AngularVelocitySource', ROT, 'Drehzahlquelle (gesteuert)', ['rot'], ['rot'], [], 1),
  phys('RotationalMotionSensor', ROT, 'Drehbewegungssensor', ['rot'], ['rot'], [{ name: 'phi0', default: 0, help: 'Winkel bei t = 0 in rad. Ausgänge: ω in rad/s, φ in rad' }], 0, 2),
  phys('TorqueSensor', ROT, 'Momentensensor', ['rot'], ['rot'], [], 0, 1),
  phys('Gear', ROT, 'Getriebe', ['rot'], ['rot'], [{ name: 'Uebersetzung', default: 2, help: 'n = ω links / ω rechts; das Moment rechts ist n-mal so groß. Ideal, ohne Verluste' }]),
  phys('TranslationalReference', TR, 'Mechanische Referenz (transl.)', ['tr'], [], []),
  phys('Mass', TR, 'Masse', ['tr'], [], [{ name: 'm', default: 1, help: 'Masse in kg, gegen die Referenz' }, { name: 'v0', default: 0, help: 'Geschwindigkeit bei t = 0 in m/s' }]),
  phys('TranslationalSpring', TR, 'Feder', ['tr'], ['tr'], [{ name: 'k', default: 100, help: 'Federsteifigkeit in N/m' }, { name: 'x0', default: 0, help: 'Auslenkung bei t = 0 in m' }]),
  phys('TranslationalDamper', TR, 'Dämpfer', ['tr'], ['tr'], [{ name: 'b', default: 1, help: 'Dämpfung in N·s/m' }]),
  phys('TranslationalFriction', TR, 'Reibung (transl.)', ['tr'], ['tr'], [{ name: 'Coulomb', default: 10, help: 'Coulombsche Reibkraft in N' },
    { name: 'Viskos', default: 0, help: 'Viskose Reibung in N·s/m' }, { name: 'Schwelle', default: 1e-3, help: 'Geschwindigkeit in m/s, unter der die Coulomb-Reibung weich durch null geht (tanh)' }]),
  phys('ForceSource', TR, 'Kraftquelle (gesteuert)', ['tr'], ['tr'], [], 1),
  phys('VelocitySource', TR, 'Geschwindigkeitsquelle (gesteuert)', ['tr'], ['tr'], [], 1),
  phys('TranslationalMotionSensor', TR, 'Bewegungssensor', ['tr'], ['tr'], [{ name: 'x0', default: 0, help: 'Weg bei t = 0 in m. Ausgänge: v in m/s, x in m' }], 0, 2),
  phys('ForceSensor', TR, 'Kraftsensor', ['tr'], ['tr'], [], 0, 1),
  phys('DCMotor', WANDLER, 'Gleichstrommotor', ['el', 'el'], ['rot', 'rot'], [{ name: 'R', default: 1, help: 'Ankerwiderstand in Ω. Links + und −, rechts Welle und Gehäuse' },
    { name: 'L', default: 1e-3, help: 'Ankerinduktivität in H' }, { name: 'k', default: 0.05, help: 'Motorkonstante in N·m/A = V·s/rad' },
    { name: 'J', default: 1e-5, help: 'Trägheit des Läufers in kg·m²' }, { name: 'b', default: 1e-6, help: 'Dämpfung des Läufers in N·m·s/rad' },
    { name: 'i0', default: 0, help: 'Ankerstrom bei t = 0 in A' }, { name: 'w0', default: 0, help: 'Drehzahl bei t = 0 in rad/s' }]),
  phys('WheelAxle', WANDLER, 'Rad an Achse', ['rot'], ['tr'], [{ name: 'Radius', default: 0.3, help: 'Radius in m: v = r·ω, Moment = r·Kraft' }]),
  phys('PhysicalNode', WANDLER, 'Verbindungspunkt', ['any'], ['any'], []),
  // ---- Hydraulik (dotnet/MatPerfekt.Compiler/Simulation/Hydraulics.cs): Druck in bar gegen den Tank, Volumenstrom in L/min ----
  phys('HydraulicReference', HY, 'Tank', ['hy'], [], []),
  phys('HydraulicPressureSource', HY, 'Druckquelle', ['hy'], ['hy'], [{ name: 'p', default: 100, help: 'Druck rechts gegen links in bar (links meist der Tank)' }]),
  phys('ControlledPressureSource', HY, 'Druckquelle (gesteuert)', ['hy'], ['hy'], [], 1),
  phys('HydraulicFlowSource', HY, 'Volumenstromquelle', ['hy'], ['hy'], [{ name: 'Q', default: 10, help: 'Volumenstrom in L/min, links hinein, rechts ins Netz' }]),
  phys('ControlledHydraulicFlowSource', HY, 'Volumenstromquelle (gesteuert)', ['hy'], ['hy'], [], 1),
  phys('PressureSensor', HY, 'Drucksensor', ['hy'], ['hy'], [], 0, 1),
  phys('HydraulicFlowSensor', HY, 'Durchflusssensor', ['hy'], ['hy'], [], 0, 1),
  phys('Orifice', HY, 'Blende', ['hy'], ['hy'], HY_ORIFICE),
  phys('VariableOrifice', HY, 'Drossel (verstellbar)', ['hy'], ['hy'], [...HY_ORIFICE, { name: 'Leckleitwert', default: 1e-4, help: 'Leckage bei geschlossener Drossel in (L/min)/bar' }], 1),
  phys('HydraulicPipe', HY, 'Leitung (laminar)', ['hy'], ['hy'], [{ name: 'Durchmesser', default: 10, help: 'Innendurchmesser in mm' }, { name: 'Laenge', default: 1, help: 'Länge in m' },
    { name: 'Viskositaet', default: 46, help: 'kinematische Viskosität in mm²/s (HLP 46 bei 40 °C)' }, { name: 'Dichte', default: 850, help: 'in kg/m³' }]),
  phys('HydraulicVolume', HY, 'Volumen', ['hy'], [], [{ name: 'Volumen', default: 1, help: 'Ölvolumen in L, gegen den Tank: Q = V/β·dp/dt' },
    { name: 'Kompressionsmodul', default: 14000, help: 'β in bar (Öl mit etwas Luft und Schläuchen: 7 000 bis 16 000)' }, { name: 'p0', default: 0, help: 'Druck bei t = 0 in bar' }]),
  phys('ReliefValve', HY, 'Druckbegrenzungsventil', ['hy'], ['hy'], [{ name: 'Einstelldruck', default: 100, help: 'Öffnungsdruck in bar (links P, rechts T)' },
    { name: 'Regelbereich', default: 5, help: 'Druckanstieg in bar vom Öffnen bis zum Nennvolumenstrom' }, { name: 'Nennvolumenstrom', default: 50, help: 'in L/min' },
    { name: 'Leckleitwert', default: 1e-4, help: 'Leckage geschlossen in (L/min)/bar' }]),
  phys('CheckValve', HY, 'Rückschlagventil', ['hy'], ['hy'], [{ name: 'Oeffnungsdruck', default: 0.5, help: 'in bar; durchlässig von links nach rechts' },
    { name: 'Leitwert', default: 10, help: 'offen in (L/min)/bar' }, { name: 'Leckleitwert', default: 1e-4, help: 'gesperrt in (L/min)/bar' }]),
  phys('DirectionalValve43', HY, '4/3-Wegeventil', ['hy', 'hy'], ['hy', 'hy'], [{ name: 'Nennvolumenstrom', default: 40, help: 'je Steuerkante bei voller Öffnung in L/min. Eingang u von −1 bis 1: u > 0 P→A und B→T, u < 0 P→B und A→T, 0 gesperrt' },
    { name: 'Nenndruck', default: 35, help: 'Druckdifferenz je Kante in bar, bei der der Nennvolumenstrom fließt' },
    { name: 'Uebergang', default: 0.1, help: 'Druckdifferenz in bar, unter der die Kanten laminar (linear) rechnen' }, { name: 'Leckleitwert', default: 1e-4, help: 'je Kante in (L/min)/bar' }], 1),
  phys('DoubleActingCylinder', HY, 'Zylinder (doppeltwirkend)', ['hy', 'hy'], ['tr', 'tr'], [...HY_CYLINDER.slice(0, 1), { name: 'Ringflaeche', default: 10, help: 'Fläche der Stangenseite B in cm²' }, ...HY_CYLINDER.slice(1)]),
  phys('SingleActingCylinder', HY, 'Zylinder (einfachwirkend)', ['hy'], ['tr', 'tr'], HY_CYLINDER),
  phys('HydraulicPump', HY, 'Konstantpumpe', ['rot', 'hy'], ['hy'], HY_MACHINE('links Welle (gegen die Referenz) und Saugseite, rechts Druckseite')),
  phys('HydraulicMotor', HY, 'Konstantmotor', ['hy'], ['hy', 'rot'], HY_MACHINE('links Zulauf A, rechts Ablauf B und Welle')),
  // ---- Antriebsstrang (dotnet/MatPerfekt.Compiler/Simulation/Driveline.cs) ----------------------------------------------------
  phys('Clutch', DL, 'Kupplung', ['rot'], ['rot'], [{ name: 'Moment', default: 200, help: 'übertragbares Moment in N·m bei Eingang 1 (Anpressung 0 bis 1)' },
    { name: 'Schwelle', default: 0.01, help: 'Schlupfdrehzahl in rad/s, unter der das Reibmoment weich durch null geht (tanh)' },
    { name: 'Schleppverlust', default: 0, help: 'viskos in N·m·s/rad, auch ausgekuppelt' }], 1),
  phys('Brake', DL, 'Bremse', ['rot'], [], [{ name: 'Moment', default: 1000, help: 'Bremsmoment in N·m bei Eingang 1 (0 bis 1), gegen das Gehäuse' },
    { name: 'Schwelle', default: 0.01, help: 'Drehzahl in rad/s, unter der das Moment weich durch null geht' }], 1),
  phys('Gearbox', DL, 'Schaltgetriebe', ['rot'], ['rot'], [{ name: 'Uebersetzungen', default: [3.5, 2, 1.4, 1], help: 'i = ω links / ω rechts je Gang; Eingang: Gang 1, 2, … (0: Leerlauf)' },
    { name: 'Wirkungsgrad', default: 1, help: '0 bis 1' }, { name: 'J', default: 0.01, help: 'Trägheit der Eingangswelle in kg·m² (im Leerlauf bei offener Kupplung)' }], 1),
  phys('Differential', DL, 'Differential', ['rot'], ['rot', 'rot'], [{ name: 'Uebersetzung', default: 3.5, help: 'Achsübersetzung n: ω links = n·(ω Rad links + ω Rad rechts)/2, jedes Rad bekommt n·M/2 (offen)' }]),
  phys('Tire', DL, 'Reifen (Magic Formula)', ['rot'], ['tr'], [{ name: 'Radius', default: 0.3, help: 'dynamischer Radius in m. Links die Radnabe, rechts das Fahrzeug' },
    { name: 'Radlast', default: 3000, help: 'F_z in N' }, { name: 'B', default: 10, help: 'Steifigkeitsfaktor (trockener Asphalt 10)' }, { name: 'C', default: 1.9, help: 'Formfaktor' },
    { name: 'D', default: 1, help: 'Reibwert μ (Asphalt trocken 1, nass 0,7, Acker 0,5)' }, { name: 'E', default: 0.97, help: 'Krümmungsfaktor' },
    { name: 'vmin', default: 0.5, help: 'Geschwindigkeit in m/s, unter der der Schlupf auf diese bezogen wird (Anfahren)' }]),
  phys('VehicleBody', DL, 'Fahrzeug (längs)', ['tr'], [], [{ name: 'Masse', default: 1200, help: 'in kg' }, { name: 'cwA', default: 0.7, help: 'Luftwiderstand c_w·A in m²' },
    { name: 'Rollwiderstand', default: 0.012, help: 'Beiwert f_R' }, { name: 'Steigung', default: 0, help: 'in %' }, { name: 'Luftdichte', default: 1.2, help: 'in kg/m³' },
    { name: 'v0', default: 0, help: 'Geschwindigkeit bei t = 0 in m/s' }]),
  phys('Engine', DL, 'Verbrennungsmotor', ['rot'], [], [{ name: 'Drehzahlen', default: [800, 1200, 1600, 2000, 2400], help: 'Stützpunkte der Volllastkurve in 1/min. Eingang Fahrpedal 0 bis 1; Ausgänge Drehzahl in 1/min und Leistung in kW' },
    { name: 'Volllastmoment', default: [350, 450, 480, 450, 380], help: 'Moment bei Volllast in N·m an den Stützpunkten' },
    { name: 'Schleppmoment', default: 40, help: 'in N·m bei der höchsten Drehzahl, linear darunter' }, { name: 'J', default: 0.5, help: 'Trägheit in kg·m²' },
    { name: 'Abwuergedrehzahl', default: 500, help: 'darunter kein Moment, in 1/min' }, { name: 'n0', default: 800, help: 'Drehzahl bei t = 0 in 1/min' }], 1, 2),
  phys('ElectricMotor', DL, 'Elektromotor', ['rot'], [], [{ name: 'Maximalmoment', default: 200, help: 'in N·m. Eingang Sollmoment in N·m, Ausgang elektrische Leistung in kW' },
    { name: 'Maximalleistung', default: 80, help: 'in kW: über der Eckdrehzahl M ≤ P/ω' }, { name: 'Wirkungsgrad', default: 0.9, help: '0 bis 1' },
    { name: 'J', default: 0.02, help: 'Trägheit in kg·m²' }, { name: 'w0', default: 0, help: 'Drehzahl bei t = 0 in rad/s' }], 1, 1),
  // ---- Mehrkörper 3D (dotnet/MatPerfekt.Compiler/Simulation/Multibody.cs): Rahmen-Anschlüsse, je Welt ein Baum -------------
  phys('MbWorld', MB, 'Welt', [], ['fr'], [{ name: 'Schwerkraft', default: [0, 0, -9.81], help: 'Erdbeschleunigung in m/s² als [x y z] in Weltkoordinaten (z nach oben)' }]),
  phys('MbTransform', MB, 'Starre Verschiebung', ['fr'], ['fr'], [{ name: 'Verschiebung', default: [0, 0, 0], help: 'Lage des Folgerahmens (rechts) im Basisrahmen (links) in m, [x y z]' },
    { name: 'Drehachse', default: [0, 0, 1], help: 'Achse [x y z] im Basisrahmen, um die der Folgerahmen gedreht ist' }, { name: 'Winkel', default: 0, help: 'Drehung um die Drehachse in Grad (rechte Hand)' }]),
  phys('MbSolid', MB, 'Körper', ['fr'], [], [{ name: 'Form', default: 0, options: ['Quader', 'Zylinder', 'Kugel'], help: 'Mittelpunkt im Rahmen; Zylinder längs z' },
    { name: 'Abmessungen', default: [0.1, 0.1, 0.1], help: 'Quader: Kantenlängen [x y z]; Zylinder: [Radius Länge 0]; Kugel: [Radius 0 0], in m' },
    { name: 'Masse', default: 1, help: 'in kg; Trägheit aus Form und Abmessungen (homogen)' },
    { name: 'Farbe', default: 0, options: MB_COLORS.map(c => c[0]), help: 'nur für die 3D-Ansicht' }]),
  phys('MbRevolute', MB, 'Drehgelenk', ['fr'], ['fr'], [...MB_JOINT('rad', 'rad/s', 'N·m/rad', 'N·m·s/rad')], 1, 2),
  phys('MbPrismatic', MB, 'Schubgelenk', ['fr'], ['fr'], [...MB_JOINT('m', 'm/s', 'N/m', 'N·s/m')], 1, 2),
  phys('MbSensor', MB, 'Lagesensor', ['fr'], [], [], 0, 3),
  phys('MbForce', MB, 'Äußere Kraft', ['fr'], [], [], 3),
];

export const byType = new Map(library.map(b => [b.type, b]));

const listeners: (() => void)[] = [];
export const onLibraryChange = (f: () => void) => listeners.push(f);

/** Ersetzt alle Blöcke mit dem Präfix (z. B. "cs:") durch neue, etwa nach einer C#-Kompilierung. */
export function replaceBlocks(prefix: string, types: BlockType[]) {
  for (let i = library.length - 1; i >= 0; i--) if (library[i].type.startsWith(prefix)) { byType.delete(library[i].type); library.splice(i, 1); }
  for (const t of types) { library.push(t); byType.set(t.type, t); }
  listeners.forEach(f => f());
}
