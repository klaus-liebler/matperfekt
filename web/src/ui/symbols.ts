// Blocksymbole für Diagramm und Bibliothek. Größen sind Vielfache von 20, damit die Ports auf dem Raster liegen.
import { portsOf } from '../engine/submodel';
import type { Diagram, Mask } from '../engine/model';
import { inputsOf, outputsOf, resolve, type BlockType, type ParamValue } from '../engine/block';
import { obdPidOf, rootsPoly } from '../engine/library';
import { i2cChip } from '../engine/sensors';
import { fiabActuator, fiabSensor } from '../engine/fiab';
import { signalPolyline } from '../engine/signal-editor';
import { onCircle, sumAngles, sumPorts, sumSigns } from '../engine/sum-round';

/** Port in Koordinaten des Symbols (u, v) mit Richtung nach außen (du, dv); für Blöcke, deren Ports nicht links und rechts sitzen */
export interface PortSpot { u: number; v: number; du: number; dv: number }
/** ports: eigene Lage der Ports (sonst Eingänge links, Ausgänge rechts); square: Größe bleibt quadratisch (runder Summierer) */
export interface Look { w: number; h: number; ni: number; no: number; svg: string; ports?: { in: PortSpot[]; out: PortSpot[] }; square?: boolean }

export const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
/** Abstand der Ports: 20, um die Mitte verteilt */
export const portY = (n: number, i: number, h: number) => h / 2 + (i - (n - 1) / 2) * 20;

const shown = (v: ParamValue): string => (typeof v === 'string' ? v : Array.isArray(v) ? `[${v.slice(0, 4).map(shown).join(' ')}${v.length > 4 ? ' …' : ''}]` : String(+v.toPrecision(4)));
const cut = (s: string, n = 24) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
const width = (chars: number, min = 60) => Math.max(min, Math.ceil((chars * 6.6 + 16) / 20) * 20);
const text = (x: number, y: number, s: string, cls = '') => `<text x="${x}" y="${y}" text-anchor="middle"${cls && ` class="${cls}"`}>${esc(s)}</text>`;

const SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹';
function poly(v: ParamValue, name: string, x = 's'): string {
  if (!Array.isArray(v)) return typeof v === 'string' ? `${v}(${x})` : shown(v);
  const n = v.length - 1;
  return v.map((k, i) => {
    const e = n - i;
    return k === 0 ? '' : (e && k === 1 ? '' : e && k === -1 ? '-' : shown(k)) + (e ? x : '') + (e > 1 ? [...String(e)].map(d => SUP[+d]).join('') : '');
  }).filter(Boolean).join('+').replace(/\+-/g, '−') || name;
}

/** Kurven in einem Feld von 32 × 24, Achsen blass dahinter */
const curve = (d: string, axes = 'M16 1V23M1 12H31') => ({ d, axes });
const CURVES: Record<string, { d: string; axes: string }> = {
  Sine: curve('M2 12C6 -4 12 -4 16 12S26 28 30 12', 'M2 1V23M1 12H31'),
  Step: curve('M3 20H15V5H30', 'M3 1V23M1 22H31'),
  Ramp: curve('M3 20H10L29 4', 'M3 1V23M1 22H31'),
  Pulse: curve('M3 20V6H10V20H17V6H24V20H30', 'M1 22H31'),
  Noise: curve('M2 13L5 6L8 17L11 9L14 20L17 5L20 14L23 8L26 18L30 10'),
  Saturation: curve('M3 19H10L22 5H29'),
  DeadZone: curve('M4 20L11 12H21L28 4'),
  ThreePoint: curve('M3 21H9V12H23V3H29M7 21V12M21 12V3'),
  Preload: curve('M3 20L15 14V10L29 4', 'M15 1V23M1 12H31'),
  ActuatorRate: curve('M3 20H8L20 5H29', 'M3 1V23M1 22H31'),
  ActuatorMotor: curve('M3 20H8L15 12H20L27 5H30', 'M3 1V23M1 22H31'),
  Relay: curve('M3 19H21V5H29M11 19V5H21'),
  RepeatingSequence: curve('M3 20L12 5V20L21 5V20L30 5', 'M3 1V23M1 22H31'),
  PwmGenerator: curve('M3 20V6H7V20H13V6H21V20H24V6H29', 'M1 22H31'),
  Quantizer: curve('M4 20H9V16H14V12H19V8H24V4H29'),
  Backlash: curve('M5 20L17 6H27M3 20H13L25 6'),
  RateLimiter: curve('M4 21L13 5H19L28 21'),
  AdcSampling: curve('M3 20H9V15H15V10H21V5H30', 'M3 22C10 19 20 8 30 2M1 23H31'),
  RateTransition: curve('M3 19H8V13H13V7H18V3H30', 'M2 22H31'),
  ZOH: curve('M3 19H10V13H17V7H24V3H30', 'M2 22H31'),
  AsymPT1: curve('M3 20H7C9 6 11 4 15 4H17C21 18 24 20 30 20', 'M3 1V23M1 22H31'),
  Monoflop: curve('M3 20H8V6H22V20H30', 'M1 22H31'),
};
/** Verlauf einer Kennlinie als Pfad in einem Feld w × h (Stützpunkte; bei Text oder Fehlern eine Beispielkurve) */
export function curvePath(x: ParamValue, y: ParamValue, w = 32, h = 24, step = false): string {
  if (!Array.isArray(x) || !Array.isArray(y) || x.length < 2 || x.length !== y.length || !x.concat(y).every(Number.isFinite)) return 'M2 20L10 18L18 9L30 4';
  const [x0, x1, y0, y1] = [Math.min(...x), Math.max(...x), Math.min(...y), Math.max(...y)];
  const px = (v: number) => +(1 + (v - x0) / ((x1 - x0) || 1) * (w - 2)).toFixed(1), py = (v: number) => +(h - 1 - (v - y0) / ((y1 - y0) || 1) * (h - 2)).toFixed(1);
  return 'M' + x.map((v, i) => step && i ? `${px(v)} ${py(y[i - 1])}L${px(v)} ${py(y[i])}` : `${px(v)} ${py(y[i])}`).join('L');
}

const fraction = (num: string, den: string) => {
  const a = cut(num), b = cut(den), w = width(Math.max(a.length, b.length));
  return { w, art: text(w / 2, 15, a) + `<path d="M${w / 2 - Math.max(a.length, b.length) * 3.3 - 3} 20H${w / 2 + Math.max(a.length, b.length) * 3.3 + 3}"/>` + text(w / 2, 33, b) };
};
const label = (s: string, cls = '') => { const c = cut(s), w = width(c.length); return { w, art: text(w / 2, 24, c, cls) }; };

const RELATION = ['==', '≠', '<', '≤', '>', '≥'];

/** Rechteck mit beschrifteten Ein- und Ausgängen (Flip-Flops); „>“ ist der Takteingang */
const pins = (ins: string[], outs: string[], h: number) => ({ w: 60,
  art: ins.map((s, i) => text(9, portY(ins.length, i, h) + 4 - (h - 40) / 2, s, 'small')).join('') + outs.map((s, i) => text(50, portY(outs.length, i, h) + 4 - (h - 40) / 2, s, 'small')).join('') });

/** Beschriftung der Eingänge w und y eines 2-DOF-Reglers */
const wy = (p: (name: string) => ParamValue, h: number) => (p('Eingang') === 1 ? text(8, portY(2, 0, h) + 4, 'w', 'small') + text(8, portY(2, 1, h) + 4, 'y', 'small') : '');

/** Symbole der physikalischen Blöcke (60 × 40), angelehnt an die Schaltzeichen */
const lead = '<path d="M2 20H14M46 20H58"/>';
const PHYS_ART: Record<string, (p: (name: string) => ParamValue) => string> = {
  ElectricalReference: () => '<path d="M2 20H30V12M18 12H42M22 18H38M26 24H34"/>',
  RotationalReference: () => '<path d="M2 20H24M24 10V30M24 12L32 6M24 20L32 14M24 28L32 22"/>',
  TranslationalReference: () => '<path d="M2 20H24M24 10V30M24 12L32 6M24 20L32 14M24 28L32 22"/>',
  Resistor: p => lead + '<rect x="14" y="14" width="32" height="12"/>' + text(30, 37, shown(p('R')), 'small'),
  Capacitor: p => '<path d="M2 20H27M33 20H58M27 10V30M33 10V30"/>' + text(30, 38, shown(p('C')), 'small'),
  Inductor: p => lead + '<path d="M14 20a4 4 0 0 1 8 0a4 4 0 0 1 8 0a4 4 0 0 1 8 0a4 4 0 0 1 8 0"/>' + text(30, 36, shown(p('L')), 'small'),
  VoltageSourceDC: p => lead + '<circle cx="30" cy="20" r="11"/><path d="M19 20H41"/>' + text(44, 12, '+', 'small') + text(30, 38, `${shown(p('U'))} V`, 'small'),
  CurrentSourceDC: p => lead + '<circle cx="30" cy="20" r="11"/><path d="M24 20H36M33 17L36 20L33 23"/>' + text(30, 38, `${shown(p('I'))} A`, 'small'),
  ControlledVoltageSource: () => lead + '<path d="M30 9L41 20L30 31L19 20Z M19 20H41"/>' + text(44, 12, '+', 'small'),
  ControlledCurrentSource: () => lead + '<path d="M30 9L41 20L30 31L19 20Z M24 20H36M33 17L36 20L33 23"/>',
  VoltageSensor: () => lead + '<circle cx="30" cy="20" r="11"/>' + text(30, 24, 'V'),
  CurrentSensor: () => lead + '<circle cx="30" cy="20" r="11"/>' + text(30, 24, 'A'),
  Diode: () => lead + '<path d="M22 12V28L36 20Z M36 12V28M14 20H22"/>',
  ElectricalSwitch: () => '<path d="M2 20H18L40 12M42 20H58"/><circle cx="18" cy="20" r="1.5"/><circle cx="42" cy="20" r="1.5"/>',
  Inertia: p => '<path d="M2 20H18"/><rect x="18" y="8" width="24" height="24" rx="3"/>' + text(30, 24, 'J') + text(30, 39, shown(p('J')), 'small'),
  Mass: p => '<path d="M2 20H18"/><rect x="18" y="8" width="24" height="24"/>' + text(30, 24, 'm') + text(30, 39, shown(p('m')), 'small'),
  RotationalSpring: p => lead + '<path d="M14 20L18 12L24 28L30 12L36 28L42 12L46 20"/>' + text(30, 38, shown(p('k')), 'small'),
  TranslationalSpring: p => lead + '<path d="M14 20L18 12L24 28L30 12L36 28L42 12L46 20"/>' + text(30, 38, shown(p('k')), 'small'),
  RotationalDamper: p => '<path d="M2 20H24M24 14V26M20 12H40M20 28H40M40 12V28M40 20H58"/>' + text(30, 38, shown(p('b')), 'small'),
  TranslationalDamper: p => '<path d="M2 20H24M24 14V26M20 12H40M20 28H40M40 12V28M40 20H58"/>' + text(30, 38, shown(p('b')), 'small'),
  RotationalFriction: () => lead + '<rect x="14" y="12" width="32" height="10"/><path d="M14 26H46" stroke-dasharray="3 2"/>',
  TranslationalFriction: () => lead + '<rect x="14" y="12" width="32" height="10"/><path d="M14 26H46" stroke-dasharray="3 2"/>',
  TorqueSource: () => lead + '<circle cx="30" cy="20" r="11"/>' + text(30, 24, 'τ'),
  AngularVelocitySource: () => lead + '<circle cx="30" cy="20" r="11"/>' + text(30, 24, 'ω'),
  ForceSource: () => lead + '<circle cx="30" cy="20" r="11"/>' + text(30, 24, 'F'),
  VelocitySource: () => lead + '<circle cx="30" cy="20" r="11"/>' + text(30, 24, 'v'),
  RotationalMotionSensor: () => text(30, 18, 'ω φ', 'small') + '<path d="M18 26H42"/>',
  TranslationalMotionSensor: () => text(30, 18, 'v x', 'small') + '<path d="M18 26H42"/>',
  TorqueSensor: () => lead + '<rect x="18" y="10" width="24" height="20"/>' + text(30, 24, 'τ'),
  ForceSensor: () => lead + '<rect x="18" y="10" width="24" height="20"/>' + text(30, 24, 'F'),
  Gear: p => '<circle cx="22" cy="20" r="8"/><circle cx="40" cy="20" r="12"/>' + text(30, 39, `n = ${shown(p('Uebersetzung'))}`, 'small'),
  WheelAxle: () => '<circle cx="30" cy="18" r="11"/><circle cx="30" cy="18" r="2"/><path d="M14 31H46"/>',
  DCMotor: () => '<circle cx="30" cy="20" r="12"/>' + text(30, 25, 'M') + text(8, 14, '+', 'small') + text(8, 34, '−', 'small'),
  PhysicalNode: () => '<path d="M2 20H58"/><circle cx="30" cy="20" r="3" class="fill"/>',
  Clutch: () => '<path d="M2 20H24M36 20H58M24 10V30M36 10V30M27 10V30M33 10V30"/>',
  Brake: () => '<path d="M2 20H22M22 10V30M28 10V30"/><rect x="30" y="12" width="10" height="16"/><path d="M40 20H48M48 12V28M48 14L54 10M48 22L54 18M48 28L54 24"/>',
  Gearbox: () => '<path d="M2 20H14M46 20H58"/><rect x="14" y="8" width="32" height="24"/><path d="M22 12V28M30 16V28M38 20V28"/>',
  Tire: p => '<circle cx="24" cy="20" r="12"/><circle cx="24" cy="20" r="5"/><path d="M8 33H58M2 20H12"/>' + text(46, 18, `r ${shown(p('Radius'))}`, 'small'),
  VehicleBody: p => '<path d="M2 20H8M8 26V18L16 18L22 11H38L46 18H54V26Z"/><circle cx="18" cy="27" r="4"/><circle cx="44" cy="27" r="4"/>' + text(31, 39, `${shown(p('Masse'))} kg`, 'small'),
  ElectricMotor: () => '<circle cx="30" cy="20" r="12"/>' + text(30, 25, 'M') + '<path d="M2 20H18M24 10L36 30" class="axes"/>',
  HydraulicReference: () => '<path d="M2 10H30V26M20 18V30H40V18"/>',
  HydraulicPressureSource: p => lead + '<circle cx="30" cy="20" r="11"/>' + text(30, 24, 'p') + text(30, 39, `${shown(p('p'))} bar`, 'small'),
  ControlledPressureSource: () => lead + '<path d="M30 9L41 20L30 31L19 20Z"/>' + text(30, 24, 'p', 'small'),
  HydraulicFlowSource: p => lead + '<circle cx="30" cy="20" r="11"/>' + text(30, 24, 'Q') + text(30, 39, `${shown(p('Q'))} L/min`, 'small'),
  ControlledHydraulicFlowSource: () => lead + '<path d="M30 9L41 20L30 31L19 20Z"/>' + text(30, 24, 'Q', 'small'),
  PressureSensor: () => lead + '<circle cx="30" cy="20" r="11"/><path d="M30 20L36 13"/>',
  HydraulicFlowSensor: () => lead + '<rect x="18" y="10" width="24" height="20"/>' + text(30, 24, 'Q'),
  Orifice: p => '<path d="M2 20H58M24 11Q30 20 24 29M36 11Q30 20 36 29"/>' + text(30, 39, `${shown(p('Flaeche'))} mm²`, 'small'),
  VariableOrifice: () => '<path d="M2 20H58M24 11Q30 20 24 29M36 11Q30 20 36 29M20 32L40 8M36 8H40V12"/>',
  HydraulicPipe: p => '<path d="M2 20H58M14 16H46M14 24H46"/>' + text(30, 37, `Ø ${shown(p('Durchmesser'))} mm`, 'small'),
  HydraulicVolume: p => '<path d="M2 20H18"/><rect x="18" y="10" width="24" height="20" rx="8"/>' + text(30, 24, 'V', 'small') + text(30, 39, `${shown(p('Volumen'))} L`, 'small'),
  ReliefValve: p => '<path d="M2 20H16M44 20H58"/><rect x="16" y="8" width="28" height="24"/><path d="M20 28L38 12M38 16V12H34M44 14L48 16L44 18L48 20L44 22"/>' + text(30, 39, `${shown(p('Einstelldruck'))} bar`, 'small'),
  CheckValve: () => lead + '<circle cx="26" cy="20" r="5"/><path d="M38 12L31 20L38 28"/>',
  HydraulicPump: () => '<path d="M2 20H19M41 20H58"/><circle cx="30" cy="20" r="11"/><path d="M30 9L26 15H34Z" class="fill"/>',
  HydraulicMotor: () => '<path d="M2 20H19M41 20H58"/><circle cx="30" cy="20" r="11"/><path d="M30 15L26 9H34Z" class="fill"/>',
};

/** Mehrkörper: Beschriftung an den Ports (Höhe h), Mitte eines Blocks der Breite w */
const mbPins = (ins: string[], outs: string[], h: number, w: number) =>
  ins.map((s, i) => (s ? text(9, portY(ins.length, i, h) + 4 - (h - 40) / 2, s, 'small') : '')).join('')
  + outs.map((s, i) => (s ? text(w - 9, portY(outs.length, i, h) + 4 - (h - 40) / 2, s, 'small') : '')).join('');
const MB_FILL = ['#94a3b8', '#3b82f6', '#ef4444', '#22c55e', '#eab308', '#f97316']; // wie MB_COLORS in engine/library.ts
const MB_ART: Record<string, (p: (name: string) => ParamValue, h: number) => { w: number; art: string }> = {
  MbWorld: () => ({ w: 60, art: '<path d="M24 6V34M24 8L16 2M24 16L16 10M24 24L16 18M24 32L16 26M24 20H58"/>' + text(42, 36, 'Welt', 'small') }),
  MbTransform: p => {
    const v = p('Verschiebung'), deg = Number(p('Winkel')) || 0, ax = p('Drehachse');
    return { w: 80, art: '<path d="M8 28L22 12M22 12L16 13M22 12L21 18"/>' + text(50, deg ? 17 : 24, cut(shown(v), 13), 'small') + (deg ? text(50, 32, cut(`${shown(deg)}° um ${shown(ax)}`, 13), 'small') : '') };
  },
  MbSolid: p => {
    const f = Number(p('Form')) || 0, c = MB_FILL[Number(p('Farbe')) || 0] ?? MB_FILL[0], st = `style="fill:${c};fill-opacity:.55"`;
    const art = f === 2 ? `<circle cx="30" cy="20" r="11" ${st}/>`
      : f === 1 ? `<path ${st} d="M21 12V28A9 3.5 0 0 0 39 28V12A9 3.5 0 0 0 21 12Z"/><ellipse cx="30" cy="12" rx="9" ry="3.5"/>`
        : `<path ${st} d="M19 15H35V31H19ZM19 15L25 9H41V25L35 31M35 15L41 9"/>`;
    return { w: 60, art };
  },
  MbRevolute: (_p, h) => ({ w: 60, art: mbPins(['τ', ''], ['q', 'q̇', ''], h, 60) + '<circle cx="30" cy="20" r="7"/><path d="M38 12A11 11 0 1 1 22 12M22 12L22 7M22 12L17 12"/>' }),
  MbPrismatic: (_p, h) => ({ w: 60, art: mbPins(['F', ''], ['q', 'q̇', ''], h, 60) + '<rect x="18" y="14" width="24" height="12"/><path d="M14 20H46M42 16L46 20L42 24"/>' }),
  MbSensor: (_p, h) => ({ w: 60, art: mbPins([''], ['x', 'y', 'z'], h, 60) + '<circle cx="26" cy="20" r="6"/><path d="M26 10V30M16 20H36"/>' }),
  MbForce: (_p, h) => ({ w: 60, art: mbPins(['Fx', 'Fy', 'Fz', ''], [], h, 60) + '<path d="M28 20H50M44 15L50 20L44 25"/>' }),
  // Hydraulik nach DIN ISO 1219 vereinfacht: drei Schaltstellungen, Zylinder mit Stange
  DirectionalValve43: (_p, h) => ({ w: 80, art: mbPins(['u', 'P', 'T'], ['A', 'B'], h, 80)
    + '<path d="M16 10H64V30H16ZM32 10V30M48 10V30"/><path d="M20 28L28 12M26 13L28 12L28 15M28 28L20 12M20 15L20 12L22 13M38 12V18M36 18H42M42 12V18M52 12L60 28M60 25L60 28L58 27M60 12L52 28M52 25L52 28L54 27"/>' }),
  Differential: (_p, h) => ({ w: 60, art: mbPins([''], ['l', 'r'], h, 60) + '<circle cx="28" cy="20" r="10"/><path d="M2 20H18M28 10V30M38 10H50M38 30H50"/>' }),
  Engine: (_p, h) => ({ w: 60, art: mbPins(['u', ''], ['n', 'P'], h, 60) + '<rect x="16" y="12" width="22" height="16"/><path d="M20 12V7H34V12M38 16H42V24H38"/>' }),
  DoubleActingCylinder: (_p, h) => ({ w: 60, art: mbPins(['A', 'B'], ['', ''], h, 60) + '<rect x="14" y="10" width="28" height="20"/><path d="M26 10V30M26 20H54"/>' }),
  SingleActingCylinder: (_p, h) => ({ w: 60, art: mbPins(['A'], ['', ''], h, 60) + '<rect x="14" y="10" width="28" height="20"/><path d="M26 10V30M26 20H54M30 13L33 27L36 13L39 27"/>' }),
};

/** Form und Inhalt. outline: Umriss statt des Rechtecks */
function draw(bt: BlockType, p: (name: string) => ParamValue, h: number): { w: number; art: string; outline?: string; round?: boolean; bar?: boolean } {
  if (MB_ART[bt.type]) return MB_ART[bt.type](p, h);
  if (bt.physical && PHYS_ART[bt.type]) return bt.type === 'PhysicalNode' ? { w: 30, art: '<circle cx="15" cy="20" r="3"/>' } : { w: 60, art: PHYS_ART[bt.type](p) };
  if (bt.type === 'Lookup') return { w: 60, art: `<g transform="translate(14,8)"><path class="axes" d="M1 23H31M1 1V23"/><path d="${curvePath(p('X'), p('Y'), 32, 24, p('Interpolation') === 1)}"/></g>` };
  if (bt.type === 'SignalEditor') {
    let d = 'M3 20L10 20L13 6L22 6L25 20H30';
    try {
      const t = p('Zeiten'), y = p('Werte');
      if (Array.isArray(t) && Array.isArray(y)) { const s = signalPolyline(t, y, p('Interpolation') === 1, Number(p('Ende'))); d = curvePath(s.x, s.y, 32, 24); }
    } catch { /* ungültige Punkte: Beispielkurve */ }
    return { w: 60, art: `<g transform="translate(14,8)"><path class="axes" d="M1 1V23M1 22H31"/><path d="${d}"/></g>` };
  }
  const c = CURVES[bt.type];
  if (c) return { w: 60, art: `<g transform="translate(14,8)"><path class="axes" d="${c.axes}"/><path d="${c.d}"/></g>` };
  switch (bt.type) {
    case 'Constant': return label(shown(p('Wert')));
    case 'Clock': return { w: 40, art: '<circle cx="20" cy="20" r="11"/><path d="M20 13V20L25 23"/>' };
    case 'Gain': {
      const k = shown(p('K')); // zu lange Werte stehen nur in den Eigenschaften
      return { w: 40, art: text(15, 24, k.length > 4 ? '-K-' : k, k.length > 2 ? 'small' : ''), outline: 'M0 0L40 20L0 40z' };
    }
    case 'Sum': {
      const sign = (v: ParamValue) => (+shown(v) < 0 ? '−' : '+'), third = +shown(p('Vorzeichen3')) || 0;
      const signs = ['+', sign(p('Vorzeichen2')), ...(third ? [sign(third)] : [])];
      return { w: 40, art: signs.map((s, i) => text(12, portY(signs.length, i, h) + 4, s, 'sign')).join('') };
    }
    case 'MinMax': return label(p('Funktion') === 1 ? 'max' : 'min');
    case 'Divide': return { w: 40, art: text(12, 14, '×', 'small') + text(12, 34, '÷', 'small') + text(26, 25, '÷', 'big') };
    case 'RelationalOperator': return { w: 40, art: text(20, 25, RELATION[Number(p('Operator'))] ?? '?', 'big') };
    case 'CompareToConstant': return label(`${RELATION[Number(p('Operator'))] ?? '?'} ${cut(shown(p('Konstante')), 6)}`);
    // Funktionsnamen nach IEC 61131-3; NAND und NOR kennt die Norm nur als AND/OR mit Negationskreis am Ausgang
    case 'LogicalOperator': { const op = Number(p('Operator')), s = label(['AND', 'OR', 'XOR', 'AND', 'OR', 'NOT'][op] ?? '?');
      return op === 3 || op === 4 ? { ...s, art: s.art + `<circle cx="${s.w - 5}" cy="20" r="4"/>` } : s; }
    case 'ManualSwitch': { const down = p('Stellung') === 1;
      return { w: 40, art: `<path d="M4 10H12M4 30H12M28 20H36M${down ? '12 30' : '12 10'}L28 20"/><circle cx="12" cy="10" r="2"/><circle cx="12" cy="30" r="2"/>` }; }
    case 'MultiportSwitch': return { w: 40, art: text(20, 24, '#', 'small') };
    case 'Derivative': return fraction('du', 'dt');
    case 'StopSimulation': return { w: 40, art: '<path class="stop" d="M15 9H25L31 15V25L25 31H15L9 25V15Z"/>' + text(20, 23, 'STOP', 'tiny') };
    case 'Terminator': return { w: 30, art: '<path d="M4 20H14M14 12V28M18 15V25M22 18V22"/>' };
    case 'Comparator': return { w: 40, art: text(12, 14, 'w', 'small') + text(12, 34, 'x', 'small') + text(28, 24, '−', 'sign') };
    case 'Spectrum': return { w: 40, art: `<rect x="7" y="${h / 2 - 12}" width="26" height="18" class="screen"/><path d="M11 ${h / 2 + 4}V${h / 2 - 2}M15 ${h / 2 + 4}V${h / 2 - 8}M19 ${h / 2 + 4}V${h / 2}M23 ${h / 2 + 4}V${h / 2 + 1}M27 ${h / 2 + 4}V${h / 2 + 2}"/>` };
    case 'Display': return { w: 90, art: '<rect x="5" y="9" width="80" height="22" rx="2" class="screen"/>' };
    case 'Bargraph': return { w: 40, art: '<rect x="12" y="5" width="16" height="30" class="screen"/>' };
    case 'Lamp': return { w: 40, art: '<circle cx="20" cy="20" r="11"/>' };
    case 'TriggerStart': case 'TriggerStop': {
      const edge = ['M8 28H16V12H24', 'M8 12H16V28H24', 'M6 28H12V12H18V28H24'][p('Flanke') as number] ?? '', start = bt.type === 'TriggerStart';
      return { w: 60, art: `<path d="${edge}"/>` + (start ? '<path d="M34 12V28L48 20z"/>' : '<rect x="35" y="13" width="13" height="14"/>') };
    }
    // Mit drei Eingängen 60 hoch, die Zeichnung ist dann um 10 nach unten verschoben
    case 'RgbLed': return { w: 60, art: ['R', 'G', 'B'].map((c, i) => text(10, portY(3, i, h) - 6, c, 'small')).join('') + '<circle cx="38" cy="20" r="12"/>' };
    case 'Product': return { w: 40, art: text(21, 26, '×', 'big') };
    case 'Abs': return { w: 40, art: text(20, 24, '|u|') };
    case 'Sqrt': return { w: 40, art: '<path d="M8 21L11 19L15 28L19 12H31"/>' + text(25, 25, 'u') };
    case 'MathFcn': { const f = ['sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'exp', 'ln', 'log10', 'u²', '1/u', 'sign'][Number(p('Funktion'))] ?? '?'; return { w: 50, art: text(25, 24, f.length > 3 ? f : f + '(u)', f.length > 4 ? 'small' : '') }; }
    case 'Switch': return { w: 60, art: '<path d="M8 10H20M8 50H20M44 30H54M20 10L44 30"/><circle cx="20" cy="10" r="2"/><circle cx="20" cy="50" r="2"/>' + text(19, 34, `≥${cut(shown(p('Schwelle')), 5)}`, 'small') };
    case 'Integrator': return { ...fraction('1', 's'), w: 60 };
    case 'IntegratorLimited': { const f = fraction('1', 's'); return { w: 60, art: f.art + '<path class="axes" d="M44 9H54M44 35H54"/>' }; }
    case 'PT1': return fraction(shown(p('K')), `${shown(p('T'))}s+1`.replace(/^1s/, 's'));
    case 'PT1T2': return fraction(shown(p('K')), `(${shown(p('T1'))}s+1)(${shown(p('T2'))}s+1)`);
    case 'PT2': return { w: 60, art: '<g transform="translate(14,8)"><path class="axes" d="M1 23H31M1 1V23"/><path d="M1 22C6 22 7 2 12 2S17 14 21 11S27 8 31 9"/></g>' };
    case 'DT1': return fraction(`${shown(p('K'))}s`.replace(/^1s/, 's'), `${shown(p('T'))}s+1`.replace(/^1s/, 's'));
    case 'ZeroPole': {
      const v = (n: string) => { const x = p(n); return Array.isArray(x) ? x : []; };
      return fraction(poly(rootsPoly(v('Nullstellen'), v('Nullstellen_Im')).map(c => c * Number(p('K'))), '0'), poly(rootsPoly(v('Pole'), v('Pole_Im')), '0'));
    }
    case 'StateSpace': return { w: 70, art: text(35, 17, 'ẋ=Ax+Bu', 'small') + text(35, 31, 'y=Cx+Du', 'small') };
    case 'DiscreteStateSpace': return { w: 90, art: text(45, 17, 'x(k+1)=Ax+Bu', 'small') + text(45, 31, 'y(k)=Cx+Du', 'small') };
    case 'KalmanFilter': return { w: 80, art: text(40, 17, 'Kalman', 'small') + text(40, 31, 'x̂[k|k]', 'small') };
    case 'CsFunction': return { w: 80, art: text(40, 17, 'C#', 'small') + text(40, 31, 'y = f(u, t)', 'small') };
    case 'Mpc': return { w: 80, art: text(40, 17, 'MPC', 'small') + text(40, 31, 'min J(Δu)', 'small') };
    case 'Luenberger': return { w: 80, art: text(40, 17, 'Beobachter', 'small') + text(40, 31, 'x̂′=Ax̂+Bu+L·e', 'small') };
    case 'RecursiveArx': return { w: 80, art: text(40, 17, 'RLS', 'small') + text(40, 31, `ARX ${p('na')}·${p('nb')}·${p('nk')}`, 'small') };
    case 'DiscreteTransferFcn': return fraction(poly(p('Zaehler'), '0', 'z'), poly(p('Nenner'), '0', 'z'));
    case 'Goto': return label(`[${cut(String(p('Name')), 10)}]`);
    case 'From': return label(`[${cut(String(p('Name')), 10)}]`);
    case 'TransferFcn': return fraction(poly(p('Zaehler'), '0'), poly(p('Nenner'), '0'));
    case 'PID': case 'PIDT1': {
      const ideal = p('Struktur') === 1, i = p('I_aktiv') !== 0 && (ideal || p('Ki') !== 0), d = p('D_aktiv') !== 0 && p(ideal ? 'Tv' : 'Kd') !== 0;
      return { w: 60, art: wy(p, h) + text(32, 18, `P${i ? 'I' : ''}${d ? bt.type.slice(2) : ''}`) + text(32, 32, ideal ? 'ideal' : 'parallel', 'small') };
    }
    case 'SubIn': case 'SubOut': return { w: 40, art: text(20, 24, shown(p('Nummer'))), outline: 'M10 10H30A10 10 0 0 1 30 30H10A10 10 0 0 1 10 10z' };
    case 'LeadLag': { const k = shown(p('K')); const ts = (n: string) => `${shown(p(n))}s+1`.replace(/^1s/, 's'); return fraction(k === '1' ? ts('T1') : `${k}(${ts('T1')})`, ts('T2')); }
    case 'Allpass': return p('Ordnung') === 1 ? fraction('1−2DTs+T²s²', '1+2DTs+T²s²') : fraction(`1−${shown(p('T'))}s`, `1+${shown(p('T'))}s`);
    case 'IndustrialPID': return { w: 70, art: text(35, 17, `PID ${p('Betriebsart') === 1 ? 'H' : 'A'}`) + text(35, 32, `w=${cut(shown(p('Sollwert')), 7)}`, 'small') };
    case 'RSFlipFlop': { const sr = p('Vorrang') === 1, f = pins(sr ? ['S1', 'R'] : ['S', 'R1'], ['Q1', 'Q̄'], h); return { ...f, art: f.art + text(30, 24, sr ? 'SR' : 'RS') }; }
    case 'DFlipFlop': return pins(['D', '>'], ['Q', 'Q̄'], h);
    case 'JKFlipFlop': return pins(['J', 'K', '>'], ['Q', 'Q̄'], h);
    case 'TON': case 'TOF': case 'TP': return { w: 70, art: text(35, 15, bt.type) + text(9, portY(1, 0, h) + 4 - (h - 40) / 2, 'IN', 'small')
      + text(58, portY(2, 0, h) + 4 - (h - 40) / 2, 'Q', 'small') + text(57, portY(2, 1, h) + 4 - (h - 40) / 2, 'ET', 'small') + text(35, 33, `PT=${cut(shown(p('PT')), 6)}`, 'small') };
    case 'EdgeDetect': return { w: 80, art: text(13, 24, 'CLK', 'small') + text(71, 24, 'Q', 'small') + text(42, 12, ['R_TRIG', 'F_TRIG', 'R/F_TRIG'][Number(p('Flanke'))] ?? 'R_TRIG', 'small')
      + `<path class="axes" d="${['M30 32H40V24H44V32H54', 'M30 24H40V32H44V24H54', 'M30 32H36V24H40V32H46V24H54'][Number(p('Flanke'))] ?? 'M30 32H40V24H44V32H54'}"/>` };
    case 'CTU': case 'CTD': case 'CTUD': {
      const ins = bt.type === 'CTU' ? ['CU', 'R'] : bt.type === 'CTD' ? ['CD', 'LD'] : ['CU', 'CD', 'R', 'LD'], outs = bt.type === 'CTUD' ? ['QU', 'QD', 'CV'] : ['Q', 'CV'];
      const label = (names: string[], x: number) => names.map((s, i) => text(x, portY(names.length, i, h) + 4 - (h - 40) / 2, s, 'small')).join('');
      return { w: 80, art: label(ins, 11) + label(outs, 68) + text(39, 15, bt.type) + text(39, 33, `PV=${cut(shown(p('PV')), 5)}`, 'small') };
    }
    case 'Counter': return { w: 60, art: text(30, 18, p('Richtung') === 1 ? 'n−1' : 'n+1', 'small') + text(30, 32, 'Zähler', 'small') };
    case 'StateChart': {
      const names = [...String(p('Diagramm')).matchAll(/^\s*([A-Za-zÄÖÜäöüß_]\w*)\s*:\s*$/gm)].map(m => m[1]).filter(n => !/^(entry|en|during|du|exit|ex)$/.test(n));
      return { w: 90, art: '<rect class="axes" x="10" y="9" width="26" height="13" rx="5"/><rect class="axes" x="54" y="9" width="26" height="13" rx="5"/><path class="axes" d="M36 15.5H52M49 13L53 15.5L49 18"/>'
        + text(45, 34, names.length ? cut(names.slice(0, 3).join(' · '), 16) : 'Automat', 'small') };
    }
    case 'FuzzyLogic': {
      // Namen der Ein- und Ausgänge an den Ports, in der Mitte drei Dreiecke (Zugehörigkeitsfunktionen)
      const names = (kind: string) => [...String(p('Regler')).matchAll(new RegExp(`^\\s*${kind}\\s+([\\p{L}_][\\p{L}\\p{N}_]*)`, 'gimu'))].map(m => cut(m[1], 4));
      const ins = names('input'), outs = names('output');
      const tri = '<path class="axes" d="M28 26L34 14L40 26M34 26L40 14L46 26M40 26L46 14L52 26"/>';
      if (!ins.length || !outs.length) return { w: 80, art: tri + text(40, 34, 'Fuzzy', 'small') };
      const at = (list: string[], x: number) => list.map((s, i) => text(x, portY(list.length, i, h) + 4 - (h - 40) / 2, s, 'small')).join('');
      return { w: 80, art: at(ins, 13) + at(outs, 67) + tri + text(40, 34, 'Fuzzy', 'small') };
    }
    case 'TruthTable': return { w: 60, art: '<path class="axes" d="M14 10H46V30H14ZM14 17H46M14 24H46M30 10V30"/>' };
    case 'SampleHold': return { w: 60, art: text(30, 24, 'S/H') + text(8, portY(2, 1, h) + 4, 's', 'small') };
    case 'Statistics': return label(['ū', 'RMS', 'σ', 'σ²'][Number(p('Funktion'))] ?? '?');
    case 'Extremum': return label(['max', 'min', 'Spitze-Spitze'][Number(p('Funktion'))] ?? '?', 'small');
    case 'PTn': return { w: 60, art: '<g transform="translate(14,8)"><path class="axes" d="M1 23H31M1 1V23"/><path d="M1 22C9 22 11 5 31 4"/></g>' + text(44, 32, 'n', 'small') };
    case 'TransportDelay': return { w: 60, art: '<path class="axes" d="M8 33H52"/><path d="M10 31H18V12H28M32 31H40V12H50"/>' };
    case 'UnitDelay': return { ...fraction('1', 'z'), w: 60 };
    case 'DiscretePID': {
      const i = p('Ki') !== 0, d = p('Kd') !== 0;
      return { w: 60, art: wy(p, h) + text(32, 18, `P${i ? 'I' : ''}${d ? 'D' : ''}`) + text(32, 32, 'z', 'small') };
    }
    case 'DiscreteIntegrator': return fraction(p('K') === 1 ? 'T' : `${shown(p('K'))}T`, 'z−1');
    case 'Mux': case 'Demux': return { w: 12, art: '', outline: `M2 0H10V${h}H2z`, bar: true };
    case 'XYGraph': return { w: 40, art: `<rect x="12" y="${h / 2 - 12}" width="23" height="18" class="screen"/><path d="M23.5 ${h / 2 - 3}m-7 0a7 5 0 1 0 14 0a7 5 0 1 0 -14 0"/><text class="small" x="3" y="${portY(2, 0, h) + 3}">x</text><text class="small" x="3" y="${portY(2, 1, h) + 3}">y</text>` };
    case 'Scope': return { w: 40, art: `<rect x="7" y="${h / 2 - 12}" width="26" height="18" class="screen"/><path d="M10 ${h / 2 - 1}L15 ${h / 2 - 8}L21 ${h / 2 + 2}L29 ${h / 2 - 6}"/>` };
    case 'ToWorkspace': return label(shown(p('Variable')));
    case 'FromWorkspace': return label(shown(p('Daten')));
    case 'Toggle': return { w: 80, art: '<g class="knob-art"><rect x="22" y="12" width="36" height="16" rx="8"/><circle cx="30" cy="20" r="5"/></g>' };
    case 'VariableValue': return { w: 160, art: '<g class="knob-art"><path d="M20 10H140M50 30H110"/><circle cx="60" cy="10" r="9"/></g>' };
    // Sensoren: Name des Chips links, Werte an den Ausgängen
    case 'I2cSensor': {
      const c = i2cChip(Number(p('Chip'))), n = c.values.length, off = 4 - (h - 40) / 2;
      return { w: 90, art: text(32, 20 + off - 4 + 4, cut(c.name.split(' (')[0].split(' / ')[0], 9), 'small') + text(32, 32 + off, 'I2C', 'small')
        + c.values.map((v, i) => text(78, portY(n, i, h) + off, v.name, 'small')).join('') };
    }
    case 'Ds18b20': return { w: 80, art: '<path d="M18 8V24"/><circle cx="18" cy="28" r="5"/>' + text(50, 18, 'DS18B20', 'small') + text(50, 32, pinText(p('Pin')), 'small') };
    case 'PowerMeter': return { w: 90, art: text(34, 18, 'USB', 'small') + text(34, 30, 'C2', 'small') + ['U', 'I', 'P'].map((n, i) => text(78, portY(3, i, h) + 4 - (h - 40) / 2, n, 'small')).join('') };
    case 'PulseIn': return { w: 80, art: '<circle cx="22" cy="20" r="11"/><path d="M22 20L29 13"/>' + text(57, 24, '1/min', 'small') };
    case 'EncoderIn': return { w: 80, art: '<circle cx="22" cy="20" r="11"/><path d="M22 9V13M33 20H29M22 31V27M11 20H15M22 20L28 14"/>' + text(57, 24, 'ENC', 'small') };
    case 'DigitalIn': case 'AnalogIn': return { w: 80, art: '<path d="M8 20H22M17 15L22 20L17 25M28 10H34V30H28"/>' + text(57, 24, `${bt.type === 'AnalogIn' ? 'AI' : 'DI'} ${pinText(p('Pin'))}`) };
    // Servo: Gehäuse mit Hebel
    case 'Servo': return { w: 80, art: text(26, 34, `S ${pinText(p('Pin'))}`, 'small') + '<rect x="12" y="10" width="30" height="14" rx="2"/><circle cx="34" cy="17" r="3"/><path d="M34 17L56 9M60 20H74M69 15L74 20L69 25"/>' };
    case 'DigitalOut': case 'PwmOut': return { w: 80, art: text(24, 24, `${bt.type === 'PwmOut' ? 'PWM' : 'DO'} ${pinText(p('Pin'))}`, bt.type === 'PwmOut' ? 'small' : '') + '<path d="M54 10H48V30H54M60 20H74M69 15L74 20L69 25"/>' };
    // CAN: Busleitung mit Abzweig, darunter der Name der Botschaft
    // Kennlinie messen: Treppe aus Stufen mit Messpunkten, darunter der Name
    case 'CharacteristicSweep': return { w: 100, art: '<path d="M20 26H32V20H44V15H56V12H68V10H80" stroke-dasharray="2 2"/><path d="M32 26C44 18 56 12 80 9"/>'
      + [[32, 26], [44, 20], [56, 15], [68, 12], [80, 10]].map(([x, y]) => `<circle cx="${x}" cy="${y - 1}" r="1.8"/>`).join('') + text(50, 36, 'Kennlinie', 'small') };
    case 'CanopenPdoReceive': case 'CanopenPdoSend': return { w: 100, art: text(50, 17, `CANopen ${bt.type === 'CanopenPdoSend' ? 'RPDO' : 'TPDO'}${shown(p('PDO'))}`, 'small') + text(50, 32, `Knoten ${shown(p('Knoten'))}`) };
    case 'CanopenSdoRead': return { w: 100, art: text(50, 17, 'CANopen SDO', 'small') + text(50, 32, `${shown(p('Knoten'))}: ${cut(shown(p('Objekt')), 9)}`) };
    case 'ObdPidRead': return { w: 100, art: text(50, 17, `OBD-PID ${cut(shown(p('PID')), 4)}`, 'small') + text(50, 32, cut(obdPidOf(p('PID'))?.name ?? '?', 15), 'small') };
    case 'CanReceive': case 'CanSend': return { w: 100, art: text(50, 17, `CAN ${bt.type === 'CanSend' ? 'senden' : 'empfangen'}${shown(p('Kanal')) ? ` (${cut(shown(p('Kanal')), 10)})` : ''}`, 'small') + text(50, 32, cut(shown(p('Botschaft')) || '(erste)', 14)) };
    default: return fiab(bt, h) ?? label(bt.label ?? bt.type);
  }
}
/** Factory in a Box: Name des Geräts, darunter klein „FiaB“; mehrere Ein- oder Ausgänge sind beschriftet */
function fiab(bt: BlockType, h: number): { w: number; art: string } | undefined {
  const s = fiabSensor(bt.type), a = fiabActuator(bt.type);
  if (!s && !a) return undefined;
  const ports = s ? s.values.map(v => v.name) : a!.inputs, off = 4 - (h - 40) / 2, names = ports.length > 1 ? ports : [];
  const title = (bt.label ?? bt.type).replace(/^FiaB /, '').replace(/ Istwerte$/, ''), tw = title.length * 5.4, pw = Math.max(0, ...names.map(n => n.length)) * 5.4;
  const w = Math.max(80, Math.ceil((tw + pw + 24) / 20) * 20), x = a ? pw + (w - pw) / 2 : (w - pw) / 2;
  const at = (y: number, n: string) => `<text class="small" x="${a ? 6 : w - 6}" y="${y}" text-anchor="${a ? 'start' : 'end'}">${esc(n)}</text>`;
  return { w, art: text(x, 18, title, 'small') + text(x, 31, 'FiaB', 'small') + names.map((n, i) => at(portY(names.length, i, h) + off, n)).join('') };
}

/** Pin auf dem Block (gesetzt von look für das Board des Modells) */
let tagOf: (pin: number) => string = String;
const pinText = (v: ParamValue) => cut(typeof v === 'number' && Number.isInteger(v) ? tagOf(v) : shown(v), 4);

/** params: für die Beschriftung; numeric: ohne Ausdrücke, bestimmt die Zahl der Ports */
/** ports: als Eingang herausgeführte Parameter, sie kommen unter die eigenen Eingänge und tragen ihren Namen */
/** mask: Submodell mit Maske zeigt deren Text (Zeilen mit \n, {K} steht für den Wert des Maskenparameters K) statt der Portnamen */
/** pinTag: Pin, wie er auf dem Block steht (Board des Modells: D11, A0, PA6; ohne Angabe die Nummer) */
export function look(bt: BlockType, params: Record<string, ParamValue>, numeric = params, sub?: Diagram, ports?: string[], mask?: Mask, pinTag?: (pin: number) => string): Look {
  tagOf = pinTag ?? String;
  if (bt.type === 'Submodel') {
    const p = portsOf(sub), lines = mask?.text?.replace(/\{([\p{L}_][\p{L}\p{N}_]*)\}/gu, (all, n: string) => (n in params ? shown(params[n]) : all)).split('\n').map(s => cut(s, 30)).filter((s, i, all) => s || i < all.length - 1) ?? [];
    const [a, b] = [p.in, p.out].map(l => (mask ? [] : l.map(x => cut(x.id, 14))));
    const h = Math.max(60, Math.max(p.in.length, p.out.length) * 20 + 20, lines.length * 16 + 20);
    const len = (l: string[]) => Math.max(0, ...l.map(s => s.length)), w = mask ? width(len(lines), 100) : width((len(a) + len(b)) * 0.85 + 3, 100);
    const names = (l: string[], x: number, anchor: string) => l.map((s, i) => `<text class="small" x="${x}" y="${portY(l.length, i, h) + 4}" text-anchor="${anchor}">${esc(s)}</text>`).join('');
    const label = lines.map((s, i) => text(w / 2, h / 2 + (i - (lines.length - 1) / 2) * 16 + 4, s)).join('');
    // Maske: doppelter Rahmen unten rechts wie in Simulink
    const frame = mask ? `<path class="mask" d="M${w - 10} ${h + 3}H${w + 3}V${h - 10}"/>` : '';
    return { w, h, ni: p.in.length, no: p.out.length, svg: `<rect class="body" width="${w}" height="${h}" rx="2"/>${frame}<g class="art">${names(a, 8, 'start')}${names(b, w - 8, 'end')}${label}</g>` };
  }
  if (bt.type === 'SumRound') return sumRound(bt, params, numeric);
  let ni = 0, no = 0, extra: string[] = [];
  try { const r = resolve(bt, numeric, ports); ni = inputsOf(bt, r); no = outputsOf(bt, r); extra = r.ports ?? []; } catch { /* ungültige Parameter: Block ohne Ports */ }
  if (bt.type === 'SubIn') ni = 0;
  if (bt.type === 'SubOut') no = 0;
  const h = bt.type === 'VariableValue' ? 60 : Math.max(40, Math.max(ni, no) * 20);
  const d = draw(bt, name => params[name] ?? bt.params.find(q => q.name === name)?.default ?? '', h);
  const shape = d.outline ? `<path class="body${d.bar ? ' bar' : ''}" d="${d.outline}"/>` : `<rect class="body" width="${d.w}" height="${h}" rx="2"/>`;
  const labels = extra.map((s, i) => `<text class="small port-param" x="4" y="${portY(ni, ni - extra.length + i, h) + 3}">${esc(s)}</text>`).join('');
  return { w: d.w, h, ni, no, svg: `${shape}<g class="art"${h > 40 && bt.type !== 'Scope' && bt.type !== 'Switch' ? ` transform="translate(0,${h / 2 - 20})"` : ''}>${d.art}</g>${labels}` };
}

/** Runder Summierer: Kreis, Eingänge auf dem Umfang (engine/sum-round.ts), je Eingang das Vorzeichen innen daneben */
function sumRound(bt: BlockType, params: Record<string, ParamValue>, numeric: Record<string, ParamValue>): Look {
  const p: Record<string, ParamValue> = Object.fromEntries(bt.params.map(d => [d.name, d.default]));
  for (const [k, v] of Object.entries(numeric)) if (typeof v === 'number') p[k] = v;
  if (params.Operatoren !== undefined) p.Operatoren = params.Operatoren;
  let signs: number[] = [];
  try { signs = sumSigns(p.Operatoren); } catch { /* ungültig: Kreis ohne Eingänge, das Problem steht am Block */ }
  const d = 40, r = d / 2;
  const marks = sumAngles(p, signs.length).map((a, i) => { const q = onCircle(a, r, r - 9); return text(q.x, q.y + 4, signs[i] < 0 ? '−' : '+', 'sign'); }).join('');
  return { w: d, h: d, ni: signs.length, no: 1, ports: sumPorts(p, signs.length, d), square: true,
    svg: `<path class="body" d="M0 ${r}A${r} ${r} 0 1 0 ${d} ${r}A${r} ${r} 0 1 0 0 ${r}Z"/><g class="art">${marks}</g>` };
}
