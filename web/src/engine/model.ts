import type { Drawing } from '../ui/drawings';
import type { ParamValue } from './block';
/** Anzeigefenster eines Scopes: Lage im Editor und Achsengrenzen (null oder nicht angegeben: automatisch) */
export interface ScopeWindowState { /** Fenster ist geöffnet */ open?: boolean; x: number; y: number; w: number; h: number; xlim?: [number | null, number | null]; ylim?: [number | null, number | null]; /** Zeitfenster in s, im Fenster gewählt (0: alles); sonst gilt der Parameter des Scopes */ span?: number;
  /** Gezeichnete Geraden und Tangenten je Achse (ui/drawings.ts) */ drawings?: Drawing[][];
  /** Plot-Stil: Pfad einer *.mpstyle.json im Projekt (ui/plot-style.ts) */ style?: string;
  /** 3D-Ansicht eines Mehrkörpersystems: Blickrichtung az, el in Grad und Zoom (ui/mechanics-view.ts) */ view3d?: [number, number, number] }
/** Parameter einer Maske: Name (wie eine Variable im Submodell benutzt) und Beschriftung im Eigenschaftenfenster */
export interface MaskParam { name: string; label?: string }
/** Maske eines Submodells (wie der Mask Editor in Simulink): eigene Parameter, deren Werte in params des Submodell-Blocks stehen,
 *  und ein Text, den der Block statt der Portnamen zeigt */
export interface Mask { params: MaskParam[]; text?: string }
export interface BlockInstance { id: string; type: string; x: number; y: number; params: Record<string, ParamValue>; /** Submodell mit Maske */ mask?: Mask; /** Einstellbare Parameter als zusätzliche Eingänge (nach den eigenen, in dieser Reihenfolge); ihr Wert in params bleibt als Vorgabe */ ports?: string[]; window?: ScopeWindowState; /** Inhalt eines Submodells */ sub?: Diagram;
  /** Gezogene Größe [Breite, Höhe] des ungedrehten Blocks (ohne: natürliche), Drehung im Uhrzeigersinn, gespiegelt (ui/block-frame.ts) */
  size?: [number, number]; rot?: 0 | 90 | 180 | 270; flip?: boolean;
  /** Ohne Beschriftung (Name leer gelassen, Klaus 9.12.2026): id bleibt die interne Kennung für Leitungen, Skripte und Parameter */
  hideName?: true }
export interface Line {
  from: { block: string; port: number }; to: { block: string; port: number };
  /** Signalname, gleich für alle Leitungen desselben Ausgangs */
  name?: string;
  /** Von Hand verlegt (ui/routing.ts); ohne Angabe sucht sich die Leitung ihren Weg */
  route?: number[];
  /** Haltepunkt am Signal (engine/breakpoints.ts), wie der Name gleich für alle Leitungen desselben Ausgangs */
  halt?: { op: '>' | '≥' | '<' | '≤'; value: number };
}
export const SOLVERS = { ode45: 'Dormand-Prince (ode45), variabel', rk4: 'Runge-Kutta (ode4)', heun: 'Heun (ode2)', euler: 'Euler (ode1)' };
export type Solver = keyof typeof SOLVERS;
export const DASHES = { solid: 'durchgezogen', dashed: 'gestrichelt', dotted: 'gepunktet' };
export type ShapeType = 'text' | 'line' | 'rect';
/** Grafik im Diagramm. Linie: von (x, y) nach (x+w, y+h). Farben als #rrggbb, ohne fill ist ein Rechteck durchsichtig.
 *  title: Überschrift eines Rechtecks oben links (Bereich wie „Regler“, „Regelstrecke“) */
export interface Shape {
  type: ShapeType; x: number; y: number; w: number; h: number; color: string;
  text?: string; size?: number; bold?: boolean; italic?: boolean;
  width?: number; dash?: keyof typeof DASHES; arrow?: boolean; fill?: string; title?: string;
}
export interface Diagram { blocks: BlockInstance[]; lines: Line[]; shapes?: Shape[] }
export interface Model extends Diagram {
  /** Infinity (in der Datei "inf"): bis Stopp, nur mit Gerät oder in Echtzeit */
  stopTime: number;
  /** Schrittweite der festen Solver; bei ode45 das Raster für Ausgaben und diskrete Blöcke */
  step: number; solver?: Solver;
  /** ode45: relative Toleranz (Vorgabe 1e-3) */
  relTol?: number;
  /** ode45: größte Schrittweite (MaxStep), Vorgabe: die Schrittweite des Rasters */
  maxStep?: number;
  /** ode45: Nulldurchgänge erkennen (Schaltzeitpunkte von Relais, Schalter, Sättigung genau treffen), fehlt: ja */
  zeroCrossing?: boolean;
  /** Stoppzeit inf: so viele Sekunden bleiben erhalten (Ringpuffer, Vorgabe BUFFER_S) */
  buffer?: number;
  /** Läufe mit Hardware (Echtzeit, Auf Gerät, Aufzeichnen) enden erst mit Stopp oder einem Block „Trigger Stop“/„Simulation beenden“; fehlt: ja.
   *  false: auch dort gilt die Stoppzeit. Die Simulation im Browser rechnet immer bis zur Stoppzeit */
  untilStop?: boolean;
  /** Board für die Hardware-Blöcke (engine/boards.ts), fehlt: ESP32-S3. Gilt, solange kein Gerät verbunden ist */
  board?: string;
  /** Endzustand nach dem Lauf als SimState in diese Workspace-Variable legen (wie „Final states“ in Simulink), fehlt: nicht speichern */
  finalStateVar?: string;
  /** Lauf beginnt mit dem Zustand aus dieser Workspace-Variable (SimState) und rechnet bis zur Stoppzeit weiter */
  initialStateVar?: string;
  /** Nur für den Kern, nicht in der Datei: Anfangszustand als JSON und ob der Endzustand gebraucht wird */
  initialState?: string;
  saveFinalState?: boolean;
}
export const BUFFER_S = 60;
/** Wie viele Schritte ein Lauf höchstens behält: bei Stoppzeit inf die letzten buffer Sekunden, sonst alle */
export const keptSteps = (m: Model) => (m.stopTime === Infinity ? Math.round((m.buffer ?? BUFFER_S) / m.step) + 1 : Infinity);
