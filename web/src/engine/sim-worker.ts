// Web Worker für den Simulationskern in C# (dotnet/MatPerfekt.Compiler/Simulation). Eigene .NET-Laufzeit, damit
// Rechnen weder die Oberfläche noch laufende Skripte aufhält. Angesprochen über engine/sim-core.ts.
// Wie im Skript-Worker: als "Sidecar" startet dotnet.js eine eigene, vollständige Laufzeit.
(globalThis as { dotnetSidecar?: boolean }).dotnetSidecar = true;

import { loadDotnet, setDotnetBase } from '../csharp/dotnet';
import { handle, type SimReply, type SimRequest } from './sim-core';

self.onmessage = async (e: MessageEvent<SimRequest>) => {
  const post = (r: SimReply) => (self as unknown as Worker).postMessage(r, r.type === 'result' ? [r.data.buffer] : []);
  try {
    setDotnetBase(e.data.base);
    post(handle(await loadDotnet(), e.data));
  } catch (err) {
    post({ id: e.data.id, type: 'failed', message: (err as Error).message });
  }
};
