// Ruhige Messwerte: Die Einheit wechselt mit Hysterese, Stellenzahl und Lage des Kommas bleiben immer gleich.
const PREFIX = ['n', 'µ', 'm', '', 'k', 'M'], ONE = 3;
/** Kleinste Vorsilbe je Einheit: 0,1 mV löst das Gerät nicht auf */
const LOWEST: Record<string, number> = { V: 2, Hz: ONE, s: 0 };
/** Zurück zur kleineren Einheit erst unter diesem Wert, hinauf ab 1000: 1 kHz bleibt also bis 800 Hz „0,800 kHz“ */
const DOWN = 0.8;
const FIGURE_SPACE = '\u2007'; // so breit wie eine Ziffer

/** Feste Nachkommastellen, vorn auf ints Stellen (und eine fürs Vorzeichen) aufgefüllt */
export function fixed(v: number, digits: number, ints = 3, signed = false): string {
  const a = Math.abs(v).toFixed(digits), minus = v < 0 && Number(a) !== 0;
  return ((minus ? '−' : '') + a.replace('.', ',')).padStart(ints + (digits ? digits + 1 : 0) + (signed ? 1 : 0), FIGURE_SPACE);
}

/** Merkt sich je Anzeige (key) die Einheit */
export class Readout {
  private at = new Map<string, number>();
  show(key: string, v: number, unit: 'V' | 'Hz' | 's', { digits = 2, signed = false } = {}): string {
    const a = Math.abs(v), low = LOWEST[unit], scaled = (k: number) => a / 10 ** (3 * (k - ONE)), full = (k: number) => Number(scaled(k).toFixed(digits)) >= 1000;
    let k = this.at.get(key);
    k ??= low;
    while (k < PREFIX.length - 1 && full(k)) k++;
    while (a && k > low && scaled(k) < DOWN) k--;
    this.at.set(key, k);
    return `${fixed(v / 10 ** (3 * (k - ONE)), digits, 3, signed)} ${PREFIX[k]}${unit}`;
  }
}
