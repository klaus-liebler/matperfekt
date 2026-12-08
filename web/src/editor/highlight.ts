// Syntax-Einfärbung außerhalb des Editors (Bericht, Druck/PDF, Live-Ansicht, Lernpfad): Monacos eigener Tokenizer, Farben
// des hellen Editor-Themas „vs“ als Inline-Stil, damit ein exportierter Bericht ohne fremde Dateien auskommt.
import { loadMonaco, monacoNow } from './monaco';

/** Ein Token wie monaco.editor.tokenize es liefert: Startspalte in der Zeile und Typ, etwa „keyword.cs“ */
export interface CodeToken { offset: number; type: string }

/** Farben des hellen Themas, nach dem ersten Teil des Tokentyps */
export const CODE_COLORS: Record<string, string> = {
  keyword: '#0000ff', comment: '#008000', string: '#a31515', number: '#098658', type: '#267f99',
  annotation: '#795e26', regexp: '#811f3f', 'meta': '#795e26',
};

const esc = (s: string) => s.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
const colorOf = (type: string) => CODE_COLORS[type.split('.')[0]];

/** HTML mit farbigen Spans; lines: Token je Zeile (monaco.editor.tokenize) */
export function highlightTokens(code: string, lines: CodeToken[][]): string {
  return code.split(/\r?\n/).map((line, i) => {
    const t = lines[i] ?? [];
    if (!t.length) return esc(line);
    // Nachbarn gleicher Farbe zusammenfassen (Anführungszeichen und Inhalt eines Textes sind eigene Token)
    // Leerraum nur dann farbig, wenn er zwischen zwei Stücken derselben Farbe steht (etwa im Text "a b")
    const parts: { text: string; color?: string }[] = t.map((k, j) => ({ text: line.slice(k.offset, t[j + 1]?.offset ?? line.length), color: colorOf(k.type) }));
    parts.forEach((p, j) => { if (!p.text.trim()) p.color = parts[j - 1]?.color === parts[j + 1]?.color ? parts[j - 1]?.color : undefined; });
    const runs: { color?: string; text: string }[] = [{ text: line.slice(0, t[0].offset) }];
    for (const p of parts) {
      if (p.color === runs[runs.length - 1].color) runs[runs.length - 1].text += p.text; else runs.push(p);
    }
    return runs.map(r => (r.color ? `<span style="color:${r.color}">${esc(r.text)}</span>` : esc(r.text))).join('');
  }).join('\n');
}

let ready = false, preparing: Promise<void> | undefined;

/** Lädt Monaco und dessen C#-Tokenizer (Sprachen kommen erst bei Bedarf; colorize wartet darauf) */
export function prepareCs(): Promise<void> {
  return preparing ??= loadMonaco().then(m => m.editor.colorize('var x = 1;', 'csharp', {})).then(() => { ready = true; },
    e => { preparing = undefined; throw e; });
}

/** C#-Code als HTML, eingefärbt sobald Monaco und der Tokenizer bereitstehen (prepareCs), sonst nur maskiert */
export function highlightCs(code: string): string {
  const m = monacoNow();
  return m && ready ? highlightTokens(code, m.editor.tokenize(code, 'csharp')) : esc(code);
}
