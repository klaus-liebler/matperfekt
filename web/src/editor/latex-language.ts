// Hervorhebung für LaTeX (*.tex) und BibTeX (*.bib) im Quelltext-Editor des LaTeX-Editors (paper/, workspaces/latex-app.ts).
import type * as Monaco from 'monaco-editor/editor/editor.api';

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
