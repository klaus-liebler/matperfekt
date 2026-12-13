// Die Beispiele aus examples/ (Modelle, Skripte, C#-Blöcke, Schaltpläne) als Texte im Bild der App: für den schreibgeschützten
// Beispielordner und zum Kopieren in einen Arbeitsordner (Startfenster, project.ts). Wird erst bei Bedarf geladen.
const raw = import.meta.glob(['../../../examples/**/*.{json,cs,md,eds,dcf,mpsch,asc}', '!../../../examples/html/**'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

/** Pfad im Beispielordner („modelle/pid-regelkreis.mpm.json“) → Text */
export const EXAMPLE_FILES: [string, string][] = Object.entries(raw).map(([k, text]) => [k.replace(/^(\.\.\/)+examples\//, ''), text]);
