// Block-API der Simulation. Eingebaute Blöcke sind in TypeScript geschrieben (engine/library.ts),
// Benutzerblöcke in C# (Roslyn im Browser, siehe src/csharp/dotnet.ts) werden über einen Adapter eingebunden.
//
// Ablauf je Hauptschritt (wie Simulink): output() aller Blöcke in sortierter Reihenfolge (major = true),
// dann update() (diskrete Zustände, Speicher), dann Integration der kontinuierlichen Zustände per RK4
// (dafür weitere output()/derivative()-Aufrufe mit major = false, die keinen Speicher verändern dürfen).
/** Text: Name (bei Textparametern) oder Ausdruck mit Workspace-Variablen (engine/expressions.ts) */
export type ParamValue = number | number[] | string;
export interface ParamDef { name: string; default: ParamValue; tunable?: boolean; help?: string; /** Auswahl, gespeichert als Nummer */ options?: string[]; /** 0 oder 1 */ check?: boolean; /** Text ist eine Taste */ key?: boolean;
  /** Nur dann von Bedeutung. Darf nicht von einstellbaren Parametern abhängen. */ when?: (p: Record<string, number>) => boolean }

/** Parameter eines Blocks, getrennt nach Skalaren und Vektoren. */
export interface Resolved { p: Record<string, number>; v: Record<string, number[]> }

export interface BlockContext extends Resolved {
  id: string;          // Block-ID im Diagramm
  t: number;
  /** Schrittweite des Solvers */
  h: number;
  /** Hauptschritt (true) oder Zwischenstufe des Solvers (false) */
  major: boolean;
  u: Float64Array;     // Eingänge
  y: Float64Array;     // Ausgänge (schreiben)
  x: Float64Array;     // kontinuierliche Zustände (in init: Anfangswerte schreiben)
  dx: Float64Array;    // Ableitungen (schreiben)
  /** Verbundenes Gerät (Echtzeit) oder eine Aufzeichnung davon */
  hw?: { read(pin: number, t: number): number | undefined };
  /** Speicher des Blocks während eines Simulationslaufs (diskrete Zustände, Puffer …) */
  s: Record<string, any>;
}

type PerParams<T> = T | ((r: Resolved) => T);

export interface BlockType {
  type: string;
  category: string;
  /** Anzeigename, falls abweichend von type */
  label?: string;
  inputs: PerParams<number>;
  outputs: PerParams<number>;
  states?: PerParams<number>;
  /** true, wenn y direkt von u abhängt (für die Ausführungsreihenfolge und die Erkennung algebraischer Schleifen) */
  directFeedthrough: PerParams<boolean>;
  params: ParamDef[];
  /** Eingang 0 während der Simulation aufzeichnen */
  record?: boolean;
  /** Eigener C#-Block: Bytecode für das Gerät (firmware/common/mp_vm.c) oder der Grund, warum er dort nicht läuft */
  device?: { program?: number[]; error?: string };
  init?(c: BlockContext): void;
  output(c: BlockContext): void;
  update?(c: BlockContext): void;
  derivative?(c: BlockContext): void;
}

const val = <T>(x: PerParams<T> | undefined, r: Resolved, fallback: T): T =>
  x === undefined ? fallback : typeof x === 'function' ? (x as (r: Resolved) => T)(r) : x;

export function resolve(bt: BlockType, params: Record<string, ParamValue>): Resolved {
  const r: Resolved = { p: {}, v: {} };
  for (const d of bt.params) {
    const given = params[d.name] ?? d.default, value = typeof given === 'string' ? d.default : given;
    if (typeof value === 'string') continue; // Textparameter
    if (Array.isArray(d.default)) r.v[d.name] = Array.isArray(value) ? value : [value];
    else r.p[d.name] = Array.isArray(value) ? (value[0] ?? 0) : value;
  }
  return r;
}

export const inputsOf = (bt: BlockType, r: Resolved) => val(bt.inputs, r, 0);
export const outputsOf = (bt: BlockType, r: Resolved) => val(bt.outputs, r, 0);
export const statesOf = (bt: BlockType, r: Resolved) => val(bt.states, r, 0);
export const feedthroughOf = (bt: BlockType, r: Resolved) => val(bt.directFeedthrough, r, true);

/** true, wenn t ein Abtastzeitpunkt k·Ts ist (mit Toleranz für Gleitkomma). */
export function hit(t: number, ts: number): boolean {
  if (!(ts > 0)) return true;
  const k = Math.round(t / ts);
  return Math.abs(t - k * ts) <= 1e-9 * Math.max(1, Math.abs(t));
}

export function formatVector(v: number[]): string { return v.join(' '); }

/** "1 0.5", "[1, 0.5]" oder "1;0,5"? Trennzeichen: Leerzeichen, Komma, Semikolon. Dezimalpunkt. */
export function parseVector(s: string): number[] | undefined {
  const parts = s.replace(/[[\]]/g, ' ').split(/[\s,;]+/).filter(Boolean);
  if (!parts.length) return undefined;
  const v = parts.map(Number);
  return v.every(Number.isFinite) ? v : undefined;
}
