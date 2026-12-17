// Autovervollständigung im LaTeX-Quelltext (Monaco, Ansicht „Quelltext“): Labels nach \ref, Literatur nach \cite,
// Bilder nach \includegraphics, Dateien nach \input, Umgebungen nach \begin/\end, Befehle nach „\“ (auch die Werte aus
// werte.tex). Reine Logik (Tests: test/latex-complete.test.ts); Monaco-Anbindung in editor/latex-language.ts.

export interface CompleteSource {
  labels: { key: string; what?: string }[];
  bib: { key: string; label: string; type?: string }[];
  /** Dateien relativ zum Ordner des Papers */
  files: string[];
  /** eigene Makros (werte.tex): Name → Anzeige */
  values: { name: string; display: string }[];
}

/** Quelle je Monaco-Modell; setzt workspaces/latex-app.ts */
export const completion: { source?: (model: unknown) => CompleteSource | undefined } = {};

export interface Completion { label: string; insert: string; detail?: string; kind: 'label' | 'cite' | 'file' | 'env' | 'command' | 'value'; snippet?: boolean }
/** from: Spalte (0-basiert in der Zeile), ab der ersetzt wird */
export interface CompleteResult { from: number; items: Completion[] }

const ENVS = ['figure', 'table', 'tabular', 'equation', 'equation*', 'align', 'align*', 'itemize', 'enumerate', 'description', 'center', 'minipage', 'thebibliography', 'verbatim', 'quote', 'gather', 'cases', 'pmatrix', 'bmatrix'];

/** Häufige Befehle; ${1} … sind Platzhalter (Monaco-Snippet) */
const COMMANDS: [string, string, string][] = [
  ['section', 'section{${1}}', 'Abschnitt'], ['subsection', 'subsection{${1}}', 'Unterabschnitt'], ['subsubsection', 'subsubsection{${1}}', 'Unter-Unterabschnitt'],
  ['paragraph', 'paragraph{${1}}', 'Absatzüberschrift'], ['textbf', 'textbf{${1}}', 'fett'], ['textit', 'textit{${1}}', 'kursiv'], ['emph', 'emph{${1}}', 'hervorgehoben'],
  ['texttt', 'texttt{${1}}', 'Schreibmaschine'], ['underline', 'underline{${1}}', 'unterstrichen'], ['footnote', 'footnote{${1}}', 'Fußnote'],
  ['cite', 'cite{${1}}', 'Zitat'], ['ref', 'ref{${1}}', 'Verweis'], ['eqref', 'eqref{${1}}', 'Verweis auf Formel'], ['label', 'label{${1}}', 'Label'],
  ['caption', 'caption{${1}}', 'Unterschrift'], ['includegraphics', 'includegraphics[width=${2:0.8}\\linewidth]{${1}}', 'Bild'],
  ['begin', 'begin{${1:itemize}}\n\t${0}\n\\end{${1:itemize}}', 'Umgebung'], ['item', 'item ', 'Aufzählungspunkt'],
  ['frac', 'frac{${1}}{${2}}', 'Bruch'], ['sqrt', 'sqrt{${1}}', 'Wurzel'], ['mathrm', 'mathrm{${1}}', 'aufrecht (Formel)'], ['text', 'text{${1}}', 'Text in Formel'],
  ['url', 'url{${1}}', 'Adresse'], ['href', 'href{${1}}{${2}}', 'Link'], ['input', 'input{${1}}', 'Datei einbinden'],
  ['bibliography', 'bibliography{${1:literatur}}', 'Literatur (BibTeX)'], ['bibliographystyle', 'bibliographystyle{${1:gerunsrt}}', 'Literaturstil'],
  ['abstract', 'abstract{${1}}', 'Zusammenfassung (AALE)'], ['keywords', 'keywords{${1}}', 'Stichwörter (AALE)'],
  ['title', 'title{${1}}', 'Titel'], ['author', 'author{${1}}', 'Autoren'], ['affil', 'affil{${1}}', 'Einrichtung (AALE)'],
  ['centering', 'centering', 'zentriert'], ['newline', 'newline', 'neue Zeile'], ['hline', 'hline', 'waagerechte Linie (Tabelle)'],
  ['toprule', 'toprule', 'booktabs'], ['midrule', 'midrule', 'booktabs'], ['bottomrule', 'bottomrule', 'booktabs'],
  ['todo', 'todo[author={${1:Name}}]{${2}}', 'Kommentar am Rand (todonotes)'], ['todo', 'todo[inline,author={${1:Name}}]{${2}}', 'Kommentar im Text (todonotes)'],
  ['listoftodos', 'listoftodos', 'Liste der Kommentare (todonotes)'],
  ['usepackage', 'usepackage{${1}}', 'Paket'], ['SI', 'SI{${1}}{${2}}', 'Größe mit Einheit (siunitx)'],
];

/** Optionen von \todo (todonotes) */
const TODO_OPTIONS: [string, string][] = [['author=', 'Autor (MatPerfekt: author={Name, TT.MM.JJJJ})'], ['color=green!20', 'erledigt (MatPerfekt)'], ['inline', 'im Text statt am Rand'],
  ['noline', 'ohne Linie zum Text'], ['size=', 'Schriftgröße, z. B. \\small'], ['color=', 'Farbe'], ['disable', 'diesen Kommentar nicht setzen']];

/** Was vor der Schreibmarke steht: Befehl mit offener Klammer, Teilwort darin */
export function completeAt(before: string, src: CompleteSource): CompleteResult | undefined {
  // Argument eines Befehls: \cmd[opt]{a,b,teil
  const arg = /\\([a-zA-Z]+)\*?(?:\[[^\]]*\])*\{([^{}]*)$/.exec(before);
  if (arg) {
    const [, cmd, inside] = arg, part = inside.slice(inside.lastIndexOf(',') + 1).trimStart(), from = before.length - part.length;
    const match = (s: string) => s.toLowerCase().includes(part.toLowerCase());
    if (/^(ref|eqref|autoref|pageref|cref|Cref|vref|nameref)$/.test(cmd))
      return { from, items: src.labels.filter(l => match(l.key)).map(l => ({ label: l.key, insert: l.key, detail: l.what, kind: 'label' })) };
    if (/^(no)?cite[a-zA-Z]*$/.test(cmd))
      return { from, items: src.bib.filter(e => match(e.key) || match(e.label)).map(e => ({ label: e.key, insert: e.key, detail: e.label, kind: 'cite' })) };
    if (cmd === 'includegraphics')
      return { from, items: src.files.filter(f => /\.(pdf|png|jpe?g|eps)$/i.test(f) && match(f)).map(f => ({ label: f, insert: f, kind: 'file' })) };
    if (cmd === 'input' || cmd === 'include')
      return { from, items: src.files.filter(f => /\.tex$/i.test(f) && match(f)).map(f => ({ label: f.replace(/\.tex$/i, ''), insert: f.replace(/\.tex$/i, ''), kind: 'file' })) };
    if (cmd === 'begin' || cmd === 'end')
      return { from, items: ENVS.filter(match).map(e => ({ label: e, insert: e, kind: 'env' })) };
    return undefined;
  }
  // Optionen von \todo[…: Schlüssel von todonotes; color=green!20 heißt „erledigt“ (paper/todo.ts)
  const opt = /\\todo\[([^\]]*)$/.exec(before);
  if (opt) {
    const part = opt[1].slice(opt[1].lastIndexOf(',') + 1).trimStart(), from = before.length - part.length;
    return { from, items: TODO_OPTIONS.filter(([k]) => k.startsWith(part)).map(([label, detail]) => ({ label, insert: label, detail, kind: 'command' as const })) };
  }
  // Befehlsname: \teil
  const c = /\\([a-zA-Z]*)$/.exec(before);
  if (c) {
    const part = c[1].toLowerCase(), from = before.length - c[1].length;
    const values = src.values.filter(v => v.name.toLowerCase().startsWith(part)).map((v): Completion => ({ label: v.name, insert: `${v.name}{}`, detail: `Wert: ${v.display}`, kind: 'value' }));
    const cmds = COMMANDS.filter(([n]) => n.toLowerCase().startsWith(part)).map(([label, insert, detail]): Completion => ({ label, insert, detail, kind: 'command', snippet: insert.includes('$') }));
    return { from, items: [...values, ...cmds] };
  }
  return undefined;
}
