// Block-API der Simulation. Eingebaute Blöcke sind in TypeScript geschrieben,
// Benutzerblöcke in C# (Roslyn im Browser, siehe src/csharp/dotnet.ts) werden über einen Adapter eingebunden.
export type ParamValue = number;
export interface ParamDef { name: string; default: ParamValue; tunable?: boolean }

export interface BlockContext {
  id: string;        // Block-ID im Diagramm
  t: number;
  u: Float64Array;   // Eingänge
  y: Float64Array;   // Ausgänge (schreiben)
  x: Float64Array;   // kontinuierliche Zustände
  dx: Float64Array;  // Ableitungen (schreiben)
  p: Record<string, number>;
}

export interface BlockType {
  type: string;
  category: string;
  /** Anzeigename, falls abweichend von type */
  label?: string;
  inputs: number;
  outputs: number;
  states?: number;
  /** true, wenn y direkt von u abhängt (für die Ausführungsreihenfolge) */
  directFeedthrough: boolean;
  params: ParamDef[];
  init?(x: Float64Array, p: Record<string, number>, id: string): void;
  output(c: BlockContext): void;
  derivative?(c: BlockContext): void;
}
