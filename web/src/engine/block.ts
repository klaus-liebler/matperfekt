// Beschreibung der Blocktypen für Editor, Parameterdialog und Gerätecode: Ports, Zustände, Parameter.
// Gerechnet wird im Simulationskern in C# (dotnet/MatPerfekt.Compiler/Simulation, Anbindung in sim-core.ts).
/** Text: Name (bei Textparametern) oder Ausdruck mit Workspace-Variablen (engine/expressions.ts) */
export type ParamValue = number | number[] | string;
export interface ParamDef { name: string; default: ParamValue; tunable?: boolean; help?: string; /** Auswahl, gespeichert als Nummer */ options?: string[]; /** 0 oder 1 */ check?: boolean; /** Text ist eine Taste */ key?: boolean;
  /** Mehrzeiliger Text (Code), geht als Text an den Simulationskern */ code?: boolean;
  /** Einzeiliger Text, der auch an den Simulationskern geht (Name der CAN-Botschaft) */ coreText?: boolean;
  /** Nur dann von Bedeutung. Darf nicht von einstellbaren Parametern abhängen. */ when?: (p: Record<string, number>) => boolean }

/** Parameter eines Blocks, getrennt nach Skalaren und Vektoren. ports: einstellbare Parameter, die als Eingang herausgeführt sind */
export interface Resolved { p: Record<string, number>; v: Record<string, number[]>; ports?: string[]; /** Texte für den Kern (Parameter mit code) */ s?: Record<string, string> }

type PerParams<T> = T | ((r: Resolved) => T);

export interface BlockType {
  type: string;
  category: string;
  /** Anzeigename, falls abweichend von type */
  label?: string;
  /** Wertebereich der Signale am Gerät (Hardware-Blöcke), wie die Firmware ihn behandelt; steht im Eigenschaftenfenster */
  range?: PerParams<string>;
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
  /** Physikalischer Block (Simscape-artig): Anschlüsse ohne Richtung links (hinter den Signaleingängen) und rechts
   * (hinter den Signalausgängen), je mit ihrer Domäne. Gerechnet in dotnet/MatPerfekt.Compiler/Simulation/Physical.cs */
  physical?: { left: Domain[]; right: Domain[] };
}

/** Domäne eines physikalischen Anschlusses; fr: Rahmen (Mehrkörper); any: Verbindungspunkt, passt zu allen */
export type Domain = 'el' | 'rot' | 'tr' | 'hy' | 'fr' | 'any';

/** Domäne des Eingangs (links) bzw. Ausgangs (rechts) port, wenn er ein physikalischer Anschluss ist */
export function physicalPort(bt: BlockType, r: Resolved, port: number, out: boolean): Domain | undefined {
  if (!bt.physical) return undefined;
  const side = out ? bt.physical.right : bt.physical.left;
  const k = port - ((out ? val(bt.outputs, r, 0) : val(bt.inputs, r, 0)) - side.length);
  return k >= 0 && k < side.length ? side[k] : undefined;
}

const val = <T>(x: PerParams<T> | undefined, r: Resolved, fallback: T): T =>
  x === undefined ? fallback : typeof x === 'function' ? (x as (r: Resolved) => T)(r) : x;

/** Wertebereich am Gerät (Hardware-Blöcke) für diese Parameter */
export const rangeOf = (bt: BlockType, params: Record<string, ParamValue>) => bt.range === undefined ? undefined : val(bt.range, resolve(bt, params), '');

export function resolve(bt: BlockType, params: Record<string, ParamValue>, ports?: string[]): Resolved {
  const r: Resolved = { p: {}, v: {} };
  const exposed = ports?.filter(n => portable(bt, n));
  if (exposed?.length) r.ports = exposed;
  for (const d of bt.params) {
    const given = params[d.name] ?? d.default, value = typeof given === 'string' ? d.default : given;
    if (typeof value === 'string') { if (d.code || d.coreText) (r.s ??= {})[d.name] = typeof given === 'string' ? given : value; continue; } // Textparameter
    if (Array.isArray(d.default)) r.v[d.name] = Array.isArray(value) ? value : [value];
    else r.p[d.name] = Array.isArray(value) ? (value[0] ?? 0) : value;
  }
  return r;
}

/** Eigene Eingänge des Blocktyps und dahinter die herausgeführten Parameter */
export const inputsOf = (bt: BlockType, r: Resolved) => val(bt.inputs, r, 0) + (r.ports?.length ?? 0);
/** Eigene Eingänge ohne die herausgeführten Parameter */
export const ownInputsOf = (bt: BlockType, r: Resolved) => val(bt.inputs, r, 0);
/** Lässt sich der Parameter als Eingang herausführen? Nur einstellbare Skalare (keine Auswahl, kein Text, keine Taste) */
export const portable = (bt: BlockType, name: string) => {
  const d = bt.params.find(p => p.name === name);
  return !!d?.tunable && typeof d.default === 'number' && !d.options && !d.key && !d.check;
};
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
