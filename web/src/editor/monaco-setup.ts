// Monaco mit C#-Hervorhebung, Editor-Worker und IntelliSense. Nur über editor/monaco.ts nachladen (eigener Chunk, ≈ 3 MB).
import * as monaco from 'monaco-editor/editor/editor.api';
import 'monaco-editor/languages/definitions/csharp/register';
import EditorWorker from 'monaco-editor/editor/editor.worker.start?worker';
import '../script/intellisense';

(self as unknown as { MonacoEnvironment: unknown }).MonacoEnvironment = { getWorker: () => new EditorWorker() };

export { monaco };
