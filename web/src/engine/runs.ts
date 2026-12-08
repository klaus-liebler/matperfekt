// Simulation Data Inspector light: Jeder Lauf eines Modells legt seine Signale (Scope-Kanäle, To Workspace) hier ab.
// Der Daten-Inspektor (workspaces/data-inspector.ts) überlagert Läufe, vergleicht zwei mit Toleranz und exportiert CSV.
// Zu jedem Lauf merkt sich das Archiv die Blockparameter; die Beschriftung nennt, was sich zum vorigen Lauf desselben
// Modells geändert hat ("Regler.Kp 2 → 4"), damit man Läufe einer Parameterstudie auseinanderhält.

export interface RunSignal { name: string; t: number[]; y: number[] }
export interface Run {
  id: number;
  model: string;
  at: Date;
  /** "Lauf 3 · tank" */
  label: string;
  /** Geänderte Parameter zum vorigen Lauf desselben Modells, z. B. ["Regler.Kp 2 → 4"] */
  changes: string[];
  params: Record<string, number>;
  signals: RunSignal[];
}

/** So viele Läufe bleiben im Speicher (die ältesten fallen weg) */
export const MAX_RUNS = 20;

const listeners = new Set<() => void>();
let next = 1;

export const runs = {
  list: [] as Run[],
  /** Legt einen Lauf ab; params: Blockparameter als "Block.Parameter" → Wert */
  add(model: string, signals: RunSignal[], params: Record<string, number> = {}, coalesceMs = 0): Run {
    // Rasch hintereinander (Parameter am Regler gezogen): der letzte Lauf wird ersetzt statt neu abgelegt
    const last = runs.list.at(-1);
    if (last && last.model === model && coalesceMs > 0 && Date.now() - last.at.getTime() < coalesceMs) {
      runs.list.pop();
      const before = [...runs.list].reverse().find(r => r.model === model);
      const run: Run = { ...last, at: new Date(), changes: before ? paramChanges(before.params, params) : [], params, signals };
      runs.list.push(run);
      runs.changed();
      return run;
    }
    const prev = [...runs.list].reverse().find(r => r.model === model);
    const run: Run = { id: next, model, at: new Date(), label: `Lauf ${next} · ${model}`, changes: prev ? paramChanges(prev.params, params) : [], params, signals };
    next++;
    runs.list.push(run);
    if (runs.list.length > MAX_RUNS) runs.list.splice(0, runs.list.length - MAX_RUNS);
    runs.changed();
    return run;
  },
  remove(id: number) { runs.list = runs.list.filter(r => r.id !== id); runs.changed(); },
  clear() { runs.list = []; runs.changed(); },
  subscribe(f: () => void) { listeners.add(f); return () => listeners.delete(f); },
  changed() { for (const f of listeners) f(); },
  /** Nur für Tests: Zähler zurücksetzen */
  reset() { runs.list = []; next = 1; },
};

const fmt = (v: number) => (Number.isFinite(v) ? String(+v.toPrecision(6)) : String(v));

/** Geänderte, neue und entfallene Parameter, sortiert */
export function paramChanges(before: Record<string, number>, after: Record<string, number>): string[] {
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort();
  const out: string[] = [];
  for (const k of keys) {
    const a = before[k], b = after[k];
    if (a === b || (Number.isNaN(a) && Number.isNaN(b))) continue;
    out.push(a === undefined ? `${k} neu ${fmt(b)}` : b === undefined ? `${k} entfallen` : `${k} ${fmt(a)} → ${fmt(b)}`);
  }
  return out;
}

/** Linear interpoliert y(t) an der Stelle x; außerhalb: NaN */
export function interpolate(t: ArrayLike<number>, y: ArrayLike<number>, x: number): number {
  const n = t.length;
  if (!n || x < t[0] - 1e-12 || x > t[n - 1] + 1e-12) return NaN;
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (t[mid] <= x) lo = mid; else hi = mid; }
  if (t[hi] === t[lo]) return y[lo];
  const f = (x - t[lo]) / (t[hi] - t[lo]);
  return y[lo] + Math.max(0, Math.min(1, f)) * (y[hi] - y[lo]);
}

export interface Comparison {
  /** Zeitpunkte des Basislaufs, an denen beide Signale Werte haben */
  t: number[];
  /** Vergleich − Basis */
  diff: number[];
  /** erlaubte Abweichung je Zeitpunkt: max(abs, rel·|Basis|) */
  tol: number[];
  maxDiff: number;
  maxAt: number;
  /** Zeitpunkte außerhalb der Toleranz */
  outside: number;
  ok: boolean;
}

/** Vergleicht zwei Signale wie der Simulation Data Inspector: Vergleich auf das Zeitraster der Basis interpoliert */
export function compare(base: RunSignal, other: RunSignal, absTol = 0, relTol = 0): Comparison {
  const t: number[] = [], diff: number[] = [], tol: number[] = [];
  let maxDiff = 0, maxAt = NaN, outside = 0;
  for (let i = 0; i < base.t.length; i++) {
    const v = interpolate(other.t, other.y, base.t[i]);
    if (Number.isNaN(v)) continue;
    const d = v - base.y[i], allowed = Math.max(absTol, relTol * Math.abs(base.y[i]));
    t.push(base.t[i]); diff.push(d); tol.push(allowed);
    if (Math.abs(d) > maxDiff || Number.isNaN(maxAt)) { maxDiff = Math.abs(d); maxAt = base.t[i]; }
    if (Math.abs(d) > allowed) outside++;
  }
  return { t, diff, tol, maxDiff, maxAt, outside, ok: t.length > 0 && outside === 0 };
}

const csvNum = (v: number) => (Number.isFinite(v) ? String(v) : '');
const csvText = (s: string) => (/[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);

/**
 * CSV mit Semikolon: Haben alle gewählten Signale dasselbe Zeitraster, eine Spalte t und je Signal eine Spalte
 * "Lauf 3 · tank: Scope: h"; sonst lange Form mit den Spalten Lauf; Signal; t; Wert.
 */
export function runsCsv(list: Run[], names: string[]): string {
  const cols = list.flatMap(r => r.signals.filter(s => names.includes(s.name)).map(s => ({ run: r, s })));
  if (!cols.length) return '';
  const t0 = cols[0].s.t, same = cols.every(c => c.s.t.length === t0.length && c.s.t.every((v, i) => Math.abs(v - t0[i]) <= 1e-12 * Math.max(1, Math.abs(v))));
  const rows: string[] = [];
  if (same) {
    rows.push(['t', ...cols.map(c => csvText(`${c.run.label}: ${c.s.name}`))].join(';'));
    for (let i = 0; i < t0.length; i++) rows.push([csvNum(t0[i]), ...cols.map(c => csvNum(c.s.y[i]))].join(';'));
  } else {
    rows.push('Lauf;Signal;t;Wert');
    for (const c of cols) for (let i = 0; i < c.s.t.length; i++) rows.push([csvText(c.run.label), csvText(c.s.name), csvNum(c.s.t[i]), csvNum(c.s.y[i])].join(';'));
  }
  return rows.join('\n') + '\n';
}
