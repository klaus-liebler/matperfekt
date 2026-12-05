// Eingebaute Blöcke. Parameternamen sind Teil des Dateiformats (.mpm.json): nicht umbenennen.
import { PWM_HZ } from './io';
import { EXTRAPOLATION, INTERPOLATION, lookup, lookupProblem, splineM } from './lookup';
import { ptnOf } from './ptn';
import { SCALES, WINDOWS } from './spectrum';
import { hit, type BlockContext, type BlockType, type ParamDef, type Resolved } from './block';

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

/** Verlauf eines Signals für eine Totzeit: Werte der Hauptschritte, linear interpoliert (wie mp_model.c) */
const delayStart = (s: Record<string, any>) => { s.t = [] as number[]; s.u = [] as number[]; };
function delayed(s: Record<string, any>, t: number, T: number, initial: number): number {
  const ts: number[] = s.t, us: number[] = s.u, tq = t - T;
  if (!ts.length || tq < ts[0] - 1e-12) return initial;
  // Binärsuche, dann linear interpolieren
  let lo = 0, hi = ts.length - 1;
  if (tq >= ts[hi]) return us[hi];
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (ts[m] <= tq) lo = m; else hi = m; }
  return us[lo] + (tq - ts[lo]) / (ts[hi] - ts[lo]) * (us[hi] - us[lo]);
}
function delayPush(s: Record<string, any>, t: number, u: number, T: number, h: number) {
  const ts: number[] = s.t, us: number[] = s.u;
  ts.push(t); us.push(u);
  // nicht mehr benötigte Werte verwerfen
  let drop = 0;
  while (drop < ts.length - 2 && ts[drop + 1] < t - T - h) drop++;
  if (drop > 1000) { ts.splice(0, drop); us.splice(0, drop); }
}
const ptnStates = (r: Resolved) => { try { return ptnOf(r.p).n; } catch { return 1; } };

const tfStates = (r: Resolved) => { try { return tfCoeffs(r.v.Zaehler, r.v.Nenner).n; } catch { return 0; } };

/** Box-Muller mit eigenem, reproduzierbarem Zufallsgenerator (mulberry32). */
function gaussian(s: Record<string, any>): number {
  const rnd = () => {
    let t = (s.seed = (s.seed + 0x6d2b79f5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const u1 = Math.max(rnd(), 1e-12), u2 = rnd();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

/** PID in Parallel- und Idealform. x[0] ist der I-Anteil am Ausgang, x[1] der Filter des D-Anteils. */
function pid(c: BlockContext) {
  const p = c.p, e = c.u[0], ideal = p.Struktur === 1;
  const ki = !(p.I_aktiv > 0) ? 0 : !ideal ? p.Ki : p.Tn > 0 ? p.Kp / p.Tn : 0;
  const kd = !(p.D_aktiv > 0) ? 0 : ideal ? p.Kp * p.Tv : p.Kd;
  const i = p.AntiWindup === 1 ? Math.min(p.I_max, Math.max(p.I_min, c.x[0])) : c.x[0];
  // Filterzeitkonstante mindestens eine Schrittweite: Der Filterzustand läuft immer mit (auch ohne D-Anteil),
  // mit Eigenwert −n. Bei h·n > 2,8 würde RK4 instabil (Euler schon ab 2).
  const n = 'T1' in p ? 1 / Math.max(p.T1, c.h) : Math.min(p.N, 1 / c.h);
  return { di: ki * e, n, y: p.Kp * e + i + kd * n * (e - c.x[1]) };
}
const parallel = (p: Record<string, number>) => p.Struktur !== 1, ideal = (p: Record<string, number>) => p.Struktur === 1;

const pidBlock = (type: string, label: string, filter: ParamDef, d = { Kd: 0, Tv: 0 }): BlockType => (
  { type, category: 'Kontinuierlich', label, inputs: 1, outputs: 1, states: 2, directFeedthrough: true,
    params: [{ name: 'Struktur', default: 0, options: ['Parallel', 'Ideal'], help: 'Parallel: Kp + Ki/s + Kd·s. Ideal: Kp·(1 + 1/(Tn·s) + Tv·s)' },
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
      { name: 'u_max', default: 10, tunable: true, when: p => p.AntiWindup === 2, help: 'Größte Stellgröße' }],
    init: c => {
      c.s.e = 0;
      if (c.p.Struktur === 1 && c.p.I_aktiv > 0 && !(c.p.Tn > 0)) throw new Error('Tn muss größer als 0 sein. Den I-Anteil schaltet I_aktiv ab');
    },
    output: c => {
      const e = c.u[0], p = c.p;
      if (c.major) {
        // Hier und nicht in update(): So gilt der neue I-Anteil schon in diesem Schritt
        if (!(p.I_aktiv > 0) || (p.AntiWindup === 3 && e * c.s.e < 0)) c.x[0] = 0;
        if (p.AntiWindup === 1) c.x[0] = Math.min(p.I_max, Math.max(p.I_min, c.x[0]));
        if (e !== 0) c.s.e = Math.sign(e);
      }
      const { y } = pid(c);
      c.y[0] = p.AntiWindup === 2 ? Math.min(p.u_max, Math.max(p.u_min, y)) : y;
    },
    derivative: c => {
      const { di, y, n } = pid(c), stop = c.p.AntiWindup === 2 && ((y >= c.p.u_max && di > 0) || (y <= c.p.u_min && di < 0));
      c.dx[0] = stop ? 0 : di;
      c.dx[1] = n * (c.u[0] - c.x[1]);
    } });

const STELLZEIT: ParamDef = { name: 'Stellzeit', default: 5, tunable: true, help: 'Zeit in s für den ganzen Stellbereich von Min bis Max' };
const STELLBEREICH: ParamDef[] = [{ name: 'Min', default: 0, help: 'Unterer Anschlag' }, { name: 'Max', default: 1, help: 'Oberer Anschlag' },
  { name: 'Startwert', default: 0, help: 'Stellung bei t = 0' }];
function stellbereich(c: BlockContext) {
  if (!(c.p.Max > c.p.Min)) throw new Error('Min muss kleiner als Max sein');
  if (!(c.p.Stellzeit > 0)) throw new Error('Stellzeit muss größer als 0 sein');
  if (!(c.p.Startwert >= c.p.Min && c.p.Startwert <= c.p.Max)) throw new Error('Startwert muss zwischen Min und Max liegen');
}

const TEST = { name: 'Testwert', default: 0, tunable: true, help: 'Wert, wenn kein Gerät mitläuft' };

export const library: BlockType[] = [
  // ---- Quellen ------------------------------------------------------------------------------------
  { type: 'Sine', category: 'Quellen', label: 'Sinus', inputs: 0, outputs: 1, directFeedthrough: false,
    params: [{ name: 'Amplitude', default: 1, tunable: true }, { name: 'Frequenz_Hz', default: 1, tunable: true },
      { name: 'Phase_rad', default: 0 }, { name: 'Offset', default: 0, tunable: true }],
    output: c => { c.y[0] = c.p.Offset + c.p.Amplitude * Math.sin(2 * Math.PI * c.p.Frequenz_Hz * c.t + c.p.Phase_rad); } },
  { type: 'Step', category: 'Quellen', label: 'Sprung', inputs: 0, outputs: 1, directFeedthrough: false,
    params: [{ name: 'Zeit', default: 1 }, { name: 'Endwert', default: 1, tunable: true }, { name: 'Anfangswert', default: 0 }],
    output: c => { c.y[0] = c.t >= c.p.Zeit - 1e-12 ? c.p.Endwert : c.p.Anfangswert; } },
  { type: 'Ramp', category: 'Quellen', label: 'Rampe', inputs: 0, outputs: 1, directFeedthrough: false,
    params: [{ name: 'Steigung', default: 1, tunable: true }, { name: 'Startzeit', default: 0 }, { name: 'Anfangswert', default: 0 }],
    output: c => { c.y[0] = c.p.Anfangswert + (c.t > c.p.Startzeit ? c.p.Steigung * (c.t - c.p.Startzeit) : 0); } },
  { type: 'Pulse', category: 'Quellen', label: 'Puls', inputs: 0, outputs: 1, directFeedthrough: false,
    params: [{ name: 'Amplitude', default: 1, tunable: true }, { name: 'Periode', default: 2 }, { name: 'Breite_Prozent', default: 50 },
      { name: 'Verzoegerung', default: 0 }],
    output: c => {
      const t = c.t - c.p.Verzoegerung, P = c.p.Periode;
      const ph = t - P * Math.floor(t / P + 1e-12);
      c.y[0] = t >= -1e-12 && ph < P * c.p.Breite_Prozent / 100 - 1e-12 ? c.p.Amplitude : 0;
    } },
  { type: 'Constant', category: 'Quellen', label: 'Konstante', inputs: 0, outputs: 1, directFeedthrough: false,
    params: [{ name: 'Wert', default: 1, tunable: true }],
    output: c => { c.y[0] = c.p.Wert; } },
  { type: 'Clock', category: 'Quellen', label: 'Zeit', inputs: 0, outputs: 1, directFeedthrough: false, params: [],
    output: c => { c.y[0] = c.t; } },
  { type: 'Noise', category: 'Quellen', label: 'Rauschen', inputs: 0, outputs: 1, directFeedthrough: false,
    params: [{ name: 'Standardabweichung', default: 0.1, tunable: true }, { name: 'Mittelwert', default: 0 },
      { name: 'Abtastzeit', default: 0.01 }, { name: 'Startwert_Zufall', default: 1 }],
    init: c => { c.s.seed = c.p.Startwert_Zufall | 0; c.s.val = gaussian(c.s); },
    output: c => { c.y[0] = c.p.Mittelwert + c.p.Standardabweichung * c.s.val; },
    update: c => { if (hit(c.t + c.h, c.p.Abtastzeit)) c.s.val = gaussian(c.s); } },

  // ---- Mathematik ---------------------------------------------------------------------------------
  { type: 'Gain', category: 'Mathematik', label: 'Verstärkung', inputs: 1, outputs: 1, directFeedthrough: true,
    params: [{ name: 'K', default: 2, tunable: true }],
    output: c => { c.y[0] = c.p.K * c.u[0]; } },
  { type: 'Sum', category: 'Mathematik', label: 'Summe', inputs: 2, outputs: 1, directFeedthrough: true,
    params: [{ name: 'Vorzeichen2', default: -1, help: '+1 oder −1 für den zweiten Eingang' }],
    output: c => { c.y[0] = c.u[0] + c.p.Vorzeichen2 * c.u[1]; } },
  { type: 'Product', category: 'Mathematik', label: 'Produkt', inputs: 2, outputs: 1, directFeedthrough: true, params: [],
    output: c => { c.y[0] = c.u[0] * c.u[1]; } },
  { type: 'Abs', category: 'Mathematik', label: 'Betrag', inputs: 1, outputs: 1, directFeedthrough: true, params: [],
    output: c => { c.y[0] = Math.abs(c.u[0]); } },
  { type: 'Sqrt', category: 'Mathematik', label: 'Wurzel', inputs: 1, outputs: 1, directFeedthrough: true, params: [],
    output: c => { c.y[0] = Math.sign(c.u[0]) * Math.sqrt(Math.abs(c.u[0])); } },
  { type: 'Switch', category: 'Mathematik', label: 'Umschalter', inputs: 3, outputs: 1, directFeedthrough: true,
    params: [{ name: 'Schwelle', default: 0, tunable: true }],
    output: c => { c.y[0] = c.u[1] >= c.p.Schwelle ? c.u[0] : c.u[2]; } },

  // ---- Unstetigkeiten ---------------------------------------------------------------------------
  { type: 'Saturation', category: 'Unstetigkeiten', label: 'Begrenzung', inputs: 1, outputs: 1, directFeedthrough: true,
    params: [{ name: 'Min', default: -1, tunable: true }, { name: 'Max', default: 1, tunable: true }],
    output: c => { c.y[0] = Math.min(c.p.Max, Math.max(c.p.Min, c.u[0])); } },
  { type: 'DeadZone', category: 'Unstetigkeiten', label: 'Totzone', inputs: 1, outputs: 1, directFeedthrough: true,
    params: [{ name: 'Start', default: -0.5, tunable: true }, { name: 'Ende', default: 0.5, tunable: true }],
    output: c => { const u = c.u[0]; c.y[0] = u > c.p.Ende ? u - c.p.Ende : u < c.p.Start ? u - c.p.Start : 0; } },
  { type: 'Relay', category: 'Unstetigkeiten', label: 'Relais (Hysterese)', inputs: 1, outputs: 1, directFeedthrough: true,
    params: [{ name: 'Ein_ab', default: 0.1, tunable: true }, { name: 'Aus_ab', default: -0.1, tunable: true },
      { name: 'Wert_Ein', default: 1, tunable: true }, { name: 'Wert_Aus', default: 0, tunable: true }],
    init: c => { c.s.on = false; },
    output: c => {
      // Nur in Hauptschritten schalten: sonst bleibt der Solver an der Schwelle hängen
      if (c.major) { if (c.u[0] >= c.p.Ein_ab) c.s.on = true; else if (c.u[0] <= c.p.Aus_ab) c.s.on = false; }
      c.y[0] = c.s.on ? c.p.Wert_Ein : c.p.Wert_Aus;
    } },
  { type: 'ThreePoint', category: 'Unstetigkeiten', label: 'Dreipunktglied (Hysterese)', inputs: 1, outputs: 1, directFeedthrough: true,
    params: [{ name: 'Ansprechwert', default: 0.5, tunable: true, help: 'Ab |u| ≥ Ansprechwert schaltet der Ausgang auf +Wert bzw. −Wert' },
      { name: 'Hysterese', default: 0.1, tunable: true, help: 'Zurück auf 0 erst, wenn |u| unter Ansprechwert − Hysterese fällt' },
      { name: 'Wert', default: 1, tunable: true, help: 'Betrag des Ausgangs' }],
    init: c => { c.s.z = 0; },
    output: c => {
      // Nur in Hauptschritten schalten, wie das Relais
      if (c.major) {
        const u = c.u[0], a = c.p.Ansprechwert, off = a - c.p.Hysterese;
        c.s.z = u >= a ? 1 : u <= -a ? -1 : c.s.z === 1 && u < off ? 0 : c.s.z === -1 && u > -off ? 0 : c.s.z;
      }
      c.y[0] = c.s.z * c.p.Wert;
    } },
  { type: 'Preload', category: 'Unstetigkeiten', label: 'Vorlast', inputs: 1, outputs: 1, directFeedthrough: true,
    params: [{ name: 'Vorlast', default: 0.5, tunable: true, help: 'y = u + Vorlast·sign(u): Sprung um ±Vorlast bei u = 0' }],
    output: c => { const u = c.u[0]; c.y[0] = u + c.p.Vorlast * Math.sign(u); } },
  { type: 'RateLimiter', category: 'Unstetigkeiten', label: 'Steigungsbegrenzer', inputs: 1, outputs: 1, directFeedthrough: true,
    params: [{ name: 'Steigend', default: 1, tunable: true }, { name: 'Fallend', default: -1, tunable: true }],
    init: c => { c.s.prev = undefined; c.s.tPrev = 0; },
    output: c => {
      const u = c.u[0];
      if (c.s.prev === undefined) { c.y[0] = u; return; }
      const dt = c.t - c.s.tPrev;
      c.y[0] = Math.min(c.s.prev + c.p.Steigend * dt, Math.max(c.s.prev + c.p.Fallend * dt, u));
    },
    update: c => { c.s.prev = c.y[0]; c.s.tPrev = c.t; } },

  { type: 'ActuatorRate', category: 'Unstetigkeiten', label: 'Stellglied Typ I (Anstiegsbegrenzung)', inputs: 1, outputs: 1, directFeedthrough: true,
    params: [STELLZEIT, ...STELLBEREICH],
    init: c => { stellbereich(c); c.s.prev = c.p.Startwert; c.s.tPrev = 0; },
    output: c => {
      // Folgt dem (begrenzten) Eingang höchstens mit (Max − Min)/Stellzeit, wie der Steigungsbegrenzer
      const v = (c.p.Max - c.p.Min) / c.p.Stellzeit, dt = c.t - c.s.tPrev, u = Math.min(c.p.Max, Math.max(c.p.Min, c.u[0]));
      c.y[0] = Math.min(c.s.prev + v * dt, Math.max(c.s.prev - v * dt, u));
    },
    update: c => { c.s.prev = c.y[0]; c.s.tPrev = c.t; } },
  { type: 'ActuatorMotor', category: 'Unstetigkeiten', label: 'Stellglied Typ II (Stellmotor)', inputs: 1, outputs: 1, states: 1, directFeedthrough: false,
    params: [STELLZEIT, ...STELLBEREICH],
    init: c => { stellbereich(c); c.x[0] = c.p.Startwert; },
    output: c => {
      if (c.major) c.x[0] = Math.min(c.p.Max, Math.max(c.p.Min, c.x[0]));
      c.y[0] = Math.min(c.p.Max, Math.max(c.p.Min, c.x[0]));
    },
    // Eingang −1 … +1 (z. B. vom Dreipunktglied): fährt mit konstanter Geschwindigkeit, hält an den Anschlägen
    derivative: c => {
      const x = c.x[0], r = (c.p.Max - c.p.Min) / c.p.Stellzeit * Math.min(1, Math.max(-1, c.u[0]));
      c.dx[0] = (x >= c.p.Max && r > 0) || (x <= c.p.Min && r < 0) ? 0 : r;
    } },
  { type: 'Comparator', category: 'Mathematik', label: 'Vergleichsglied (w − x)', inputs: 2, outputs: 1, directFeedthrough: true,
    params: [], output: c => { c.y[0] = c.u[0] - c.u[1]; } },

  // ---- Kontinuierlich -----------------------------------------------------------------------------
  { type: 'Integrator', category: 'Kontinuierlich', inputs: 1, outputs: 1, states: 1, directFeedthrough: false,
    params: [{ name: 'Startwert', default: 0 }],
    init: c => { c.x[0] = c.p.Startwert; },
    output: c => { c.y[0] = c.x[0]; },
    derivative: c => { c.dx[0] = c.u[0]; } },
  { type: 'IntegratorLimited', category: 'Kontinuierlich', label: 'Integrator (begrenzt)', inputs: 1, outputs: 1, states: 1, directFeedthrough: false,
    params: [{ name: 'Startwert', default: 0 }, { name: 'Min', default: 0, help: 'Untere Grenze des Ausgangs' }, { name: 'Max', default: 1, help: 'Obere Grenze des Ausgangs' }],
    init: c => {
      if (!(c.p.Max > c.p.Min)) throw new Error('Min muss kleiner als Max sein');
      c.x[0] = Math.min(c.p.Max, Math.max(c.p.Min, c.p.Startwert));
    },
    output: c => {
      if (c.major) c.x[0] = Math.min(c.p.Max, Math.max(c.p.Min, c.x[0]));
      c.y[0] = Math.min(c.p.Max, Math.max(c.p.Min, c.x[0]));
    },
    // An der Grenze hält der Integrator an, solange der Eingang weiter hinaus will
    derivative: c => { const x = c.x[0], u = c.u[0]; c.dx[0] = (x >= c.p.Max && u > 0) || (x <= c.p.Min && u < 0) ? 0 : u; } },
  { type: 'PT1', category: 'Kontinuierlich', inputs: 1, outputs: 1, states: 1, directFeedthrough: false,
    params: [{ name: 'K', default: 1, tunable: true }, { name: 'T', default: 0.5, tunable: true }],
    output: c => { c.y[0] = c.x[0]; },
    derivative: c => { c.dx[0] = (c.p.K * c.u[0] - c.x[0]) / c.p.T; } },
  { type: 'PT1T2', category: 'Kontinuierlich', label: 'PT1T2 (aperiodisch)', inputs: 1, outputs: 1, states: 2, directFeedthrough: false,
    params: [{ name: 'K', default: 1, tunable: true }, { name: 'T1', default: 1, tunable: true, help: 'Erste Zeitkonstante in s' },
      { name: 'T2', default: 0.2, tunable: true, help: 'Zweite Zeitkonstante in s' }],
    init: c => { if (!(c.p.T1 > 0 && c.p.T2 > 0)) throw new Error('T1 und T2 müssen größer als 0 sein'); },
    output: c => { c.y[0] = c.x[1]; },
    derivative: c => { c.dx[0] = (c.p.K * c.u[0] - c.x[0]) / c.p.T1; c.dx[1] = (c.x[0] - c.x[1]) / c.p.T2; } },
  { type: 'PT2', category: 'Kontinuierlich', label: 'PT2 (D, ω0)', inputs: 1, outputs: 1, states: 2, directFeedthrough: false,
    params: [{ name: 'K', default: 1, tunable: true }, { name: 'D', default: 0.3, tunable: true, help: 'Dämpfung: unter 1 schwingt die Sprungantwort über' },
      { name: 'w0', default: 2, tunable: true, help: 'Kennkreisfrequenz ω0 in 1/s: K·ω0²/(s² + 2·D·ω0·s + ω0²)' }],
    init: c => { if (!(c.p.w0 > 0)) throw new Error('w0 muss größer als 0 sein'); if (!(c.p.D >= 0)) throw new Error('D darf nicht negativ sein'); },
    output: c => { c.y[0] = c.x[0]; },
    derivative: c => { const w = c.p.w0; c.dx[0] = c.x[1]; c.dx[1] = w * w * (c.p.K * c.u[0] - c.x[0]) - 2 * c.p.D * w * c.x[1]; } },
  { type: 'DT1', category: 'Kontinuierlich', label: 'DT1 (Differenzierer)', inputs: 1, outputs: 1, states: 1, directFeedthrough: true,
    params: [{ name: 'K', default: 1, tunable: true }, { name: 'T', default: 0.01, tunable: true }],
    output: c => { c.y[0] = c.p.K / c.p.T * (c.u[0] - c.x[0]); },
    derivative: c => { c.dx[0] = (c.u[0] - c.x[0]) / c.p.T; } },
  { type: 'TransferFcn', category: 'Kontinuierlich', label: 'Übertragungsfunktion', inputs: 1, outputs: 1,
    states: tfStates,
    directFeedthrough: r => { try { const { b } = tfCoeffs(r.v.Zaehler, r.v.Nenner); return b[0] !== 0; } catch { return true; } },
    params: [{ name: 'Zaehler', default: [1], help: 'Koeffizienten in absteigenden Potenzen von s, z. B. 2 1 für 2s+1' },
      { name: 'Nenner', default: [1, 2, 1], help: 'z. B. 1 2 1 für s²+2s+1' }],
    init: c => { c.s.tf = tfCoeffs(c.v.Zaehler, c.v.Nenner); },
    output: c => {
      const { n, a, b } = c.s.tf as ReturnType<typeof tfCoeffs>;
      let y = b[0] * c.u[0];
      for (let j = 1; j <= n; j++) y += (b[j] - a[j] * b[0]) * c.x[n - j];
      c.y[0] = y;
    },
    derivative: c => {
      const { n, a } = c.s.tf as ReturnType<typeof tfCoeffs>;
      if (!n) return;
      for (let i = 0; i < n - 1; i++) c.dx[i] = c.x[i + 1];
      let d = c.u[0];
      for (let j = 1; j <= n; j++) d -= a[j] * c.x[n - j];
      c.dx[n - 1] = d;
    } },
  pidBlock('PID', 'PID-Regler', { name: 'N', default: 100, help: 'Filterkoeffizient des D-Anteils in 1/s. Wirkt höchstens bis 1/Schrittweite' }),
  pidBlock('PIDT1', 'PIDT1-Regler', { name: 'T1', default: 0.1, tunable: true, help: 'Verzögerung des D-Anteils in s. 0: so klein wie möglich (eine Schrittweite)' }, { Kd: 0.5, Tv: 0.25 }),
  { type: 'TransportDelay', category: 'Kontinuierlich', label: 'Totzeit', inputs: 1, outputs: 1,
    directFeedthrough: r => !(r.p.Totzeit > 0),
    params: [{ name: 'Totzeit', default: 0.5 }, { name: 'Anfangswert', default: 0 }],
    init: c => delayStart(c.s),
    output: c => { c.y[0] = c.p.Totzeit > 0 ? delayed(c.s, c.t, c.p.Totzeit, c.p.Anfangswert) : c.u[0]; },
    update: c => delayPush(c.s, c.t, c.u[0], c.p.Totzeit, c.h) },
  { type: 'PTn', category: 'Kontinuierlich', label: 'PTn (T_E, T_B)', inputs: 1, outputs: 1, states: ptnStates, directFeedthrough: false,
    params: [{ name: 'K', default: 1, tunable: true, help: 'Verstärkung (Endwert der Sprungantwort)' },
      { name: 'Eingabe', default: 0, options: ['T_E und T_B', 'n und T'], help: 'Aus Ersatztotzeit und Ausgleichszeit der Wendetangente (Strejc) oder direkt Ordnung und Zeitkonstante' },
      { name: 'T_E', default: 1, help: 'Ersatztotzeit T_E in s (Wendetangente schneidet die Nulllinie)', when: p => p.Eingabe !== 1 },
      { name: 'T_B', default: 5, help: 'Ausgleichszeit T_B in s (Wendetangente von 0 bis zum Endwert)', when: p => p.Eingabe !== 1 },
      { name: 'n', default: 3, help: 'Ordnung: n gleiche PT1-Glieder in Reihe', when: p => p.Eingabe === 1 },
      { name: 'T', default: 1, help: 'Zeitkonstante je PT1-Glied in s', when: p => p.Eingabe === 1 },
      { name: 'Totzeit', default: 0, help: 'Zusätzliche Totzeit in s', when: p => p.Eingabe === 1 }],
    init: c => {
      const q = c.s.q = ptnOf(c.p);
      if (c.x.length !== q.n) throw new Error('Ordnung passt nicht zu den Zuständen');
      delayStart(c.s); c.s.m = 0;
    },
    output: c => {
      const { n, Tt } = c.s.q;
      if (c.major) c.s.m = c.x[n - 1];
      c.y[0] = Tt > 0 ? delayed(c.s, c.t, Tt, 0) : c.x[n - 1];
    },
    derivative: c => {
      const { n, T } = c.s.q;
      c.dx[0] = (c.p.K * c.u[0] - c.x[0]) / T;
      for (let i = 1; i < n; i++) c.dx[i] = (c.x[i - 1] - c.x[i]) / T;
    },
    update: c => { if (c.s.q.Tt > 0) delayPush(c.s, c.t, c.s.m, c.s.q.Tt, c.h); } },

  // ---- Diskret ------------------------------------------------------------------------------------
  { type: 'UnitDelay', category: 'Diskret', label: 'Verzögerung z⁻¹', inputs: 1, outputs: 1, directFeedthrough: false,
    params: [{ name: 'Abtastzeit', default: 0.1 }, { name: 'Anfangswert', default: 0 }],
    init: c => { c.s.m = c.p.Anfangswert; c.s.next = undefined; },
    // neuer Wert erst ab dem nächsten Abtastzeitpunkt sichtbar: y(k) = u(k−1)
    output: c => { if (c.major && c.s.next !== undefined && hit(c.t, c.p.Abtastzeit)) { c.s.m = c.s.next; c.s.next = undefined; } c.y[0] = c.s.m; },
    update: c => { if (hit(c.t, c.p.Abtastzeit)) c.s.next = c.u[0]; } },
  { type: 'ZOH', category: 'Diskret', label: 'Halteglied', inputs: 1, outputs: 1, directFeedthrough: true,
    params: [{ name: 'Abtastzeit', default: 0.1 }],
    init: c => { c.s.m = 0; },
    output: c => { if (c.major && hit(c.t, c.p.Abtastzeit)) c.s.m = c.u[0]; c.y[0] = c.s.m; } },
  { type: 'DiscreteIntegrator', category: 'Diskret', label: 'Diskreter Integrator', inputs: 1, outputs: 1, directFeedthrough: false,
    params: [{ name: 'K', default: 1, tunable: true }, { name: 'Abtastzeit', default: 0.1 }, { name: 'Anfangswert', default: 0 }],
    init: c => { c.s.m = c.p.Anfangswert; c.s.next = undefined; },
    // Vorwärts-Euler: y(k) = y(k−1) + K·T·u(k−1)
    output: c => { if (c.major && c.s.next !== undefined && hit(c.t, c.p.Abtastzeit)) { c.s.m = c.s.next; c.s.next = undefined; } c.y[0] = c.s.m; },
    update: c => { if (hit(c.t, c.p.Abtastzeit)) c.s.next = c.s.m + c.p.K * c.p.Abtastzeit * c.u[0]; } },

  { type: 'Lookup', category: 'Unstetigkeiten', label: 'Kennlinie', inputs: 1, outputs: 1, directFeedthrough: true,
    params: [{ name: 'X', default: [0, 1], help: 'Stützpunkte x, streng steigend (Tabelle unten, CSV-Import)' }, { name: 'Y', default: [0, 1], help: 'Werte an den Stützpunkten' },
      { name: 'Interpolation', default: 0, options: INTERPOLATION }, { name: 'Extrapolation', default: 0, options: EXTRAPOLATION, help: 'Außerhalb der Stützpunkte: letzten Wert halten oder den Randabschnitt verlängern' }],
    init: c => {
      const problem = lookupProblem(c.v.X, c.v.Y);
      if (problem) throw new Error(problem);
      c.s.m = c.p.Interpolation === 2 ? splineM(c.v.X, c.v.Y) : c.v.X.map(() => 0);
    },
    output: c => { c.y[0] = lookup(c.u[0], c.v.X, c.v.Y, c.s.m, c.p.Interpolation, c.p.Extrapolation); } },

  { type: 'AdcSampling', category: 'Diskret', label: 'Rauschen durch Abtasten', inputs: 1, outputs: 1, directFeedthrough: true,
    params: [{ name: 'Min', default: 0, help: 'Kleinster Wert, den der Wandler misst' }, { name: 'Max', default: 10, help: 'Größter Wert' },
      { name: 'Bits', default: 12, help: 'Auflösung des Wandlers: 2^Bits Stufen' }, { name: 'Abtastintervall', default: 0.01, help: 'In s' }],
    init: c => {
      if (!(c.p.Max > c.p.Min)) throw new Error('Min muss kleiner als Max sein');
      if (!(Number.isInteger(c.p.Bits) && c.p.Bits >= 1 && c.p.Bits <= 24)) throw new Error('Bits: ganze Zahl von 1 bis 24');
      c.s.m = 0;
    },
    output: c => {
      if (c.major && hit(c.t, c.p.Abtastintervall)) {
        const lsb = (c.p.Max - c.p.Min) / (2 ** c.p.Bits - 1), u = Math.min(c.p.Max, Math.max(c.p.Min, c.u[0]));
        c.s.m = c.p.Min + Math.floor((u - c.p.Min) / lsb + 0.5) * lsb;
      }
      c.y[0] = c.s.m;
    } },

  // ---- Senken -------------------------------------------------------------------------------------
  { type: 'Scope', category: 'Senken', inputs: r => Math.max(1, Math.min(8, Math.round(r.p.Eingaenge))), outputs: 0, directFeedthrough: true,
    params: [{ name: 'Eingaenge', default: 4, help: '1 bis 8 Signale' }],
    output: () => {} },
  // Anzeigen wie in BORIS: zeigen den Wert am Ende, beim schrittweisen Simulieren den des Schritts, in Echtzeit laufend
  { type: 'Display', category: 'Senken', label: 'Anzeige', inputs: 1, outputs: 0, directFeedthrough: true, record: true,
    params: [{ name: 'Stellen', default: 3, help: 'Nachkommastellen' }, { name: 'Einheit', default: '', help: 'Text hinter der Zahl, z. B. m oder V' }],
    output: () => {} },
  { type: 'Bargraph', category: 'Senken', label: 'Bargraph', inputs: 1, outputs: 0, directFeedthrough: true, record: true,
    params: [{ name: 'Min', default: 0, help: 'Wert bei leerem Balken' }, { name: 'Max', default: 1, help: 'Wert bei vollem Balken' }],
    output: () => {} },
  { type: 'Lamp', category: 'Senken', label: 'Lampe (LED)', inputs: 1, outputs: 0, directFeedthrough: true, record: true,
    params: [{ name: 'Schwelle', default: 0.5, help: 'Leuchtet ab diesem Wert' }, { name: 'Farbe', default: 0, options: ['Grün', 'Rot', 'Gelb', 'Blau'] }],
    output: () => {} },
  { type: 'Spectrum', category: 'Senken', label: 'FFT (Spektrum)', inputs: 1, outputs: 0, directFeedthrough: true, record: true,
    params: [{ name: 'Start', default: 0, help: 'Erst ab dieser Zeit in s auswerten, z. B. nach dem Einschwingen' },
      { name: 'Fenster', default: 1, options: WINDOWS, help: 'Hann dämpft den Leckeffekt, Rechteck trifft Amplituden auf den Frequenzstützen genau' },
      { name: 'Skala', default: 0, options: SCALES }],
    output: () => {} },
  { type: 'ToWorkspace', category: 'Workspace', label: 'To Workspace', inputs: 1, outputs: 0, directFeedthrough: true, record: true,
    params: [{ name: 'Variable', default: 'simout', help: 'Name der Variablen im Workspace. Skripte lesen sie mit simout.T und simout.Y' }],
    output: () => {} },
  { type: 'FromWorkspace', category: 'Workspace', label: 'From Workspace', inputs: 0, outputs: 1, directFeedthrough: false,
    params: [{ name: 'Daten', default: [0, 0, 1, 1], help: 'Variable mit einer Zeitreihe oder einer Matrix [t y], oder Wertepaare t y t y …' }],
    init: c => {
      const d = c.v.Daten;
      if (d.length % 2) throw new Error('Daten: Zeitreihe oder Matrix mit zwei Spalten [t y] erwartet');
      for (let i = 2; i < d.length; i += 2) if (!(d[i] > d[i - 2])) throw new Error('Daten: die Zeiten müssen aufsteigen');
    },
    output: c => {
      // linear interpoliert, außerhalb bleibt der erste oder letzte Wert stehen
      const d = c.v.Daten, n = d.length / 2;
      let lo = 0, hi = n - 1;
      if (c.t <= d[0]) { c.y[0] = d[1]; return; }
      if (c.t >= d[2 * hi]) { c.y[0] = d[2 * hi + 1]; return; }
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (d[2 * m] <= c.t) lo = m; else hi = m; }
      c.y[0] = d[2 * lo + 1] + (d[2 * hi + 1] - d[2 * lo + 1]) * (c.t - d[2 * lo]) / (d[2 * hi] - d[2 * lo]);
    } },

  { type: 'VariableValue', category: 'Quellen', label: 'Variable Value', inputs: 0, outputs: 1, directFeedthrough: false,
    params: [{ name: 'Startwert', default: 1, tunable: true }, { name: 'Min', default: 0, tunable: true }, { name: 'Max', default: 10, tunable: true },
      { name: 'Skalierung', default: 0, tunable: true, options: ['linear', 'logarithmisch'] },
      { name: 'Schrittweite', default: 0.1, tunable: true, help: 'Je Tastendruck. Logarithmisch in Dekaden: 0.1 ändert den Wert um 26 %' },
      { name: 'TasteAuf', default: '', tunable: true, key: true }, { name: 'TasteAb', default: '', tunable: true, key: true }],
    output: c => { c.y[0] = Math.min(c.p.Max, Math.max(c.p.Min, c.p.Startwert)); } },

  // ---- Submodelle (engine/submodel.ts) --------------------------------------------------------------
  // Ein- und Ausgang reichen beim Rechnen nur durch. Den Block "Submodell" gibt es dann nicht mehr.
  { type: 'Submodel', category: 'Submodelle', label: 'Submodell', inputs: 0, outputs: 0, directFeedthrough: true, params: [], output: () => {} },
  { type: 'SubIn', category: 'Submodelle', label: 'Submodelleingang', inputs: 1, outputs: 1, directFeedthrough: true,
    params: [{ name: 'Nummer', default: 1, help: 'Reihenfolge der Eingänge am Submodell' }], output: c => { c.y[0] = c.u[0]; } },
  { type: 'SubOut', category: 'Submodelle', label: 'Submodellausgang', inputs: 1, outputs: 1, directFeedthrough: true,
    params: [{ name: 'Nummer', default: 1, help: 'Reihenfolge der Ausgänge am Submodell' }], output: c => { c.y[0] = c.u[0]; } },

  // ---- Hardware -----------------------------------------------------------------------------------
  // Mit dem Gerät verbunden sind sie nur in Echtzeit (engine/realtime.ts). Sonst liefern Eingänge den Testwert, Ausgänge werden aufgezeichnet.
  { type: 'DigitalIn', category: 'Hardware', label: 'Digitaler Eingang', inputs: 0, outputs: 1, directFeedthrough: false,
    params: [{ name: 'Pin', default: 1 }, { name: 'Pull', default: 0, options: ['keiner', 'Pull-up', 'Pull-down'] }, TEST],
    output: c => { c.y[0] = c.hw?.read(c.p.Pin, c.t) ?? c.p.Testwert; } },
  { type: 'DigitalOut', category: 'Hardware', label: 'Digitaler Ausgang', inputs: 1, outputs: 0, directFeedthrough: true, record: true,
    params: [{ name: 'Pin', default: 1, help: 'Ab 0.5 ist der Ausgang an' }], output: () => {} },
  { type: 'AnalogIn', category: 'Hardware', label: 'Analoger Eingang', inputs: 0, outputs: 1, directFeedthrough: false,
    params: [{ name: 'Pin', default: 1 }, { name: 'Min', default: 0, tunable: true, help: 'Ausgabe beim Messwert 0' }, { name: 'Max', default: 4095, tunable: true, help: 'Ausgabe beim Messwert 4095' },
      { ...TEST, help: 'Messwert 0 bis 4095, wenn kein Gerät mitläuft' }],
    output: c => { c.y[0] = c.p.Min + (c.hw?.read(c.p.Pin, c.t) ?? c.p.Testwert) * (c.p.Max - c.p.Min) / 4095; } },
  { type: 'PwmOut', category: 'Hardware', label: 'PWM-Ausgang', inputs: 1, outputs: 0, directFeedthrough: true, record: true,
    params: [{ name: 'Pin', default: 1, help: 'Eingang 0 bis 4095, 4095 ist dauernd an' }, { name: 'Frequenz', default: PWM_HZ, help: 'In Hz. Je nach Gerät teilen sich mehrere Ausgänge eine Frequenz' }], output: () => {} },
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
