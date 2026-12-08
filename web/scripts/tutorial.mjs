// Baut eine Tutorial-Datei aus einem Ordner: tutorial.json (Titel, Kapitel, Versuche mit id und title),
// je Versuch <id>.html (Erklärtext, Aufgaben „Ausprobieren“ als <ol class="aufgaben">) und <id>.cs (C#-Skript).
// "tasks" im Manifest ist die veraltete Form der Aufgaben und wird noch mitgenommen. Ergebnis: eine JSON-Datei (Format: docs/tutorial.md).
//   node scripts/tutorial.mjs tutorials/regelungstechnik public/tutorials/regelungstechnik.json
// --partial: Versuche ohne Skript weglassen (beim Portieren)
// Die Skripte werden dabei vorübersetzt (dotnet/MatPerfekt.Tool, braucht das .NET-SDK): Die Web-App führt die Assembly
// direkt aus, ohne Roslyn im Browser. Passt die Skript-API nicht mehr (neu gebaut, nicht neu gebündelt), übersetzt die
// App den Quelltext. --source-only: nicht vorübersetzen.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';

const args = process.argv.slice(2), partial = args.includes('--partial'), sourceOnly = args.includes('--source-only');
const [dir, out] = args.filter(a => !a.startsWith('--'));
if (!dir || !out) { console.error('Aufruf: node scripts/tutorial.mjs <ordner> <ausgabe.json>'); process.exit(2); }
const toc = JSON.parse(readFileSync(join(dir, 'tutorial.json'), 'utf8'));
const missing = [];
const read = (name) => { const p = join(dir, name); if (!existsSync(p)) { missing.push(name); return ''; } return readFileSync(p, 'utf8').replace(/\r\n/g, '\n'); }; // Zeilenenden neutral (Windows-Checkout CRLF, CI LF)
const tutorial = {
  format: 'matperfekt-tutorial', version: 1, title: toc.title, description: toc.description,
  chapters: toc.chapters.map(c => ({ title: c.title, experiments: c.experiments.filter(x => !partial || existsSync(join(dir, `${x.id}.cs`))).map(x => ({ id: x.id, title: x.title, text: read(`${x.id}.html`).trim(), tasks: x.tasks ?? [], script: read(`${x.id}.cs`) })) })),
};
tutorial.chapters = tutorial.chapters.filter(c => c.experiments.length);
if (missing.length) { console.error(`Fehlt: ${missing.join(', ')}`); process.exit(1); }
const aufgaben = /<ol\s[^>]*class\s*=\s*"(?:[^"]*\s)?aufgaben(?:\s[^"]*)?"[^>]*>/gi; // wie countAufgaben in src/tutorial/tutorial.ts
const doppelt = tutorial.chapters.flatMap(c => c.experiments).filter(x => (x.text.match(aufgaben)?.length ?? 0) > 1).map(x => `${x.id}.html`);
if (doppelt.length) { console.error(`Mehr als eine Liste <ol class="aufgaben">: ${doppelt.join(', ')}`); process.exit(1); }
if (!sourceOnly) {
  const experiments = tutorial.chapters.flatMap(c => c.experiments);
  const tool = resolve(import.meta.dirname, '../../dotnet/MatPerfekt.Tool');
  let result;
  try {
    result = JSON.parse(execFileSync('dotnet', ['run', '--project', tool, '-c', 'Release', '--', 'precompile'],
      { input: JSON.stringify(Object.fromEntries(experiments.map(x => [x.id, x.script]))), maxBuffer: 1 << 30, stdio: ['pipe', 'pipe', 'inherit'] }).toString());
  } catch (e) {
    const r = e.stdout?.length ? JSON.parse(e.stdout.toString()) : null;
    console.error(r ? Object.entries(r.errors).map(([id, m]) => `${id}.cs: ${m}`).join(String.fromCharCode(10)) : `Vorübersetzen ging nicht: ${e.message}`);
    process.exit(1);
  }
  tutorial.api = result.api;
  for (const x of experiments) x.compiled = result.images[x.id];
}
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(tutorial));
console.log(`${out}: ${tutorial.chapters.length} Kapitel, ${tutorial.chapters.reduce((n, c) => n + c.experiments.length, 0)} Versuche${tutorial.api ? ', vorübersetzt' : ''}`);
