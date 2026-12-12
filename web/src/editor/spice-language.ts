// Hervorhebung für SPICE-Netzlisten (Schaltung, *.cir): Titelzeile, Kommentare (* am Zeilenanfang, ; dahinter),
// Punktbefehle (.tran, .model …), Bauteilnamen am Zeilenanfang, Zahlen mit SPICE-Einheiten (1k, 4.7u, 10meg), {Ausdrücke}.
import type * as Monaco from 'monaco-editor/editor/editor.api';

export function registerSpice(monaco: typeof Monaco) {
  if (monaco.languages.getLanguages().some(l => l.id === 'spice')) return;
  monaco.languages.register({ id: 'spice', extensions: ['.cir', '.net', '.sp', '.spice', '.lib', '.inc'], aliases: ['SPICE', 'spice'] });
  monaco.languages.setLanguageConfiguration('spice', {
    comments: { lineComment: '*' },
    brackets: [['(', ')'], ['{', '}']],
    autoClosingPairs: [{ open: '(', close: ')' }, { open: '{', close: '}' }, { open: '"', close: '"' }],
  });
  monaco.languages.setMonarchTokensProvider('spice', {
    ignoreCase: true,
    tokenizer: {
      root: [
        [/^\*.*$/, 'comment'],
        [/;.*$/, 'comment'],
        [/^\s*\.(end|ends)\b/, 'keyword'],
        [/^\s*\.[a-z]+/, 'keyword'],
        [/^\s*\+/, 'delimiter'],
        [/^\s*[rclvidqmjekfghbxswtou][\w.#$-]*/, 'type.identifier'],
        [/\{/, { token: 'delimiter.curly', next: '@expr' }],
        [/[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?(meg|mil|[tgkmunpf])?[a-z]*/, 'number'],
        [/\b(pulse|sin|sine|exp|pwl|sffm|ac|dc|tran|dec|oct|lin|list|param|temp|v|i)\b(?=\s*[(=\s]|$)/, 'keyword.flow'],
        [/"[^"]*"/, 'string'],
        [/[a-z_][\w.]*(?=\s*=)/, 'attribute.name'],
        [/[a-z_][\w.$#-]*/, 'identifier'],
        [/[()=,]/, 'delimiter'],
      ],
      expr: [
        [/\}/, { token: 'delimiter.curly', next: '@pop' }],
        [/[^}]+/, 'string'],
      ],
    },
  });
}
