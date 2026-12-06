// Beispiele aus der Doku (docs/*.md) als Hilfe im Editor. Ein Beispiel ist ein Codeblock ```csharp test, optional gefolgt
// von einem Block ```text mit der erwarteten Ausgabe. test/doc-examples.test.ts führt jedes Beispiel aus und vergleicht die
// Ausgabe: Was in der Hilfe steht, ist geprüft und kann nicht veralten.

export interface DocExample {
  /** Datei unter docs/, etwa script-api.md */
  file: string;
  /** Zeile des Codeblocks (ab 1) */
  line: number;
  /** Überschrift, unter der das Beispiel steht */
  section: string;
  code: string;
  /** Erwartete Ausgabe (Print), undefined: nur fehlerfrei laufen */
  output?: string;
  /** Aufgerufene Funktionen und Methoden (großgeschrieben), für die Hilfe */
  calls: string[];
}

const FENCE = /^```(\S*)(.*)$/;

/** Beispiele einer Markdown-Datei */
export function parseExamples(md: string, file: string): DocExample[] {
  const lines = md.replace(/\r\n?/g, '\n').split('\n'), out: DocExample[] = [];
  let section = '';
  for (let i = 0; i < lines.length; i++) {
    const h = /^#{1,6}\s+(.*)$/.exec(lines[i]);
    if (h) { section = h[1].trim(); continue; }
    const f = FENCE.exec(lines[i]);
    if (!f) continue;
    const body = (from: number) => { const b: string[] = []; let j = from; for (; j < lines.length && !lines[j].startsWith('```'); j++) b.push(lines[j]); return { text: b.join('\n'), end: j }; };
    const block = body(i + 1);
    if (f[1] === 'csharp' && /\btest\b/.test(f[2])) {
      const ex: DocExample = { file, line: i + 1, section, code: block.text, calls: calls(block.text) };
      // Ausgabe: der nächste Block ```text, nur Leerzeilen dazwischen
      let k = block.end + 1;
      while (k < lines.length && lines[k].trim() === '') k++;
      if (k < lines.length && /^```text\s*$/.test(lines[k])) {
        const o = body(k + 1);
        ex.output = o.text;
        i = o.end;
      } else i = block.end;
      out.push(ex);
    } else i = block.end;
  }
  return out;
}

/** Großgeschriebene Aufrufe Name( oder .Name( ohne Kommentare und Zeichenketten */
function calls(code: string): string[] {
  const plain = code.replace(/\/\/.*$/gm, '').replace(/\$?"(?:[^"\\]|\\.)*"/g, '""');
  return [...new Set([...plain.matchAll(/\b([A-Z][A-Za-z0-9_]*)\s*(?:<[^<>()]*>)?\s*\(/g)].map(m => m[1]))];
}

let index: Map<string, DocExample[]> | undefined;
let all: DocExample[] = [];

/** Alle Beispiele der Doku (beim Bauen eingebettet) */
export function docExamples(): DocExample[] {
  if (!index) {
    const files = import.meta.glob('../../../docs/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    all = Object.entries(files).flatMap(([path, md]) => parseExamples(md, path.split('/').pop()!));
    index = new Map();
    for (const ex of all) for (const c of ex.calls) index.set(c, [...index.get(c) ?? [], ex]);
  }
  return all;
}

/** Beispiele, die name aufrufen: die kürzesten zuerst, höchstens max */
export function examplesFor(name: string, max = 2): DocExample[] {
  docExamples();
  return [...index!.get(name) ?? []].sort((a, b) => a.code.length - b.code.length).slice(0, max);
}

/** Beispiele als Markdown für Hover und Vorschläge */
export function examplesMarkdown(name: string, max = 2): string | undefined {
  const ex = examplesFor(name, max);
  if (!ex.length) return undefined;
  return ex.map(e => `**Beispiel** (${e.file}, ${e.section}, geprüft)\n\n\`\`\`csharp\n${e.code}\n\`\`\`` +
    (e.output ? `\n\nAusgabe:\n\n\`\`\`text\n${e.output}\n\`\`\`` : '')).join('\n\n');
}
