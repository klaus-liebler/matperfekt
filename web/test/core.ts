// Simulationskern in C# für die Tests: lädt die .NET-Laufzeit aus public/dotnet (npm run build:dotnet) direkt in Node.
// Die App rechnet im Web Worker (engine/sim-worker.ts), hier ohne Worker in derselben Laufzeit.
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setDotnetBase, withRoslyn } from '../src/csharp/dotnet';
import { simulateIn, useDirectCore, type CoreOptions } from '../src/engine/sim-core';
import type { Model } from '../src/engine/model';

(globalThis as { dotnetSidecar?: boolean }).dotnetSidecar = true;
setDotnetBase(pathToFileURL(resolve(import.meta.dirname, '../public') + '/').href);
export const dn = await withRoslyn();
useDirectCore(dn);

/** Rechnet ein Modell sofort (ohne Submodelle, Parameter ausgerechnet). Wirft SimulationError wie die App. */
export const simulate = (m: Model, o: CoreOptions = {}) => simulateIn(dn, m, o);

/** Für Tests im Stil von früher: new Simulator(m).run(probe) */
export class Simulator {
  constructor(private readonly model: Model, private readonly o: CoreOptions = {}) {}
  run(probe?: number) { return simulate(this.model, { ...this.o, probe }); }
}
