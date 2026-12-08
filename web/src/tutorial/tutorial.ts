// Tutorial-Datei: Kapitel mit Versuchen, je Versuch Erklärtext (HTML, Formeln schon als MathML, Aufgaben als <ol class="aufgaben">) und ein
// C#-Skript, das den Versuch aufbaut (Ui.cs: Slider, Interact, Live, Scene …). Eine Datei, z. B. tutorials/regelungstechnik.json,
// gebaut aus einem Ordner mit scripts/tutorial.mjs. Format: docs/tutorial.md.

export interface TutorialExperiment {
  id: string;
  title: string;
  /** HTML (vertrauenswürdig: Tutorials liegen auf demselben Server wie MatPerfekt) */
  text: string;
  /** Veraltet: Aufgaben „Ausprobieren“ stehen heute als <ol class="aufgaben"> im Text. Nur noch für ältere Dateien. */
  tasks: string[];
  /** C#-Skript des Versuchs */
  script: string;
  /** Das Skript vorübersetzt (Assembly als Base64, scripts/tutorial.mjs), passend zur Skript-API api der Datei */
  compiled?: string;
}
export interface TutorialChapter { title: string; experiments: TutorialExperiment[] }
export interface Tutorial { format: 'matperfekt-tutorial'; version: 1; title: string; description?: string; chapters: TutorialChapter[];
  /** Kennung der Skript-API, gegen die compiled übersetzt ist; passt sie nicht, wird der Quelltext übersetzt */
  api?: string }

const aufgabenListe = /<ol\s[^>]*class\s*=\s*"(?:[^"]*\s)?aufgaben(?:\s[^"]*)?"[^>]*>[\s\S]*?<\/ol>/i;

/**
 * Text einer Seite mit den Aufgaben: Die Liste <ol class="aufgaben"> im Erklärtext bekommt die Überschrift „Ausprobieren“
 * und den Rahmen .tut-tasks. Altform: Aufgaben im Feld tasks werden angehängt, wenn der Text keine solche Liste hat;
 * hat er beide, gilt der Text (Warnung in der Konsole).
 */
export function pageHtml(x: Pick<TutorialExperiment, 'id' | 'text'> & { tasks?: string[] }): string {
  const box = (ol: string) => `<div class="tut-tasks"><h2>Ausprobieren</h2>${ol}</div>`;
  const tasks = x.tasks ?? [];
  if (aufgabenListe.test(x.text)) {
    if (tasks.length) console.warn(`Tutorial-Seite ${x.id}: Aufgaben im HTML und in "tasks", es gilt das HTML`);
    return x.text.replace(aufgabenListe, box);
  }
  return tasks.length ? `${x.text}${box(`<ol class="aufgaben">${tasks.map(a => `<li>${a}</li>`).join('')}</ol>`)}` : x.text;
}

/** Wie oft eine Seite die Liste <ol class="aufgaben"> enthält (scripts/tutorial.mjs erlaubt höchstens eine) */
export const countAufgaben = (html: string) => html.match(new RegExp(aufgabenListe.source, 'gi'))?.length ?? 0;

/** Prüft eine Tutorial-Datei und nennt den ersten Fehler mit Ort */
export function parseTutorial(json: string): Tutorial {
  let t: any;
  try { t = JSON.parse(json); } catch (e) { throw new Error(`Tutorial ist kein gültiges JSON: ${(e as Error).message}`); }
  if (t?.format !== 'matperfekt-tutorial') throw new Error('Keine Tutorial-Datei (format: "matperfekt-tutorial" fehlt)');
  if (t.version !== 1) throw new Error(`Tutorial-Version ${t.version} wird nicht unterstützt`);
  if (typeof t.title !== 'string') throw new Error('Tutorial: "title" fehlt');
  if (!Array.isArray(t.chapters) || !t.chapters.length) throw new Error('Tutorial: keine Kapitel');
  const ids = new Set<string>();
  t.chapters.forEach((c: any, i: number) => {
    if (typeof c?.title !== 'string') throw new Error(`Kapitel ${i + 1}: "title" fehlt`);
    if (!Array.isArray(c.experiments) || !c.experiments.length) throw new Error(`Kapitel ${c.title}: keine Versuche`);
    c.experiments.forEach((x: any, j: number) => {
      const where = `Kapitel ${c.title}, Versuch ${j + 1}`;
      for (const k of ['id', 'title', 'text', 'script']) if (typeof x?.[k] !== 'string') throw new Error(`${where}: "${k}" fehlt`);
      if (!/^[a-z0-9][a-z0-9-]*$/i.test(x.id)) throw new Error(`${where}: id "${x.id}" darf nur Buchstaben, Ziffern und - enthalten`);
      if (ids.has(x.id)) throw new Error(`${where}: id "${x.id}" gibt es zweimal`);
      ids.add(x.id);
      x.tasks ??= [];
      if (!Array.isArray(x.tasks) || x.tasks.some((a: unknown) => typeof a !== 'string')) throw new Error(`${where}: "tasks" muss eine Liste von Texten sein`);
    });
  });
  return t as Tutorial;
}

/**
 * Pfad aus ?openAndShow=… als URL. Nur Dateien vom selben Server (relativ zur App oder mit gleichem Ursprung):
 * Die Texte sind HTML und die Skripte laufen, das darf keine fremde Seite unterschieben.
 */
export function tutorialUrl(path: string, base = document.baseURI): URL {
  const url = new URL(path, base);
  if (url.origin !== new URL(base).origin) throw new Error(`Tutorials nur vom selben Server: ${path}`);
  return url;
}

export async function loadTutorial(path: string): Promise<Tutorial> {
  const url = tutorialUrl(path);
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Tutorial ${path} nicht gefunden (${r.status})`);
  return parseTutorial(await r.text());
}

export const allExperiments = (t: Tutorial) => t.chapters.flatMap(c => c.experiments);
