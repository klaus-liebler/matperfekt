// Rechnen aus dem Schaltplan: Skript wie bei Netzlisten (circuit/script.ts), Sonden und Arbeitspunkt; ohne DOM, testbar.
import { CIRCUIT_VAR } from '../circuit/script';

/** Skript, das nur die Sonden-Signale zeichnet (Ergebnis schaltung liegt schon im Workspace) */
export function probeScript(signals: string[]): string {
  return `Plot(${CIRCUIT_VAR}${signals.map(s => `, ${JSON.stringify(s)}`).join('')});`;
}

/** Knotenspannungen aus der Ausgabe von Print(schaltung): „op: V(out) = 0.5, V(in) = 1, I(V1) = -0.0005“ */
export function opValues(printed: string): Map<string, number> | undefined {
  const m = /(?:^|\n)\s*op: (.*)/.exec(printed);
  if (!m) return;
  const out = new Map<string, number>();
  for (const [, name, v] of m[1].matchAll(/V\(([^)]+)\) = ([^,]+)/g)) out.set(name.toLowerCase(), Number(v));
  return out;
}

/** Bauteil zu „Zeile n“ einer Fehlermeldung, über die Zeilen der Netzliste */
export function partLines(message: string, lineOf: Map<number, { name: string }>): string[] {
  return [...message.matchAll(/Zeile (\d+)/g)].flatMap(m => lineOf.get(Number(m[1]))?.name ?? []);
}
