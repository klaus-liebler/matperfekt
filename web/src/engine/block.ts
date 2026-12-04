// Block-API. Spiegelt die geplante C#-API (IBlock) 1:1, damit TS-Blöcke später
// durch in WASM kompilierte C#-Blöcke ersetzt werden können.
export type ParamValue = number;
export interface ParamDef { name: string; default: ParamValue; tunable?: boolean }

export interface BlockContext {
  t: number;
  u: Float64Array;   // Eingänge
  y: Float64Array;   // Ausgänge (schreiben)
  x: Float64Array;   // kontinuierliche Zustände
  dx: Float64Array;  // Ableitungen (schreiben)
  p: Record<string, number>;
}

export interface BlockType {
  type: string;
  category: 'Quellen' | 'Mathematik' | 'Kontinuierlich' | 'Senken';
  inputs: number;
  outputs: number;
  states?: number;
  /** true, wenn y direkt von u abhängt (für die Ausführungsreihenfolge) */
  directFeedthrough: boolean;
  params: ParamDef[];
  init?(x: Float64Array, p: Record<string, number>): void;
  output(c: BlockContext): void;
  derivative?(c: BlockContext): void;
}
