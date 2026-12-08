// Web Worker für den Simulationskern in C# (dotnet/MatPerfekt.Compiler/Simulation). Eigene .NET-Laufzeit, damit
// Rechnen weder die Oberfläche noch laufende Skripte aufhält. Angesprochen über engine/sim-core.ts.
// Wie im Skript-Worker: als "Sidecar" startet dotnet.js eine eigene, vollständige Laufzeit.
(globalThis as { dotnetSidecar?: boolean }).dotnetSidecar = true;

import { loadDotnet, setDotnetBase, setLoadReporter, withRoslyn } from '../csharp/dotnet';
import { handle, type SimLoading, type SimReply, type SimRequest } from './sim-core';

setLoadReporter(state => (self as unknown as Worker).postMessage({ type: 'loading', state } satisfies SimLoading));

self.onmessage = async (e: MessageEvent<SimRequest>) => {
  const post = (r: SimReply) => (self as unknown as Worker).postMessage(r, r.type === 'result' ? [r.data.buffer] : []);
  try {
    setDotnetBase(e.data.base);
    // Roslyn (gut 5 MB) nur für Modelle mit eigenen C#-Blöcken nachladen
    // Auch für den Block „C#-Funktion“: dessen Code übersetzt der Kern selbst
    const csharp = ('csharp' in e.data && e.data.csharp) || ('model' in e.data && (e.data.model.includes('"type":"CsFunction"') || e.data.model.includes('"type":"StateChart"')));
    post(handle(await (csharp ? withRoslyn() : loadDotnet()), e.data));
  } catch (err) {
    post({ id: e.data.id, type: 'failed', message: (err as Error).message });
  }
};
