// Kommentare im LaTeX-Editor (todonotes, src/paper/todo.ts): Rundlauf zeichengenau mit \todo, Optionen (Autor, Datum, erledigt,
// inline), Paket in der Präambel (disable), Endfassung ohne Kommentare.
import { describe, expect, it } from 'vitest';
import { parse, serialize } from '../src/paper/latex-io';
import { schema, type PmNode } from '../src/paper/schema';
import { ensureTodoPackage, findTodos, setTodoDisabled, splitOptions, stripTodos, todoInfo, todoPackage, withInfo } from '../src/paper/todo';

const roundtrip = (tex: string) => expect(serialize(parse(tex)).tex).toBe(tex);
const todos = (d: PmNode): PmNode[] => { const out: PmNode[] = []; const walk = (n: PmNode) => { if (n.type === 'todo') out.push(n); n.content?.forEach(walk); }; walk(d); return out; };

const PAPER = String.raw`\documentclass[]{article}
\usepackage{aale}
\usepackage[textsize=tiny]{todonotes}% Kommentare
\begin{document}
\maketitle

\section{Einleitung}

Ein Satz\todo[author={Klaus, 17.12.2026}]{Quelle fehlt: \cite{x} und $a_1$} mit Kommentar\todo{ohne Optionen} und
weiter\todo[author=Claude,color=green!20]{erledigt {mit} Gruppe}.

\todo[inline,author={Klaus}]{Abschnitt kürzen}

\textbf{Fett\todo[size=\small]{im Fett}} Ende.

\begin{itemize}
\item Punkt\todo{im Punkt}
\end{itemize}

\end{document}
`;

describe('Rundlauf mit \\todo', () => {
  it('zeichengenau', () => roundtrip(PAPER));
  it('Kommentare werden Knoten, nicht LaTeX-Blöcke', () => {
    const d = parse(PAPER);
    expect(() => schema.nodeFromJSON(d).check()).not.toThrow();
    const t = todos(d);
    expect(t.map(n => n.attrs!.text)).toEqual(['Quelle fehlt: \\cite{x} und $a_1$', 'ohne Optionen', 'erledigt {mit} Gruppe', 'Abschnitt kürzen', 'im Fett', 'im Punkt']);
    expect(t[1].attrs!.opts).toBeNull();
    expect(d.content!.filter(n => n.type === 'raw').every(n => !String(n.attrs!.text).includes('\\todo'))).toBe(true);
  });
  it('geänderter Kommentar wird kanonisch geschrieben, der Rest bleibt', () => {
    const d = parse(PAPER);
    const t = todos(d)[0];
    t.attrs = { ...t.attrs, opts: withInfo(t.attrs!.opts, { done: true }) };
    const out = serialize(d).tex;
    expect(out).toContain(String.raw`Ein Satz\todo[author={Klaus, 17.12.2026},color=green!20]{Quelle fehlt: \cite{x} und $a_1$} mit Kommentar\todo{ohne Optionen}`);
    // nur dieser Absatz ist neu geschrieben (kanonisch: eine Zeile), alle anderen Blöcke zeichengenau
    expect(out.replace('author={Klaus, 17.12.2026},color=green!20', 'author={Klaus, 17.12.2026}').replace(' und weiter', ' und\nweiter')).toBe(PAPER);
  });
  it('Kommentar allein in einer Zeile nach einem Absatz gehört zum Absatz', () => roundtrip('Text\n\\todo{x}\n\nWeiter\n'));
});

describe('Optionen', () => {
  it('trennen an Kommas der obersten Ebene', () => expect(splitOptions('author={A, B},inline, color=red')).toEqual(['author={A, B}', 'inline', 'color=red']));
  it('Autor, Datum, erledigt, inline', () => {
    expect(todoInfo('author={Klaus, 17.12.2026},color=green!20')).toEqual({ author: 'Klaus', date: '17.12.2026', done: true, inline: false });
    expect(todoInfo('inline,author=Claude')).toEqual({ author: 'Claude', date: '', done: false, inline: true });
    expect(todoInfo(null)).toEqual({ author: '', date: '', done: false, inline: false });
    expect(todoInfo('color=red').done).toBe(false);
  });
  it('ändern, ohne Fremdes anzufassen', () => {
    expect(withInfo(null, { author: 'Klaus', date: '01.02.2027' })).toBe('author={Klaus, 01.02.2027}');
    expect(withInfo('size=\\small,author=X', { done: true })).toBe('size=\\small,author=X,color=green!20');
    expect(withInfo('author=X,color=green!20,noline', { done: false })).toBe('author=X,noline');
    expect(withInfo('color=green!20', { done: false })).toBeNull();
    expect(withInfo('author=X', { inline: true })).toBe('inline,author=X');
  });
});

describe('Präambel und Endfassung', () => {
  it('Paket ergänzen, abschalten, wieder zeigen', () => {
    const pre = '\\documentclass{article}\n\\usepackage{aale}\n\\begin{document}';
    const withPkg = ensureTodoPackage(pre, '16mm');
    expect(withPkg).toMatch(/\\usepackage\[textsize=tiny\]\{todonotes\}.*\n\\setlength\{\\marginparwidth\}\{16mm\}.*\n\\begin\{document\}$/);
    expect(ensureTodoPackage(withPkg)).toBe(withPkg);
    expect(todoPackage(withPkg)).toEqual({ loaded: true, disabled: false });
    const off = setTodoDisabled(withPkg, true)!;
    expect(off).toContain('\\usepackage[disable,textsize=tiny]{todonotes}');
    expect(todoPackage(off).disabled).toBe(true);
    expect(setTodoDisabled(off, false)).toBe(withPkg);
    expect(setTodoDisabled(pre, true)).toBeUndefined();
    expect(todoPackage('% \\usepackage{todonotes}').loaded).toBe(false);
  });
  it('findet Kommentare mit Zeile und Status, nicht in Kommentarzeilen', () => {
    const hits = findTodos(PAPER + '% \\todo{auskommentiert}\n');
    expect(hits.length).toBe(6);
    expect(hits.filter(h => !h.done).length).toBe(5);
    expect(hits[3]).toMatchObject({ inline: true, author: 'Klaus', line: 12 });
  });
  it('Endfassung ohne Kommentare und ohne todonotes', () => {
    const out = stripTodos(PAPER);
    expect(out).not.toMatch(/todo/);
    expect(out).toContain('Ein Satz mit Kommentar und\nweiter.');
    expect(out).toContain('\\section{Einleitung}\n\nEin Satz');
    expect(out).toContain('\\textbf{Fett} Ende.');
    roundtrip(out);
  });
});
