// Hervorhebung für LaTeX (*.tex) und BibTeX (*.bib) im Quelltext-Editor des LaTeX-Editors (paper/, workspaces/latex-app.ts).
import type * as Monaco from 'monaco-editor/editor/editor.api';
import { completeAt, completion } from '../paper/latex-complete';

export function registerLatex(monaco: typeof Monaco) {
  monaco.languages.register({ id: 'latex', extensions: ['.tex', '.sty'], aliases: ['LaTeX'] });
  monaco.languages.setLanguageConfiguration('latex', {
    comments: { lineComment: '%' },
    brackets: [['{', '}'], ['[', ']']],
    autoClosingPairs: [{ open: '{', close: '}' }, { open: '[', close: ']' }, { open: '$', close: '$' }],
    surroundingPairs: [{ open: '{', close: '}' }, { open: '[', close: ']' }, { open: '$', close: '$' }],
  });
  monaco.languages.setMonarchTokensProvider('latex', {
    tokenizer: {
      root: [
        [/%.*$/, 'comment'],
        [/(\\(?:begin|end))(\{)([^}]*)(\})/, ['keyword', 'delimiter.curly', 'type', 'delimiter.curly']],
        [/\\(section|subsection|subsubsection|paragraph|title|subtitle|author|affil|abstract|keywords|caption|label)\b\*?/, 'keyword'],
        [/\\(cite|ref|eqref|autoref|url|href|includegraphics|footnote)\b/, 'type.identifier'],
        [/\\[a-zA-Z@]+\*?/, 'tag'],
        [/\\./, 'string.escape'],
        [/\$\$/, { token: 'number', next: '@displaymath' }],
        [/\$/, { token: 'number', next: '@math' }],
        [/[{}[\]]/, 'delimiter'],
      ],
      math: [[/\\./, 'number'], [/\$/, { token: 'number', next: '@pop' }], [/[^$\\]+/, 'number']],
      displaymath: [[/\\./, 'number'], [/\$\$/, { token: 'number', next: '@pop' }], [/[^$\\]+/, 'number']],
    },
  } as Monaco.languages.IMonarchLanguage);

  // Autovervollständigung: \ref, \cite, \includegraphics, \input, \begin, Befehle (paper/latex-complete.ts)
  monaco.languages.registerCompletionItemProvider('latex', {
    triggerCharacters: ['\\', '{', ','],
    provideCompletionItems(model, pos) {
      const src = completion.source?.(model);
      if (!src) return { suggestions: [] };
      const r = completeAt(model.getLineContent(pos.lineNumber).slice(0, pos.column - 1), src);
      if (!r) return { suggestions: [] };
      const range = { startLineNumber: pos.lineNumber, endLineNumber: pos.lineNumber, startColumn: r.from + 1, endColumn: pos.column };
      const K = monaco.languages.CompletionItemKind;
      const kind = { label: K.Reference, cite: K.Reference, file: K.File, env: K.Struct, command: K.Function, value: K.Constant } as const;
      return { suggestions: r.items.map((c, i) => ({ label: c.label, insertText: c.insert, detail: c.detail, kind: kind[c.kind], range, sortText: String(i).padStart(4, '0'),
        insertTextRules: c.snippet ? monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet : undefined })) };
    },
  });

  monaco.languages.register({ id: 'bibtex', extensions: ['.bib'], aliases: ['BibTeX'] });
  monaco.languages.setLanguageConfiguration('bibtex', {
    comments: { lineComment: '%' },
    brackets: [['{', '}'], ['(', ')']],
    autoClosingPairs: [{ open: '{', close: '}' }, { open: '"', close: '"' }],
  });
  monaco.languages.setMonarchTokensProvider('bibtex', {
    tokenizer: {
      root: [
        [/%.*$/, 'comment'],
        [/(@[a-zA-Z]+)(\s*\{\s*)([^,\s]+)/, ['keyword', 'delimiter', 'type']],
        [/[a-zA-Z_-]+(?=\s*=)/, 'attribute.name'],
        [/"[^"]*"/, 'string'],
        [/\{/, { token: 'string', next: '@braced' }],
        [/\d+/, 'number'],
      ],
      braced: [[/\{/, { token: 'string', next: '@push' }], [/\}/, { token: 'string', next: '@pop' }], [/[^{}]+/, 'string']],
    },
  } as Monaco.languages.IMonarchLanguage);
}
