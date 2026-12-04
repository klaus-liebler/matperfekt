// Eingebaute Blöcke. Parameternamen sind Teil des Dateiformats (.mpm.json): nicht umbenennen.
import { hit, type BlockType, type Resolved } from './block';

const fmt = (x: number) => String(+x.toPrecision(4));
const poly = (c: number[], s = 's') => {
  const n = c.length - 1;
  const terms = c.map((k, i) => {
    const e = n - i;
    if (k === 0) return '';
    const kk = e > 0 && k === 1 ? '' : fmt(k);
    return kk + (e > 1 ? `${s}^${e}` : e === 1 ? s : '');
  }).filter(Boolean);
  return terms.join('+').replace(/\+-/g, '−') || '0';
};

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

export const library: BlockType[] = [
  // ---- Quellen ------------------------------------------------------------------------------------
  { type: 'Sine', category: 'Quellen', label: 'Sinus', inputs: 0, outputs: 1, directFeedthrough: false,
    params: [{ name: 'Amplitude', default: 1, tunable: true }, { name: 'Frequenz_Hz', default: 1, tunable: true },
      { name: 'Phase_rad', default: 0 }, { name: 'Offset', default: 0, tunable: true }],
    text: () => '∿',
    output: c => { c.y[0] = c.p.Offset + c.p.Amplitude * Math.sin(2 * Math.PI * c.p.Frequenz_Hz * c.t + c.p.Phase_rad); } },
  { type: 'Step', category: 'Quellen', label: 'Sprung', inputs: 0, outputs: 1, directFeedthrough: false,
    params: [{ name: 'Zeit', default: 1 }, { name: 'Endwert', default: 1, tunable: true }, { name: 'Anfangswert', default: 0 }],
    text: () => '⌐ Sprung',
    output: c => { c.y[0] = c.t >= c.p.Zeit - 1e-12 ? c.p.Endwert : c.p.Anfangswert; } },
  { type: 'Ramp', category: 'Quellen', label: 'Rampe', inputs: 0, outputs: 1, directFeedthrough: false,
    params: [{ name: 'Steigung', default: 1, tunable: true }, { name: 'Startzeit', default: 0 }, { name: 'Anfangswert', default: 0 }],
    text: r => `Rampe ${fmt(r.p.Steigung)}/s`,
    output: c => { c.y[0] = c.p.Anfangswert + (c.t > c.p.Startzeit ? c.p.Steigung * (c.t - c.p.Startzeit) : 0); } },
  { type: 'Pulse', category: 'Quellen', label: 'Puls', inputs: 0, outputs: 1, directFeedthrough: false,
    params: [{ name: 'Amplitude', default: 1, tunable: true }, { name: 'Periode', default: 2 }, { name: 'Breite_Prozent', default: 50 },
      { name: 'Verzoegerung', default: 0 }],
    text: () => '⊓⊓ Puls',
    output: c => {
      const t = c.t - c.p.Verzoegerung, P = c.p.Periode;
      const ph = t - P * Math.floor(t / P + 1e-12);
      c.y[0] = t >= -1e-12 && ph < P * c.p.Breite_Prozent / 100 - 1e-12 ? c.p.Amplitude : 0;
    } },
  { type: 'Constant', category: 'Quellen', label: 'Konstante', inputs: 0, outputs: 1, directFeedthrough: false,
    params: [{ name: 'Wert', default: 1, tunable: true }],
    text: r => fmt(r.p.Wert),
    output: c => { c.y[0] = c.p.Wert; } },
  { type: 'Clock', category: 'Quellen', label: 'Zeit', inputs: 0, outputs: 1, directFeedthrough: false, params: [],
    text: () => '⏱ t',
    output: c => { c.y[0] = c.t; } },
  { type: 'Noise', category: 'Quellen', label: 'Rauschen', inputs: 0, outputs: 1, directFeedthrough: false,
    params: [{ name: 'Standardabweichung', default: 0.1, tunable: true }, { name: 'Mittelwert', default: 0 },
      { name: 'Abtastzeit', default: 0.01 }, { name: 'Startwert_Zufall', default: 1 }],
    text: () => 'Rauschen',
    init: c => { c.s.seed = c.p.Startwert_Zufall | 0; c.s.val = gaussian(c.s); },
    output: c => { c.y[0] = c.p.Mittelwert + c.p.Standardabweichung * c.s.val; },
    update: c => { if (hit(c.t + c.h, c.p.Abtastzeit)) c.s.val = gaussian(c.s); } },

  // ---- Mathematik ---------------------------------------------------------------------------------
  { type: 'Gain', category: 'Mathematik', label: 'Verstärkung', inputs: 1, outputs: 1, directFeedthrough: true,
    params: [{ name: 'K', default: 2, tunable: true }],
    text: r => `× ${fmt(r.p.K)}`,
    output: c => { c.y[0] = c.p.K * c.u[0]; } },
  { type: 'Sum', category: 'Mathematik', label: 'Summe', inputs: 2, outputs: 1, directFeedthrough: true,
    params: [{ name: 'Vorzeichen2', default: -1, help: '+1 oder −1 für den zweiten Eingang' }],
    text: r => (r.p.Vorzeichen2 < 0 ? 'Σ (+ −)' : 'Σ (+ +)'),
    output: c => { c.y[0] = c.u[0] + c.p.Vorzeichen2 * c.u[1]; } },
  { type: 'Product', category: 'Mathematik', label: 'Produkt', inputs: 2, outputs: 1, directFeedthrough: true, params: [],
    text: () => 'Π',
    output: c => { c.y[0] = c.u[0] * c.u[1]; } },
  { type: 'Abs', category: 'Mathematik', label: 'Betrag', inputs: 1, outputs: 1, directFeedthrough: true, params: [],
    text: () => '|u|',
    output: c => { c.y[0] = Math.abs(c.u[0]); } },
  { type: 'Saturation', category: 'Mathematik', label: 'Begrenzung', inputs: 1, outputs: 1, directFeedthrough: true,
    params: [{ name: 'Min', default: -1, tunable: true }, { name: 'Max', default: 1, tunable: true }],
    text: r => `⟋ [${fmt(r.p.Min)}, ${fmt(r.p.Max)}]`,
    output: c => { c.y[0] = Math.min(c.p.Max, Math.max(c.p.Min, c.u[0])); } },
  { type: 'DeadZone', category: 'Mathematik', label: 'Totzone', inputs: 1, outputs: 1, directFeedthrough: true,
    params: [{ name: 'Start', default: -0.5, tunable: true }, { name: 'Ende', default: 0.5, tunable: true }],
    text: () => '—⟋ Totzone',
    output: c => { const u = c.u[0]; c.y[0] = u > c.p.Ende ? u - c.p.Ende : u < c.p.Start ? u - c.p.Start : 0; } },
  { type: 'Relay', category: 'Mathematik', label: 'Relais (Hysterese)', inputs: 1, outputs: 1, directFeedthrough: true,
    params: [{ name: 'Ein_ab', default: 0.1, tunable: true }, { name: 'Aus_ab', default: -0.1, tunable: true },
      { name: 'Wert_Ein', default: 1, tunable: true }, { name: 'Wert_Aus', default: 0, tunable: true }],
    text: () => '⊐⊏ Relais',
    init: c => { c.s.on = false; },
    output: c => {
      let on = c.s.on as boolean;
      if (c.u[0] >= c.p.Ein_ab) on = true; else if (c.u[0] <= c.p.Aus_ab) on = false;
      if (c.major) c.s.on = on;
      c.y[0] = on ? c.p.Wert_Ein : c.p.Wert_Aus;
    } },
  { type: 'Switch', category: 'Mathematik', label: 'Umschalter', inputs: 3, outputs: 1, directFeedthrough: true,
    params: [{ name: 'Schwelle', default: 0, tunable: true }],
    text: r => `u2 ≥ ${fmt(r.p.Schwelle)} ?`,
    output: c => { c.y[0] = c.u[1] >= c.p.Schwelle ? c.u[0] : c.u[2]; } },
  { type: 'RateLimiter', category: 'Mathematik', label: 'Steigungsbegrenzer', inputs: 1, outputs: 1, directFeedthrough: true,
    params: [{ name: 'Steigend', default: 1, tunable: true }, { name: 'Fallend', default: -1, tunable: true }],
    text: () => '⟋ max. Steigung',
    init: c => { c.s.prev = undefined; c.s.tPrev = 0; },
    output: c => {
      const u = c.u[0];
      if (c.s.prev === undefined) { c.y[0] = u; return; }
      const dt = c.t - c.s.tPrev;
      c.y[0] = Math.min(c.s.prev + c.p.Steigend * dt, Math.max(c.s.prev + c.p.Fallend * dt, u));
    },
    update: c => { c.s.prev = c.y[0]; c.s.tPrev = c.t; } },

  // ---- Kontinuierlich -----------------------------------------------------------------------------
  { type: 'Integrator', category: 'Kontinuierlich', inputs: 1, outputs: 1, states: 1, directFeedthrough: false,
    params: [{ name: 'Startwert', default: 0 }],
    text: () => '1/s',
    init: c => { c.x[0] = c.p.Startwert; },
    output: c => { c.y[0] = c.x[0]; },
    derivative: c => { c.dx[0] = c.u[0]; } },
  { type: 'PT1', category: 'Kontinuierlich', inputs: 1, outputs: 1, states: 1, directFeedthrough: false,
    params: [{ name: 'K', default: 1, tunable: true }, { name: 'T', default: 0.5, tunable: true }],
    text: r => `${fmt(r.p.K)}/(${fmt(r.p.T)}s+1)`,
    output: c => { c.y[0] = c.x[0]; },
    derivative: c => { c.dx[0] = (c.p.K * c.u[0] - c.x[0]) / c.p.T; } },
  { type: 'DT1', category: 'Kontinuierlich', label: 'DT1 (Differenzierer)', inputs: 1, outputs: 1, states: 1, directFeedthrough: true,
    params: [{ name: 'K', default: 1, tunable: true }, { name: 'T', default: 0.01, tunable: true }],
    text: r => `${fmt(r.p.K)}s/(${fmt(r.p.T)}s+1)`,
    output: c => { c.y[0] = c.p.K / c.p.T * (c.u[0] - c.x[0]); },
    derivative: c => { c.dx[0] = (c.u[0] - c.x[0]) / c.p.T; } },
  { type: 'TransferFcn', category: 'Kontinuierlich', label: 'Übertragungsfunktion', inputs: 1, outputs: 1,
    states: tfStates,
    directFeedthrough: r => { try { const { b } = tfCoeffs(r.v.Zaehler, r.v.Nenner); return b[0] !== 0; } catch { return true; } },
    params: [{ name: 'Zaehler', default: [1], help: 'Koeffizienten in absteigenden Potenzen von s, z. B. 2 1 für 2s+1' },
      { name: 'Nenner', default: [1, 2, 1], help: 'z. B. 1 2 1 für s²+2s+1' }],
    text: r => `${poly(r.v.Zaehler)} / ${poly(r.v.Nenner)}`,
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
  { type: 'PID', category: 'Kontinuierlich', label: 'PID-Regler', inputs: 1, outputs: 1, states: 2, directFeedthrough: true,
    params: [{ name: 'Kp', default: 2, tunable: true }, { name: 'Ki', default: 1, tunable: true },
      { name: 'Kd', default: 0, tunable: true }, { name: 'N', default: 100, help: 'Filterkoeffizient des D-Anteils' }],
    text: r => (r.p.Kd ? 'PID' : 'PI'),
    output: c => { c.y[0] = c.p.Kp * c.u[0] + c.p.Ki * c.x[0] + c.p.Kd * c.p.N * (c.u[0] - c.x[1]); },
    derivative: c => { c.dx[0] = c.u[0]; c.dx[1] = c.p.N * (c.u[0] - c.x[1]); } },
  { type: 'TransportDelay', category: 'Kontinuierlich', label: 'Totzeit', inputs: 1, outputs: 1,
    directFeedthrough: r => !(r.p.Totzeit > 0),
    params: [{ name: 'Totzeit', default: 0.5 }, { name: 'Anfangswert', default: 0 }],
    text: r => `e^(−${fmt(r.p.Totzeit)}s)`,
    init: c => { c.s.t = [] as number[]; c.s.u = [] as number[]; },
    output: c => {
      const T = c.p.Totzeit;
      if (!(T > 0)) { c.y[0] = c.u[0]; return; }
      const ts: number[] = c.s.t, us: number[] = c.s.u, tq = c.t - T;
      if (!ts.length || tq < ts[0] - 1e-12) { c.y[0] = c.p.Anfangswert; return; }
      // Binärsuche, dann linear interpolieren
      let lo = 0, hi = ts.length - 1;
      if (tq >= ts[hi]) { c.y[0] = us[hi]; return; }
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (ts[m] <= tq) lo = m; else hi = m; }
      const w = (tq - ts[lo]) / (ts[hi] - ts[lo]);
      c.y[0] = us[lo] + w * (us[hi] - us[lo]);
    },
    update: c => {
      const ts: number[] = c.s.t, us: number[] = c.s.u;
      ts.push(c.t); us.push(c.u[0]);
      // nicht mehr benötigte Werte verwerfen
      let drop = 0;
      while (drop < ts.length - 2 && ts[drop + 1] < c.t - c.p.Totzeit - c.h) drop++;
      if (drop > 1000) { ts.splice(0, drop); us.splice(0, drop); }
    } },

  // ---- Diskret ------------------------------------------------------------------------------------
  { type: 'UnitDelay', category: 'Diskret', label: 'Verzögerung z⁻¹', inputs: 1, outputs: 1, directFeedthrough: false,
    params: [{ name: 'Abtastzeit', default: 0.1 }, { name: 'Anfangswert', default: 0 }],
    text: r => `z⁻¹ (${fmt(r.p.Abtastzeit)} s)`,
    init: c => { c.s.m = c.p.Anfangswert; c.s.next = undefined; },
    // neuer Wert erst ab dem nächsten Abtastzeitpunkt sichtbar: y(k) = u(k−1)
    output: c => { if (c.major && c.s.next !== undefined && hit(c.t, c.p.Abtastzeit)) { c.s.m = c.s.next; c.s.next = undefined; } c.y[0] = c.s.m; },
    update: c => { if (hit(c.t, c.p.Abtastzeit)) c.s.next = c.u[0]; } },
  { type: 'ZOH', category: 'Diskret', label: 'Halteglied', inputs: 1, outputs: 1, directFeedthrough: true,
    params: [{ name: 'Abtastzeit', default: 0.1 }],
    text: r => `ZOH ${fmt(r.p.Abtastzeit)} s`,
    init: c => { c.s.m = 0; },
    output: c => { if (c.major && hit(c.t, c.p.Abtastzeit)) c.s.m = c.u[0]; c.y[0] = c.s.m; } },
  { type: 'DiscreteIntegrator', category: 'Diskret', label: 'Diskreter Integrator', inputs: 1, outputs: 1, directFeedthrough: false,
    params: [{ name: 'K', default: 1, tunable: true }, { name: 'Abtastzeit', default: 0.1 }, { name: 'Anfangswert', default: 0 }],
    text: r => `${fmt(r.p.K)}·T/(z−1)`,
    init: c => { c.s.m = c.p.Anfangswert; c.s.next = undefined; },
    // Vorwärts-Euler: y(k) = y(k−1) + K·T·u(k−1)
    output: c => { if (c.major && c.s.next !== undefined && hit(c.t, c.p.Abtastzeit)) { c.s.m = c.s.next; c.s.next = undefined; } c.y[0] = c.s.m; },
    update: c => { if (hit(c.t, c.p.Abtastzeit)) c.s.next = c.s.m + c.p.K * c.p.Abtastzeit * c.u[0]; } },

  // ---- Senken -------------------------------------------------------------------------------------
  { type: 'Scope', category: 'Senken', inputs: r => Math.max(1, Math.min(8, Math.round(r.p.Eingaenge))), outputs: 0, directFeedthrough: true,
    params: [{ name: 'Eingaenge', default: 2, help: '1 bis 8 Signale' }],
    text: () => 'Scope',
    output: () => {} },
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
