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

export class LimitStats {
  /** Sekunden über und unter der Linie */
  above = 0; below = 0;
  /** Beginne einer Verletzung, die längste in s, der am weitesten entfernte Wert dabei */
  hits = 0; longest = 0; worst?: number;
  violated = false;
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
    if (begins) { this.hits++; this.start = t; }
    if (bad || this.violated) { this.longest = Math.max(this.longest, t - this.start); this.until = t; }
    if (bad && (this.worst === undefined || (l.under ? v < this.worst : v > this.worst))) this.worst = v;
    this.violated = bad;
    return begins;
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
    this.level = t.length ? this.levelAt(t[t.length - 1]) : 0;
    this.beeped = { t: -Infinity, level: 0 };
  }
  push(t: number, values: ArrayLike<number>) {
    for (const s of this.stats) { const v = values[s.line.channel]; if (s.push(t, v) && s.line.role !== 'limit') this.onViolation(s, v); }
    this.level = this.levelAt(t);
    // Ton nur bei laufender Verletzung, beim Wechsel auf Alarm sofort
    const loud = Math.max(0, ...this.stats.map(s => s.violated ? rank(s) : 0)) as AlarmLevel;
    if (loud && (loud > this.beeped.level || t - this.beeped.t >= REPEAT_S[loud] - 1e-9)) { this.beeped = { t, level: loud }; this.onBeep(loud); }
    else if (!loud && t - this.beeped.t >= REPEAT_S[2]) this.beeped.level = 0;
  }
  /** Keine Messwerte mehr: kein Alarmzustand, die Statistik bleibt */
  idle() { this.level = 0; this.beeped = { t: -Infinity, level: 0 }; for (const s of this.stats) { s.violated = false; s.until = -Infinity; } }
  private levelAt(t: number) { return Math.max(0, ...this.stats.map(s => s.violated || t - s.until < HOLD_S ? rank(s) : 0)) as AlarmLevel; }
}
const rank = (s: LimitStats): AlarmLevel => s.line.role === 'alarm' ? 2 : s.line.role === 'warn' ? 1 : 0;
