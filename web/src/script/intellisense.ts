// IntelliSense in Monaco: Vorschläge, Signaturen und Hover kommen von Roslyn im Skript-Worker (ScriptAssist.cs).
import * as monaco from 'monaco-editor/editor/editor.api';
import 'monaco-editor/editor/contrib/suggest/browser/suggestController';
import 'monaco-editor/editor/contrib/parameterHints/browser/parameterHints';
import 'monaco-editor/editor/contrib/hover/browser/hoverContribution';
import { documents, type TextDoc } from '../project/documents';
import { scripts } from './engine';
import { examplesMarkdown } from './doc-examples';

const K = monaco.languages.CompletionItemKind;
const KIND: Record<string, monaco.languages.CompletionItemKind> = { method: K.Method, property: K.Property, variable: K.Variable, field: K.Field, enumMember: K.EnumMember, module: K.Module,
  struct: K.Struct, interface: K.Interface, enum: K.Enum, class: K.Class, keyword: K.Keyword };
const code = (s: string) => '```csharp\n' + s + '\n```';

const ask = (kind: 'complete' | 'signature' | 'hover', m: monaco.editor.ITextModel, p: monaco.Position, token: monaco.CancellationToken) =>
  scripts.assist(kind, m.getValue(), m.getOffsetAt(p), documents.list.some(d => d.kind === 'blocks' && (d as TextDoc).loadedModel === m), cancel => token.onCancellationRequested(cancel));

monaco.languages.registerCompletionItemProvider('csharp', {
  triggerCharacters: ['.'],
  async provideCompletionItems(m, p, _, token) {
    const r = await ask('complete', m, p, token), w = m.getWordUntilPosition(p);
    const range = new monaco.Range(p.lineNumber, w.startColumn, p.lineNumber, w.endColumn);
    return { suggestions: (r?.items ?? []).map(i => ({ label: i.label, kind: KIND[i.kind] ?? K.Text, insertText: i.insert ?? i.label, sortText: i.order + i.label, range })) };
  },
  async resolveCompletionItem(item) {
    const r = item.kind === K.Keyword ? undefined : await scripts.assist('describe', item.label as string, 0, false);
    const ex = item.kind === K.Method ? examplesMarkdown(item.label as string, 1) : undefined;
    const doc = [r?.doc, ex].filter(Boolean).join('\n\n');
    return { ...item, detail: r?.text ?? undefined, documentation: doc ? { value: doc } : undefined };
  },
});

monaco.languages.registerSignatureHelpProvider('csharp', {
  signatureHelpTriggerCharacters: ['(', ','],
  async provideSignatureHelp(m, p, token) {
    const r = await ask('signature', m, p, token);
    if (!r?.signatures?.length) return null;
    return { dispose() {}, value: { activeSignature: r.active, activeParameter: r.parameter, signatures: r.signatures.map(s => ({ label: s.label, documentation: s.doc ?? undefined,
      parameters: s.parameters.map((label, i) => ({ label, documentation: s.parameterDocs[i] ?? undefined })) })) } };
  },
});

monaco.languages.registerHoverProvider('csharp', {
  async provideHover(m, p, token) {
    const r = await ask('hover', m, p, token);
    if (!r?.text) return null;
    const a = m.getPositionAt(r.start), b = m.getPositionAt(r.start + r.length);
    const range = monaco.Range.fromPositions(a, b), ex = examplesMarkdown(m.getValueInRange(range));
    return { range, contents: [{ value: code(r.text) }, ...(r.doc ? [{ value: r.doc }] : []), ...(ex ? [{ value: ex }] : [])] };
  },
});
