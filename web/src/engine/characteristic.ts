// Kennlinie messen (Block „Kennlinie messen“, App „Kennlinie erstellen“): Stellwert u stufenweise setzen, je Stufe den
// Beharrungswert von y messen. Reine Logik ohne Oberfläche und ohne Uhr: feed(t, y) bekommt jeden Messwert und antwortet
// mit dem Stellwert, der jetzt gelten soll. So lässt sie sich mit einer simulierten Strecke testen (test/characteristic.test.ts).
//
// Sicherheit: Überschreitet y eine Grenze (zwei Messwerte nacheinander), geht u sofort auf den sicheren Wert und die
// Messung endet, auch mitten in einer Stufe. Kommt y einer Grenze bis auf den Abstand nahe (oder sagt die letzte Stufe
// voraus, dass die nächste darüber ginge), wird u nicht weiter erhöht.
//
// Intelligenter Modus: Die ersten beiden Stufen mit einem Sprung lernen. Sie gehen weiter, sobald y sichtbar umgestellt
// hat, im Mittelungsfenster ruht und seit dem Ende des Einschwingens (im Nachhinein: ab wann y im Band um den Endwert
// blieb) mindestens das Doppelte der Einschwingzeit vergangen ist, spätestens nach 5·T_Σ. Danach wartet jede Stufe
// 1,2 · gelernte Einschwingzeit + Mittelung, dann noch so lange, bis y ruht (Steigung im Fenster im Rauschen),
// höchstens 10·T_Σ. Eine Stufe ohne Sprung (erste Stufe gleich dem sicheren Wert) wartet nur, bis y ruht.
import type { ParamValue } from './block';

export interface SweepSettings {
  uStart: number; uEnd: number; step: number;
  /** Danach in denselben Stufen zurück (Hysterese) */
  back: boolean;
  /** Geschätzte Summenzeitkonstante T_Σ in s */
  tSum: number;
  /** Mittelung am Ende jeder Stufe in s */
  average: number;
  yMin?: number; yMax?: number;
  /** Sicherheitsabstand zu den Grenzen */
  margin: number;
  /** Sicherer Stellwert */
  uSafe: number;
  smart: boolean;
}

export interface SweepPoint {
  u: number;
  /** Mittelwert und Standardabweichung im Mittelungsfenster */
  y: number; sd: number;
  /** Gewartete Zeit dieser Stufe in s */
  wait: number;
  dir: 'auf' | 'ab';
  /** Eingeschwungen (sonst Ende der Höchstwartezeit) */
  steady: boolean;
}

export type SweepState = 'bereit' | 'läuft' | 'fertig' | 'gestoppt' | 'abgebrochen';

/** Grenze aus einem Textfeld: leer oder „inf“ heißt keine; Komma als Dezimaltrenner */
export function parseLimit(v: ParamValue | undefined): number | undefined {
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  if (typeof v !== 'string') return undefined;
  const s = v.trim().replace(',', '.');
  if (!s || /^[+-]?inf$/i.test(s)) return undefined;
  const n = Number(s);
  if (!Number.isFinite(n)) throw new Error(`„${v}“ ist keine Zahl`);
  return n;
}

/** Einstellungen aus den Parametern des Blocks (Zahlen schon ausgerechnet, siehe numericParams) */
export function settingsOf(p: Record<string, ParamValue>): SweepSettings {
  const num = (k: string, d: number) => { const v = p[k]; return typeof v === 'number' ? v : Array.isArray(v) ? Number(v[0]) : d; };
  return {
    uStart: num('u_Start', 0), uEnd: num('u_Ende', 4095), step: num('Schrittweite', 256), back: num('Rueckweg', 0) > 0,
    tSum: num('T_Summe', 2), average: num('Mittelung', 1), yMin: parseLimit(p.y_Min), yMax: parseLimit(p.y_Max),
    margin: Math.abs(num('Abstand', 0)), uSafe: num('Startwert', 0), smart: num('Intelligent', 1) > 0,
  };
}

/** Was an den Einstellungen nicht stimmt, sonst undefined */
export function settingsProblem(s: SweepSettings): string | undefined {
  if (![s.uStart, s.uEnd, s.step, s.tSum, s.average, s.margin, s.uSafe].every(Number.isFinite)) return 'Alle Werte müssen Zahlen sein';
  if (s.step <= 0) return 'Die Schrittweite muss größer als 0 sein';
  if (s.uStart === s.uEnd) return 'u_Start und u_Ende sind gleich';
  if (Math.abs(s.uEnd - s.uStart) / s.step > 1000) return 'Mehr als 1000 Stufen: Schrittweite vergrößern';
  if (s.tSum <= 0) return 'T_Σ muss größer als 0 sein';
  if (s.average <= 0) return 'Die Mittelung muss größer als 0 s sein';
  if (s.yMin !== undefined && s.yMax !== undefined && s.yMin >= s.yMax) return 'y_Min muss kleiner als y_Max sein';
  return undefined;
}

/** Stellwerte der Messung: hinauf von u_Start bis u_Ende (das letzte immer genau u_Ende), mit Rückweg wieder hinunter */
export function sweepPlan(s: SweepSettings): { u: number; dir: 'auf' | 'ab' }[] {
  const sign = Math.sign(s.uEnd - s.uStart), n = Math.ceil(Math.abs(s.uEnd - s.uStart) / s.step - 1e-9), up: number[] = [];
  for (let i = 0; i < n; i++) up.push(+(s.uStart + sign * i * s.step).toPrecision(12));
  up.push(s.uEnd);
  return [...up.map(u => ({ u, dir: 'auf' as const })), ...(s.back ? up.slice(0, -1).reverse().map(u => ({ u, dir: 'ab' as const })) : [])];
}

/** Lineare Regression über die Messwerte: Mittelwert, Standardabweichung um die Gerade, Steigung */
export function windowStats(t: number[], y: number[]) {
  const n = y.length;
  if (!n) return { mean: NaN, sd: NaN, slope: 0, n };
  let st = 0, sy = 0;
  for (let i = 0; i < n; i++) { st += t[i]; sy += y[i]; }
  const mt = st / n, my = sy / n;
  let stt = 0, sty = 0;
  for (let i = 0; i < n; i++) { stt += (t[i] - mt) ** 2; sty += (t[i] - mt) * (y[i] - my); }
  const slope = stt > 0 ? sty / stt : 0;
  let ss = 0, raw = 0;
  for (let i = 0; i < n; i++) { ss += (y[i] - my - slope * (t[i] - mt)) ** 2; raw += (y[i] - my) ** 2; }
  return { mean: my, sd: Math.sqrt(raw / Math.max(1, n - 1)), resid: Math.sqrt(ss / Math.max(1, n - 2)), slope, n };
}

/** Ruht y im Fenster? Die Drift über das Fenster (Steigung · Dauer) liegt im Rauschen oder unter 2 % der Änderung dieser Stufe */
export function isSteady(t: number[], y: number[], change: number) {
  const s = windowStats(t, y);
  if (s.n < 5) return false;
  const span = t[t.length - 1] - t[0], noise = s.resid ?? 0;
  return Math.abs(s.slope) * span <= Math.max(3 * noise * Math.sqrt(12 / s.n), 0.25 * noise, 0.02 * Math.abs(change), 1e-9 * (1 + Math.abs(s.mean)));
}

/** Einschwingzeit einer Stufe im Nachhinein: ab wann blieb y (geglättet über 5 Werte) im Band um den Endwert? */
export function settleTime(t: number[], y: number[], end: number, sd: number, change: number) {
  const band = Math.max(4 * sd, 0.02 * Math.abs(change), 1e-9 * (1 + Math.abs(end))), k = 5;
  let sum = 0, last = -1;
  for (let i = 0; i < y.length; i++) {
    sum += y[i] - (i >= k ? y[i - k] : 0);
    const m = sum / Math.min(i + 1, k);
    if (Math.abs(m - end) > band) last = i;
  }
  return last < 0 ? 0 : t[last] - t[0];
}

/** Ablauf einer Messung. start(t) liefert den ersten Stellwert, feed(t, y) danach jeweils den geltenden. */
export class Sweep {
  readonly plan: { u: number; dir: 'auf' | 'ab' }[];
  points: SweepPoint[] = [];
  state: SweepState = 'bereit';
  message = '';
  /** Hinweise im Lauf (Grenze nahe, nicht eingeschwungen) */
  notes: string[] = [];
  index = 0;
  u: number;
  /** Wartezeit je Stufe, die gerade gilt (s) */
  wait: number;
  /** Gelernte Einschwingzeit (s), intelligenter Modus */
  learned?: number;
  /** Alle Messwerte für die Zeitverläufe */
  trace = { t: [] as number[], y: [] as number[], u: [] as number[] };
  private stepStart = 0;
  private ts: number[] = [];
  private ys: number[] = [];
  private over = 0;
  private settles: number[] = [];
  private stepY0 = NaN;
  /** Stellwert dieser Stufe wie zuvor (erste Stufe gleich dem sicheren Wert): kein Sprung, keine Totzeit abzuwarten */
  private same = false;

  constructor(readonly s: SweepSettings) {
    this.plan = sweepPlan(s);
    this.u = s.uSafe;
    this.wait = this.nominal;
  }
  /** Wartezeit nach der Ersteinschätzung: 5·T_Σ */
  get nominal() { return 5 * this.s.tSum; }
  /** Höchstens so lange je Stufe (intelligenter Modus): 10·T_Σ */
  get maxWait() { return 10 * this.s.tSum; }
  /** Mittelungsfenster, höchstens die halbe Wartezeit */
  get window() { return Math.min(this.s.average, this.wait / 2); }
  get running() { return this.state === 'läuft'; }
  /** Erste Stufen: volle Wartezeit, daraus lernen */
  private get learning() { return this.s.smart && this.settles.length < 2; }

  start(t: number) {
    this.state = 'läuft';
    this.begin(t, 0);
    return this.u;
  }

  private begin(t: number, i: number) {
    this.same = i === 0 ? this.plan[0].u === this.s.uSafe : this.plan[i].u === this.plan[i - 1].u;
    this.index = i;
    this.u = this.plan[i].u;
    this.stepStart = t;
    this.ts = []; this.ys = [];
    this.stepY0 = NaN;
  }

  /** Messwert y zur Zeit t. Antwort: der Stellwert, der jetzt gelten soll. */
  feed(t: number, y: number): number {
    if (!this.running) return this.u;
    this.trace.t.push(t); this.trace.y.push(y); this.trace.u.push(this.u);
    if (!Number.isFinite(y)) { this.abort(`Messwert ${y} bei u = ${this.u}`); return this.u; }
    const { yMin, yMax } = this.s;
    if ((yMax !== undefined && y > yMax) || (yMin !== undefined && y < yMin)) {
      if (++this.over >= 2) {
        const which = yMax !== undefined && y > yMax ? `y = ${fmt(y)} > y_Max = ${fmt(yMax)}` : `y = ${fmt(y)} < y_Min = ${fmt(yMin!)}`;
        this.abort(`Grenze überschritten: ${which} bei u = ${fmt(this.u)}`);
        return this.u;
      }
    } else this.over = 0;
    this.ts.push(t); this.ys.push(y);
    if (Number.isNaN(this.stepY0) && this.ys.length >= 3) this.stepY0 = (this.ys[0] + this.ys[1] + this.ys[2]) / 3;
    const el = t - this.stepStart, w = this.window;
    // Intelligent und noch am Lernen: früher weiter, wenn y sichtbar umgestellt hat und seit der Einschwingzeit
    // (im Nachhinein) mindestens das Doppelte davon ruht. Ohne Änderung des Stellwerts genügt Ruhe im Fenster
    const early = this.learning && el >= 2 * w && this.ys.length % 10 === 0;
    if (!early && el < (this.learning ? this.nominal : this.wait)) return this.u;
    // Fenster am Ende der Stufe
    let k = this.ts.length - 1;
    while (k > 0 && this.ts[k - 1] >= t - w) k--;
    const wt = this.ts.slice(k), wy = this.ys.slice(k), stats = windowStats(wt, wy), change = stats.mean - this.stepY0;
    let steady = true;
    if (this.s.smart) {
      steady = isSteady(wt, wy, Number.isFinite(change) ? change : 0);
      if (early && el < this.nominal) {
        if (!steady) return this.u;
        if (!this.same) {
          const visible = Math.abs(change) > Math.max(10 * (stats.resid ?? 0), 1e-9 * (1 + Math.abs(stats.mean)));
          if (!visible || el < 3 * settleTime(this.ts, this.ys, stats.mean, stats.sd, change)) return this.u;
        }
      } else if (!steady && el < this.maxWait) return this.u;
    }
    this.finish(t, el, stats.mean, stats.sd, steady, change);
    return this.u;
  }

  private finish(t: number, el: number, mean: number, sd: number, steady: boolean, change: number) {
    const step = this.plan[this.index];
    if (!steady) this.notes.push(`u = ${fmt(step.u)}: nach ${fmt(el)} s noch nicht eingeschwungen`);
    if (this.s.smart && !this.same) {
      this.settles.push(settleTime(this.ts, this.ys, mean, sd, Number.isFinite(change) ? change : 0));
      if (this.settles.length >= 2) {
        // Die langsamste der letzten drei Stufen zählt
        this.learned = Math.max(...this.settles.slice(-3));
        this.wait = Math.min(this.maxWait, Math.max(2 * Math.min(this.s.average, this.nominal / 2), 1.2 * this.learned + this.s.average));
      }
    }
    const prev = [...this.points].reverse().find(p => p.dir === step.dir);
    this.points.push({ u: step.u, y: mean, sd, wait: el, dir: step.dir, steady });
    let next = this.index + 1;
    // Grenze nahe: nicht weiter in diese Richtung. Vorhersage aus der Änderung zur vorigen Stufe
    const near = this.near(mean, prev ? mean - prev.y : 0);
    if (near && next < this.plan.length) {
      if (step.dir === 'auf' && this.s.back) {
        this.notes.push(`${near}: u nicht weiter erhöht, Rückweg ab u = ${fmt(step.u)}`);
        const down = this.plan.filter(p => p.dir === 'auf' && (this.plan[0].u <= step.u ? p.u < step.u : p.u > step.u)).reverse().map(p => ({ u: p.u, dir: 'ab' as const }));
        this.plan.splice(next, this.plan.length - next, ...down);
      } else {
        this.notes.push(`${near}: u nicht weiter verstellt`);
        next = this.plan.length;
      }
    }
    if (next >= this.plan.length) { this.end('fertig', `Kennlinie fertig: ${this.points.length} Stufen`); return; }
    this.begin(t, next);
  }

  /** Grund, warum die nächste Stufe einer Grenze zu nahe käme, sonst leer. Vorhersage: dieselbe Änderung wie zur vorigen Stufe */
  private near(y: number, delta: number) {
    const { yMin, yMax, margin } = this.s, ahead = y + delta;
    if (yMax !== undefined && y >= yMax - margin) return `y = ${fmt(y)} nahe y_Max = ${fmt(yMax)}`;
    if (yMin !== undefined && y <= yMin + margin) return `y = ${fmt(y)} nahe y_Min = ${fmt(yMin)}`;
    if (yMax !== undefined && ahead >= yMax - margin) return `nächste Stufe voraussichtlich y ≈ ${fmt(ahead)}, über y_Max − Abstand = ${fmt(yMax - margin)}`;
    if (yMin !== undefined && ahead <= yMin + margin) return `nächste Stufe voraussichtlich y ≈ ${fmt(ahead)}, unter y_Min + Abstand = ${fmt(yMin + margin)}`;
    return '';
  }

  /** Grenze, Verbindung verloren, Fehler: sofort sicherer Stellwert */
  abort(reason: string) { this.end('abgebrochen', `${reason}. Stellwert sofort auf ${fmt(this.s.uSafe)} (sicher)`); }
  /** Stopp durch den Benutzer */
  stop() { if (this.running) this.end('gestoppt', `Gestoppt nach ${this.points.length} Stufen. Stellwert auf ${fmt(this.s.uSafe)} (sicher)`); }

  private end(state: SweepState, message: string) {
    this.state = state;
    this.message = message;
    this.u = this.s.uSafe;
  }

  /** Anteil erledigt (0 … 1) */
  get progress() {
    if (this.state === 'fertig') return 1;
    const el = this.ts.length ? this.ts[this.ts.length - 1] - this.stepStart : 0;
    return Math.min(1, (this.index + Math.min(1, el / this.wait)) / this.plan.length);
  }
  /** Geschätzte Restzeit in s */
  get remaining() {
    if (!this.running) return 0;
    const el = this.ts.length ? this.ts[this.ts.length - 1] - this.stepStart : 0;
    return Math.max(0, this.wait - el) + (this.plan.length - this.index - 1) * this.wait;
  }
}

const fmt = (v: number) => String(+v.toPrecision(4)).replace('.', ',');

/** Messpunkte einer Richtung, nach u sortiert */
const branch = (pts: SweepPoint[], dir: 'auf' | 'ab') => pts.filter(p => p.dir === dir).sort((a, b) => a.u - b.u);

/** Kennlinie als Stützpunkte für den Block „Kennlinie“ (Lookup): Mittel aus Hin- und Rückweg je u, x streng steigend */
export function lookupOf(pts: SweepPoint[]) {
  const by = new Map<number, number[]>();
  for (const p of pts) by.set(p.u, [...(by.get(p.u) ?? []), p.y]);
  const x = [...by.keys()].sort((a, b) => a - b);
  return { x, y: x.map(u => { const v = by.get(u)!; return v.reduce((a, b) => a + b, 0) / v.length; }) };
}

/** Umkehrkennlinie y → u, wenn y streng monoton in u ist (sonst undefined). x steigend. */
export function inverseOf(pts: SweepPoint[]) {
  const { x, y } = lookupOf(pts);
  if (x.length < 2) return undefined;
  const d = Math.sign(y[1] - y[0]);
  if (!d || y.some((v, i) => i > 0 && Math.sign(v - y[i - 1]) !== d)) return undefined;
  return d > 0 ? { x: y, y: x } : { x: [...y].reverse(), y: [...x].reverse() };
}

/** Messpunkte als CSV (Semikolon, Dezimalpunkt): u;y;Streuung;Wartezeit;Richtung;eingeschwungen */
export function csvOf(pts: SweepPoint[]) {
  return ['u;y;Streuung;Wartezeit_s;Richtung;eingeschwungen', ...pts.map(p => [p.u, +p.y.toPrecision(8), +p.sd.toPrecision(4), +p.wait.toFixed(3), p.dir, p.steady ? 1 : 0].join(';'))].join('\n') + '\n';
}

/** Skript, das die Kennlinie in den Workspace legt und (plot) zeichnet (C#) */
export function scriptOf(pts: SweepPoint[], name = 'kennlinie', plot = true) {
  const arr = (v: number[]) => `new[] { ${v.map(n => { const s = String(+n.toPrecision(8)); return /[.e]/.test(s) ? s : s + '.0'; }).join(', ')} }`;
  const up = branch(pts, 'auf'), down = branch(pts, 'ab');
  return [`// Kennlinie, gemessen mit „Kennlinie messen“`,
    `var ${name}_u = ${arr(up.map(p => p.u))};`, `var ${name}_y = ${arr(up.map(p => p.y))};`,
    ...(down.length ? [`var ${name}_u_ab = ${arr(down.map(p => p.u))};`, `var ${name}_y_ab = ${arr(down.map(p => p.y))};`] : []),
    ...(!plot ? [] : [`Plot(${name}_u, ${name}_y, "Hinweg", "o-");`,
      ...(down.length ? [`Hold(true); Plot(${name}_u_ab, ${name}_y_ab, "Rückweg", "s--"); Hold(false);`] : []),
      `Title("Statische Kennlinie"); XLabel("u"); YLabel("y"); Grid(true);`])].join('\n') + '\n';
}
