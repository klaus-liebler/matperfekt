// Skript zu einer Netzliste (Ansicht „Schaltung“, workspaces/circuit-app.ts) und Fehlerzeilen aus der Meldung; ohne DOM, damit testbar.

/** Name der Workspace-Variable mit dem Ergebnis */
export const CIRCUIT_VAR = 'schaltung';
export type SpiceDialect = 'LTspice' | 'PSpice' | 'Spice3';

/** Das Skript, das eine Netzliste rechnet und zeichnet. text als C#-Rohtext („"""…"""“, so lang wie nötig). */
export function circuitScript(text: string, file: string | undefined, dialect: SpiceDialect = 'LTspice'): string {
  const quotes = '"'.repeat(Math.max(3, ...[...text.matchAll(/"+/g)].map(m => m[0].length + 1)));
  const body = text.replace(/\r\n?/g, '\n').replace(/\n+$/, '');
  return [
    `var ${CIRCUIT_VAR} = Spice(`,
    quotes, body, quotes,
    `, ${JSON.stringify(dialect)}${file ? `, ${JSON.stringify(file)}` : ''});`,
    `Print(${CIRCUIT_VAR});`,
    `if (${CIRCUIT_VAR}.Analyses.Any(a => a.Kind != "op")) Plot(${CIRCUIT_VAR});`,
  ].join('\n');
}

/** Zeilen der Netzliste aus einer Fehlermeldung von Spice(...): „Zeile 5: …“ */
export function circuitErrors(message: string): { line: number; message: string }[] {
  return [...message.matchAll(/Zeile (\d+): (.*)/g)].map(m => ({ line: Number(m[1]), message: m[2].trim() }));
}
