// Web Worker für den Simulationskern in C# (dotnet/MatPerfekt.Compiler/Simulation). Eigene .NET-Laufzeit, damit
// Rechnen weder die Oberfläche noch laufende Skripte aufhält. Angesprochen über engine/sim-core.ts.
// Wie im Skript-Worker: als "Sidecar" startet dotnet.js eine eigene, vollständige Laufzeit.
(globalThis as { dotnetSidecar?: boolean }).dotnetSidecar = true;

import { loadDotnet, setDotnetBase } from '../csharp/dotnet';
import type { Header } from './sim-core';

export type SimRequest = { id: number; base: string } & (
  | { type: 'simulate'; model: string; probe: number; recording: string; csharp: string }
  | { type: 'start'; model: string; csharp: string }
  | { type: 'advance'; steps: number; pins: number[] }
  | { type: 'tune'; model: string }
  | { type: 'stop' });
export type SimReply = { id: number } & ({ type: 'result'; header: Header; data: Float64Array; ms: number } | { type: 'failed'; message: string });

let compiled = '';

self.onmessage = async (e: MessageEvent<SimRequest>) => {
  const m = e.data, post = (r: SimReply, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(r, transfer);
  try {
    setDotnetBase(m.base);
    const dn = await loadDotnet();
    if ((m.type === 'simulate' || m.type === 'start') && m.csharp && m.csharp !== compiled) {
      const r = JSON.parse(dn.Compile(m.csharp)) as { success: boolean };
      if (!r.success) throw new Error('Die C#-Blöcke ließen sich nicht kompilieren');
      compiled = m.csharp;
    }
    const t0 = performance.now();
    let header: string;
    switch (m.type) {
      case 'simulate': header = dn.Simulate(m.model, m.probe, m.recording); break;
      case 'start': header = dn.SimStart(m.model, ''); break;
      case 'advance': header = dn.SimAdvance(m.steps, m.pins); break;
      case 'tune': dn.SimTune(m.model); header = '{}'; break;
      case 'stop': dn.SimStop(); header = '{}'; break;
    }
    const h = JSON.parse(header) as Header, data = m.type === 'simulate' || m.type === 'advance' ? new Float64Array(dn.SimData()) : new Float64Array(0);
    post({ id: m.id, type: 'result', header: h, data, ms: performance.now() - t0 }, [data.buffer]);
  } catch (err) {
    post({ id: m.id, type: 'failed', message: (err as Error).message });
  }
};
