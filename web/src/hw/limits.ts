// Grenz-, Warn- und Alarmlinien über laufenden Messwerten: wie lange darüber und darunter, wie oft verletzt, und der
// aktuelle Zustand für Farbe und Ton. Nur Logik; gezeichnet werden die Linien mit ui/draw-tools.ts.

export type LimitRole = 'limit' | 'warn' | 'alarm';
/** channel: Messgröße; under: verletzt, wenn der Wert darunter liegt (sonst darüber) */
export interface LimitLine { channel: number; y: number; role: LimitRole; under?: boolean }
export type AlarmLevel = 0 | 1 | 2;
export const LIMIT_LABEL: Record<LimitRole, string> = { limit: 'Grenze', warn: 'Warnung', alarm: 'Alarm' };

/** So lange bleibt die Anzeige nach dem Ende einer Verletzung stehen: auch ein einzelner Messwert ist zu sehen */
const HOLD_S = 1;
/** Längere Lücken zwischen zwei Messwerten zählen nicht */
const MAX_GAP_S = 1;
/** Abstand der Töne */
const REPEAT_S = { 1: 3, 2: 0.7 } as const;

/** Kennzahlen eines Zeitbereichs; je Messgröße Mittel, Minimum, Maximum, dazu Ladung in As und Energie in J */
export interface RangeStats { values: { mean: number; min: number; max: number }[]; charge: number; energy: number }

export class LimitStats {
  /** Sekunden über und unter der Linie */
  above = 0; below = 0;
  /** Beginne einer Verletzung, die längste in s, der am weitesten entfernte Wert dabei */
  hits = 0; longest = 0; worst?: number;
  violated = false;
  /** seit dem letzten LimitMonitor.settle() verletzt, auch kurz */
  touched = false;
  /** Ende der letzten Verletzung (für HOLD_S) */
  until = -Infinity;
  private start = 0; private t = NaN; private high = false;
  constructor(readonly line: LimitLine) {}
  get total() { return this.above + this.below; }

  /** true: Verletzung beginnt mit diesem Wert */
  push(t: number, v: number): boolean {
    const dt = t - this.t, l = this.line;
    if (dt > 0 && dt <= MAX_GAP_S) { if (this.high) this.above += dt; else this.below += dt; }
    this.high = v > l.y; this.t = t;
    const bad = l.under ? v < l.y : v > l.y, begins = bad && !this.violated;
    if (bad) this.touched = true;
    if (begins) { this.hits++; this.start = t; }
    if (bad || this.violated) { this.longest = Math.max(this.longest, t - this.start); this.until = t; }
    if (bad && (this.worst === undefined || (l.under ? v < this.worst : v > this.worst))) this.worst = v;
    this.violated = bad;
    return begins;
  }
  /** Abschnitt mit count Werten im Abstand dt ab t, kleinster lo und größter hi: ganz auf einer Seite in einem Schritt, sonst Wert für Wert */
  span(t: number, dt: number, count: number, lo: number, hi: number, at: (k: number) => number): boolean {
    const y = this.line.y;
    let begins = false;
    if (lo > y || hi < y) { const v = this.line.under ? lo : hi; begins = this.push(t, v); this.push(t + (count - 1) * dt, v); }
    else for (let k = 0; k < count; k++) if (this.push(t + k * dt, at(k))) begins = true;
    return begins;
  }
  /** Abschnitt ab t mit Länge len, von dem nur Minimum, Maximum und Mittel bekannt sind und der die Linie kreuzt: Zeit
   *  darüber aus der Lage des Mittels geschätzt, höchstens ein Wechsel */
  coarse(t: number, len: number, lo: number, hi: number, mean: number) {
    const above = hi > lo ? len * Math.min(1, Math.max(0, (mean - lo) / (hi - lo))) : 0;
    if (this.high) { this.push(t, hi); this.push(t + above, lo); } else { this.push(t, lo); this.push(t + len - above, hi); }
  }
  /** Bereich endet bei t: Der letzte Wert gilt bis dorthin */
  end(t: number) {
    const dt = t - this.t;
    if (!(dt > 0 && dt <= MAX_GAP_S)) return;
    if (this.high) this.above += dt; else this.below += dt;
    if (this.violated) this.longest = Math.max(this.longest, t - this.start);
  }
}

export class LimitMonitor {
  stats: LimitStats[] = [];
  level: AlarmLevel = 0;
  /** Beginn einer Verletzung einer Warn- oder Alarmlinie */
  onViolation: (s: LimitStats, v: number) => void = () => {};
  /** Ton fällig */
  onBeep: (level: 1 | 2) => void = () => {};
  private beeped = { t: -Infinity, level: 0 };

  /** Neue Linien; history: bisherige Messwerte, über die die Statistik neu gerechnet wird (ohne Ton und Meldung) */
  set(lines: LimitLine[], t: ArrayLike<number> = [], values: ArrayLike<number>[] = []) {
    this.stats = lines.map(l => new LimitStats(l));
    for (const s of this.stats) { const v = values[s.line.channel]; if (v) for (let k = 0; k < t.length; k++) s.push(t[k], v[k]); }
    this.recalculated(t.length ? t[t.length - 1] : undefined);
  }
  /** Statistik aus alten Werten steht: Zustand zur Zeit t, kein Ton dafür */
  recalculated(t?: number) {
    this.level = t === undefined ? 0 : this.levelAt(t);
    this.beeped = { t: -Infinity, level: 0 };
    for (const s of this.stats) s.touched = false;
  }
  push(t: number, values: ArrayLike<number>) {
    for (const s of this.stats) { const v = values[s.line.channel]; if (s.push(t, v) && s.line.role !== 'limit') this.onViolation(s, v); }
    this.settle(t);
  }
  /** Nach neuen Werten bis t: Zustand und Ton */
  settle(t: number) {
    this.level = this.levelAt(t);
    // Ton nur bei laufender Verletzung, beim Wechsel auf Alarm sofort
    const loud = Math.max(0, ...this.stats.map(s => s.touched || s.violated ? rank(s) : 0)) as AlarmLevel;
    for (const s of this.stats) s.touched = false;
    if (loud && (loud > this.beeped.level || t - this.beeped.t >= REPEAT_S[loud] - 1e-9)) { this.beeped = { t, level: loud }; this.onBeep(loud); }
    else if (!loud && t - this.beeped.t >= REPEAT_S[2]) this.beeped.level = 0;
  }
  /** Keine Messwerte mehr: kein Alarmzustand, die Statistik bleibt */
  idle() { this.level = 0; this.beeped = { t: -Infinity, level: 0 }; for (const s of this.stats) { s.violated = false; s.until = -Infinity; } }
  private levelAt(t: number) { return Math.max(0, ...this.stats.map(s => s.violated || t - s.until < HOLD_S ? rank(s) : 0)) as AlarmLevel; }
}
const rank = (s: LimitStats): AlarmLevel => s.line.role === 'alarm' ? 2 : s.line.role === 'warn' ? 1 : 0;
