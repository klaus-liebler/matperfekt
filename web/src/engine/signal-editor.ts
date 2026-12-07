// Signalverlauf (Signal Editor): Punkte (Zeit, Wert), dazwischen linear oder als Treppe, nach dem letzten Punkt halten,
// wiederholen oder 0. Gerechnet wird als Wiederholte Folge; dieselbe Umrechnung steht in Library.cs (SignalEditor.Expand).

/** Was nach dem letzten Punkt kommt */
export const END = { hold: 0, repeat: 1, zero: 2 } as const;
/** Periode, wenn nicht wiederholt wird: lang genug für jeden Lauf, als float genau darstellbar */
export const NEVER = 1e9;

/** Fehler in den Punkten oder undefined */
export function signalProblem(t: number[], y: number[], end: number): string | undefined {
  if (t.length !== y.length || !t.length) return 'Zeiten und Werte: gleich viele, mindestens ein Punkt';
  if (t[0] < 0) return 'Zeiten: nicht negativ';
  if (t.some((v, i) => i > 0 && v < t[i - 1])) return 'Zeiten: dürfen nicht fallen';
  if (end === END.repeat && !(t[t.length - 1] > 0)) return 'Zeiten: zum Wiederholen muss die letzte Zeit (Periode) größer als 0 sein';
  return undefined;
}

/** Stützpunkte der Wiederholten Folge (Zeiten, Werte) */
export function expandSignal(t: number[], y: number[], stairs: boolean, end: number): { t: number[]; y: number[] } {
  const problem = signalProblem(t, y, end);
  if (problem) throw new Error(problem);
  const T: number[] = [], Y: number[] = [], add = (a: number, b: number) => { T.push(a); Y.push(b); };
  if (t[0] > 0) add(0, y[0]);
  t.forEach((ti, i) => { if (stairs && i > 0) add(ti, y[i - 1]); add(ti, y[i]); });
  if (end === END.zero) add(t[t.length - 1], 0);
  if (end !== END.repeat) add(Math.max(NEVER, t[t.length - 1] + 1), end === END.zero ? 0 : Y[Y.length - 1]);
  return { t: T, y: Y };
}

/** Wert zur Zeit s (wie RepeatingSequence.At): bei doppelten Zeiten gilt der spätere Wert */
export function signalAt(T: number[], Y: number[], s: number): number {
  const p = T[T.length - 1];
  let r = s - p * Math.floor(s / p);
  if (r >= p) r = 0;
  let k = 0;
  while (k + 2 < T.length && T[k + 1] <= r) k++;
  const dt = T[k + 1] - T[k];
  return dt > 0 ? Y[k] + (Y[k + 1] - Y[k]) * (r - T[k]) / dt : Y[k + 1];
}

/** Linienzug zum Zeichnen: bis 20 % hinter den letzten Punkt, beim Wiederholen zwei Perioden */
export function signalPolyline(t: number[], y: number[], stairs: boolean, end: number): { x: number[]; y: number[] } {
  const s = expandSignal(t, y, stairs, end), last = t[t.length - 1];
  if (end === END.repeat) return { x: [...s.t, ...s.t.map(v => v + last)], y: [...s.y, ...s.y] };
  const tail = last + Math.max(last * 0.2, 0.5), n = s.t.length - 1;
  return { x: [...s.t.slice(0, n), tail], y: [...s.y.slice(0, n), s.y[n]] };
}
