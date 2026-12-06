// Baut eine Tutorial-Datei aus einem Ordner: tutorial.json (Titel, Kapitel, Versuche mit id, title, tasks),
// je Versuch <id>.html (Erklärtext) und <id>.cs (C#-Skript). Ergebnis: eine JSON-Datei (Format: docs/tutorial.md).
//   node scripts/tutorial.mjs tutorials/regelungstechnik public/tutorials/regelungstechnik.json
// --partial: Versuche ohne Skript weglassen (beim Portieren)
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

const args = process.argv.slice(2), partial = args.includes('--partial');
const [dir, out] = args.filter(a => a !== '--partial');
if (!dir || !out) { console.error('Aufruf: node scripts/tutorial.mjs <ordner> <ausgabe.json>'); process.exit(2); }
const toc = JSON.parse(readFileSync(join(dir, 'tutorial.json'), 'utf8'));
const missing = [];
const read = (name) => { const p = join(dir, name); if (!existsSync(p)) { missing.push(name); return ''; } return readFileSync(p, 'utf8'); };
const tutorial = {
  format: 'matperfekt-tutorial', version: 1, title: toc.title, description: toc.description,
  chapters: toc.chapters.map(c => ({ title: c.title, experiments: c.experiments.filter(x => !partial || existsSync(join(dir, `${x.id}.cs`))).map(x => ({ id: x.id, title: x.title, text: read(`${x.id}.html`).trim(), tasks: x.tasks ?? [], script: read(`${x.id}.cs`) })) })),
};
tutorial.chapters = tutorial.chapters.filter(c => c.experiments.length);
if (missing.length) { console.error(`Fehlt: ${missing.join(', ')}`); process.exit(1); }
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(tutorial));
console.log(`${out}: ${tutorial.chapters.length} Kapitel, ${tutorial.chapters.reduce((n, c) => n + c.experiments.length, 0)} Versuche`);
