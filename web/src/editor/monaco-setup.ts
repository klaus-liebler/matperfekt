// Monaco mit C#-, SPICE- und LaTeX/BibTeX-Hervorhebung, Editor-Worker und IntelliSense; JSON mit Schema-Prüfung für Plot-Stile (*.mpstyle.json). Nur über editor/monaco.ts nachladen (eigener Chunk, ≈ 3 MB).
import * as monaco from 'monaco-editor/editor/editor.api';
import 'monaco-editor/languages/definitions/csharp/register';
// editor.worker, nicht editor.worker.start: das eine startet den Worker, das andere stellt nur die Startfunktion bereit (dann rechnet kein Vergleich)
import EditorWorker from 'monaco-editor/editor/editor.worker?worker';
import { jsonDefaults } from 'monaco-editor/languages/features/json/register';
import JsonWorker from 'monaco-editor/languages/features/json/json.worker?worker';
import '../script/intellisense';
import { PLOT_STYLE_SCHEMA } from '../ui/plot-style';
import { registerSpice } from './spice-language';
import { registerLatex } from './latex-language';

(self as unknown as { MonacoEnvironment: unknown }).MonacoEnvironment = { getWorker: (_: string, label: string) => (label === 'json' ? new JsonWorker() : new EditorWorker()) };
// JSON-Dokumente im Editor sind Plot-Stile: Prüfung, Vervollständigung und Hinweise aus dem Schema
jsonDefaults.setDiagnosticsOptions({ validate: true, allowComments: false, schemas: [{ uri: 'https://matperfekt.local/plot-style.schema.json', fileMatch: ['*'], schema: PLOT_STYLE_SCHEMA as never }] });

registerSpice(monaco); // Schaltungen (*.cir)
registerLatex(monaco); // LaTeX-Editor (*.tex, *.bib)

export { monaco };
