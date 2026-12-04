// Web Worker für C#-Skripte: eigene .NET-Laufzeit mit Roslyn, eigener Simulator.
// Der Haupt-Thread bleibt bedienbar, und ein hängendes Skript lässt sich mit terminate() abbrechen.
// dotnet.js hält einen Worker, der schon onmessage gesetzt hat, für einen pthread-Worker der Laufzeit und
// wartet dann ewig auf deren Startnachricht. Als "Sidecar" startet es eine eigene, vollständige Laufzeit.
(globalThis as { dotnetSidecar?: boolean }).dotnetSidecar = true;

import { compileCSharp, CS_PREFIX, runCSharpScript, setDotnetBase, type ScriptResult } from '../csharp/dotnet';
import { replaceBlocks } from '../engine/library';
import type { Model } from '../engine/model';
import { createScriptHost, type Figure } from './host';

export type ToWorker = { type: 'run'; source: string; base: string; current: Model; csharp: string };
export type FromWorker =
  | { type: 'progress'; text: string }
  | { type: 'print'; text: string; kind?: 'info' | 'error' }
  | { type: 'show'; model: Model }
  | { type: 'done'; result: ScriptResult; figures: Figure[] }
  | { type: 'failed'; message: string; stack?: string };

const post = (m: FromWorker) => (self as unknown as Worker).postMessage(m);
let compiledBlocks: string | undefined;

/** C#-Blöcke aus dem Arbeitsbereich "C#-Blöcke" auch hier übersetzen, damit Skripte sie nutzen können. */
async function ensureBlocks(source: string) {
  if (!source.trim() || source === compiledBlocks) return;
  compiledBlocks = source;
  const { result, types } = await compileCSharp(source, text => post({ type: 'progress', text }));
  if (result.success) replaceBlocks(CS_PREFIX, types);
  else post({ type: 'print', kind: 'info', text: 'Hinweis: Die C#-Blöcke ließen sich nicht übersetzen und stehen im Skript nicht zur Verfügung.' });
}

self.onmessage = async (e: MessageEvent<ToWorker>) => {
  const msg = e.data;
  if (msg.type !== 'run') return;
  try {
    setDotnetBase(msg.base);
    await ensureBlocks(msg.csharp);
    const { host, figures } = createScriptHost({
      print: text => post({ type: 'print', text }),
      show: model => post({ type: 'show', model }),
      current: () => msg.current,
    });
    const result = await runCSharpScript(msg.source, host, text => post({ type: 'progress', text }));
    post({ type: 'done', result, figures });
  } catch (err) {
    post({ type: 'failed', message: (err as Error).message, stack: (err as Error).stack });
  }
};
