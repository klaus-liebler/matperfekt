// Plot-Stile (*.mpstyle.json): Vorgaben für Farben, Linien, Achsen, Schrift und Legende von Diagrammen.
// Ein Stil nennt nur, was er ändert; alles andere erbt vom Standard (hell oder dunkel). Reihenfolge der Vorrangs:
// Standard < Stil-Dokument < Angaben im Skript (Plot-Farbe, Linienart, Grid(), Legend(…)). Vorbild: MATLABs Axes-
// und Line-Eigenschaften, Excels „Diagrammbereich formatieren“ und matplotlibs Stylesheets (docs/plot-style.md).
import { SERIES } from '@klaus-liebler/ui-shell/ui/colors.ts';
import type { Interpreter } from './mathtext';
import type { PlotSeries } from './scope';

/** Linienarten wie in MATLAB: durchgezogen, gestrichelt, gepunktet, Strich-Punkt, keine */
export type LineStyle = '-' | '--' | ':' | '-.' | 'none';
/** Marker wie in MATLAB: Kreis, Kreuz, Plus, Stern, Quadrat, Raute, Dreieck oben/unten, Punkt */
export type Marker = 'none' | 'o' | 'x' | '+' | '*' | 's' | 'd' | '^' | 'v' | '.';
export type TickDir = 'in' | 'out' | 'both' | 'none';
export type Corner = 'ne' | 'nw' | 'se' | 'sw';

export interface PlotStyle {
  name?: string;
  description?: string;
  /** Grundlage: hell (Standard) oder dunkel; ohne Angabe gilt der Umschalter „Dunkel“ im Scope */
  base?: 'light' | 'dark';
  colors?: {
    /** Farbreihenfolge der Linien (MATLAB ColorOrder, matplotlib axes.prop_cycle) */
    series?: string[];
    /** Diagrammbereich (ganzes Bild) und Zeichnungsfläche (innerhalb der Achsen), wie in Excel */
    background?: string; plotArea?: string;
    /** Titel, Legende, Punkte; Achsen, Teilstriche und Zahlen; Gitter; Nebengitter; Legendenhintergrund */
    text?: string; axis?: string; grid?: string; minorGrid?: string; legend?: string;
  };
  lines?: {
    /** Linienbreite in px (Vorgabe 2) */
    width?: number;
    /** Linienarten, wechseln nach allen Farben (MATLAB LineStyleOrder) */
    styles?: LineStyle[];
    /** Marker, wechseln wie die Linienarten; auf Linien höchstens etwa 25 je Linie */
    markers?: Marker[];
    /** Markergröße (Radius in px, Vorgabe 4) */
    markerSize?: number;
  };
  axes?: {
    /** Rahmen um die Zeichnungsfläche (MATLAB box); aus: nur linke und untere Achse */
    box?: boolean;
    /** Linienbreite von Achsen und Teilstrichen */
    lineWidth?: number;
    /** Teilstriche innen, außen, beidseitig, keine (MATLAB TickDir, Excel Hauptstrichtyp) */
    tickDir?: TickDir;
    /** Länge der Teilstriche in px */
    tickLength?: number;
    /** Hilfsstriche zwischen den Teilstrichen (Excel Hilfsstrichtyp, MATLAB XMinorTick) */
    minorTicks?: boolean;
    /** Hauptgitter und Nebengitter (MATLAB XGrid/XMinorGrid, Excel Haupt-/Hilfsgitternetz) */
    grid?: boolean; minorGrid?: boolean;
    gridStyle?: LineStyle; minorGridStyle?: LineStyle;
    gridWidth?: number;
    /** Deckkraft des Gitters 0…1 (MATLAB GridAlpha) */
    gridAlpha?: number;
    /** Luft um die Daten, Anteil des Wertebereichs (Vorgabe 0.08; 0 wie MATLABs axis tight) */
    padding?: number;
  };
  font?: {
    /** CSS-Schriftfamilie, z. B. "Arial, sans-serif" */
    family?: string;
    /** Zahlen an den Achsen; Titel; Achsenbeschriftungen; Legende (px) */
    size?: number; titleSize?: number; labelSize?: number; legendSize?: number;
    titleBold?: boolean;
    /** Formelsatz der Beschriftungen in Skript-Diagrammen (Vorgabe tex wie MATLAB) */
    interpreter?: 'tex' | 'latex' | 'none';
  };
  legend?: {
    show?: boolean; location?: Corner;
    /** Hintergrund hinter der Legende; Rahmenfarbe (fehlt: ohne Rahmen) */
    box?: boolean; frame?: string;
  };
  /** Sichtbare Elemente */
  show?: { title?: boolean; labels?: boolean; tickLabels?: boolean };
  /**
   * Zeichen- und Messwerkzeuge, soweit sie Inhalt des Diagramms sind und im Export stehen (Gerade, Waagrechte, Senkrechte,
   * Tangente, Schnittpunkte, Beschriftungen). Griffe und Fensterband sind Bedienhilfe: farbig, nur am Bildschirm.
   * Fehlt etwas, kommt es aus Text- und Hintergrundfarbe des Stils.
   */
  annotations?: {
    /** Linien und Schnittpunkte mit den Kurven */
    color?: string;
    /** Linienart von Geraden, Waagrechten und Senkrechten (Vorgabe durchgezogen); von Tangenten (Vorgabe gestrichelt) */
    lineStyle?: LineStyle; tangentStyle?: LineStyle;
    /** Linienbreite in px (Vorgabe 1.5) */
    lineWidth?: number;
    /** Schnittpunkte zweier Linien (Vorgabe Textfarbe) */
    marker?: string;
    /** Beschriftungen: Farbe, Schriftgröße in px (Familie aus font.family) */
    text?: string; fontSize?: number;
    /** Kästchen hinter den Beschriftungen (Vorgabe Hintergrundfarbe) und seine Deckkraft 0…1 (Vorgabe 0.85) */
    labelBackground?: string; labelAlpha?: number;
  };
}

/** Linienfarben auf dunklem Grund (Scope-Fenster) */
export const DARK_SERIES = ['#facc15', '#38bdf8', '#fb7185', '#4ade80', '#c084fc', '#fb923c', '#2dd4bf', '#e2e8f0'];
const LIGHT_COLORS = { grid: '#e3e6ec', fine: '#f0f2f5', label: '#667', text: '#334', empty: '#99a', legend: 'rgba(255,255,255,0.85)', series: SERIES as readonly string[] };
const DARK_COLORS: typeof LIGHT_COLORS = { grid: '#3b4252', fine: '#2a303c', label: '#aeb6c4', text: '#e5e7eb', empty: '#7b8494', legend: 'rgba(22,26,34,0.8)', series: DARK_SERIES };
/** Hintergrund dunkler Stile ohne eigene Angabe (wie das dunkle Scope) */
export const DARK_BACKGROUND = '#11151c';

/** Alles, was drawPlotOn zum Zeichnen braucht. Felder mit undefined: bisheriges Verhalten (je nach Gitter, Skript …) */
export interface Theme {
  dark: boolean;
  series: readonly string[]; text: string; label: string; grid: string; fine: string; empty: string; legend: string;
  background?: string; plotArea?: string;
  lineWidth: number; lineStyles: LineStyle[]; markers: Marker[]; markerSize: number;
  box?: boolean; axisWidth: number; tickDir?: TickDir; tickLength: number; minorTicks: boolean;
  showGrid?: boolean; minorGrid: boolean; gridStyle: LineStyle; minorGridStyle: LineStyle; gridWidth: number; padding: number;
  family: string; size: number; titleSize: number; labelSize: number; legendSize: number; titleWeight: string;
  interpreter?: Interpreter;
  legendShow?: boolean; legendLocation?: Corner; legendBox: boolean; legendFrame?: string;
  showTitle: boolean; showLabels: boolean; showTickLabels: boolean;
}

/** Stil auf den Standard legen. dark: Umschalter „Dunkel“, gilt, wenn der Stil keine Grundlage nennt */
export function resolveStyle(style?: PlotStyle | null, dark = false): Theme {
  const s = style ?? {}, isDark = s.base ? s.base === 'dark' : dark, d = isDark ? DARK_COLORS : LIGHT_COLORS;
  const c = s.colors ?? {}, l = s.lines ?? {}, a = s.axes ?? {}, f = s.font ?? {}, lg = s.legend ?? {}, sh = s.show ?? {};
  const size = f.size ?? 11, alpha = a.gridAlpha;
  const tint = (color: string) => (alpha === undefined ? color : withAlpha(color, alpha));
  return {
    dark: isDark,
    series: c.series?.length ? c.series : d.series, text: c.text ?? d.text, label: c.axis ?? d.label,
    grid: tint(c.grid ?? d.grid), fine: tint(c.minorGrid ?? d.fine), empty: d.empty, legend: c.legend ?? d.legend,
    // Ein dunkler Stil braucht seinen Hintergrund auch im Export (dort sonst weiß)
    background: c.background ?? (style && isDark ? DARK_BACKGROUND : undefined), plotArea: c.plotArea,
    lineWidth: l.width ?? 2, lineStyles: l.styles?.length ? l.styles : ['-'], markers: l.markers?.length ? l.markers : ['none'], markerSize: l.markerSize ?? 4,
    box: a.box, axisWidth: a.lineWidth ?? 1, tickDir: a.tickDir, tickLength: a.tickLength ?? 5, minorTicks: a.minorTicks ?? false,
    showGrid: a.grid, minorGrid: a.minorGrid ?? false, gridStyle: a.gridStyle ?? '-', minorGridStyle: a.minorGridStyle ?? ':', gridWidth: a.gridWidth ?? 1,
    padding: a.padding ?? 0.08,
    family: f.family ?? 'system-ui', size, titleSize: f.titleSize ?? size + 1, labelSize: f.labelSize ?? size, legendSize: f.legendSize ?? size,
    titleWeight: f.titleBold === false ? '' : '600', interpreter: f.interpreter,
    legendShow: lg.show, legendLocation: lg.location, legendBox: lg.box ?? true, legendFrame: lg.frame,
    showTitle: sh.title ?? true, showLabels: sh.labels ?? true, showTickLabels: sh.tickLabels ?? true,
  };
}

/** Farben und Linien der Zeichenwerkzeuge: Inhalt (ink, text, marker, halo, Linien, Schrift) und Bedienhilfe (control, selected, band) */
export interface AnnotationTheme {
  ink: string; text: string; marker: string; halo: string;
  width: number; lineDash: number[]; tangentDash: number[]; font: string; size: number;
  /** Griffe, Fensterband und Auswahl: immer farbig (Violett bzw. Pink, Auswahl orange bzw. gelb), nur am Bildschirm */
  control: string; selected: string; band: string; bandSelected: string; handleStroke: string;
}

/** Zeichenwerkzeuge im Stil; ohne Stil wie bisher */
export function resolveAnnotations(style?: PlotStyle | null, dark = false): AnnotationTheme {
  const t = resolveStyle(style, dark);
  const controls = {
    control: t.dark ? '#f472b6' : '#c026d3', selected: t.dark ? '#fde047' : '#ea580c',
    band: t.dark ? 'rgba(244,114,182,0.12)' : 'rgba(192,38,211,0.08)', bandSelected: t.dark ? 'rgba(253,224,71,0.12)' : 'rgba(234,88,12,0.08)',
    handleStroke: t.dark ? '#111' : 'white',
  };
  if (!style) {
    const text = t.dark ? '#f1f5f9' : '#1e293b';
    return { ...controls, ink: controls.control, text, marker: text, halo: t.dark ? 'rgba(17,21,28,0.85)' : 'rgba(255,255,255,0.85)',
      width: 1.5, lineDash: [], tangentDash: [7, 4], font: '11px system-ui', size: 11 };
  }
  const a = style.annotations ?? {}, width = a.lineWidth ?? 1.5, size = a.fontSize ?? Math.max(9, t.size), text = a.text ?? t.text;
  const back = a.labelBackground ?? t.background ?? (t.dark ? DARK_BACKGROUND : '#ffffff');
  return {
    ...controls, ink: a.color ?? t.text, text, marker: a.marker ?? text, halo: withAlpha(back, a.labelAlpha ?? 0.85),
    width, lineDash: dashOf(a.lineStyle ?? '-', width) ?? [], tangentDash: dashOf(a.tangentStyle ?? '--', width) ?? [7, 4],
    font: `${size}px ${t.family}`, size,
  };
}

/** Strichmuster einer Linienart für setLineDash, mit der Linienbreite skaliert; null: nicht zeichnen */
export function dashOf(style: LineStyle, width = 1): number[] | null {
  const k = Math.max(1, width / 2);
  switch (style) {
    case 'none': return null;
    case '--': return [6 * k, 4 * k];
    case ':': return [1.5 * k, 2.5 * k];
    case '-.': return [6 * k, 3 * k, 1.5 * k, 3 * k];
    default: return [];
  }
}

/** Kurzschreibweise wie MATLABs LineSpec: Farbe (r g b c m y k w), Linie (- -- : -.), Marker (o x + * s d ^ v .) in beliebiger Reihenfolge */
export interface LineSpec { color?: string; line?: LineStyle; marker?: Marker }
const SPEC_COLOR: Record<string, string> = { r: '#ff0000', g: '#00a000', b: '#0000ff', c: '#00bfbf', m: '#bf00bf', y: '#d4b000', k: '#000000', w: '#ffffff' };
/** undefined: keine LineSpec (z. B. "stairs", "bar" oder leer) */
export function parseLineSpec(spec?: string): LineSpec | undefined {
  if (!spec) return undefined;
  if (spec === 'dash') return { line: '--' }; // ältere Schreibweise
  const out: LineSpec = {};
  let rest = spec.trim();
  while (rest) {
    const line = /^(--|-\.|-|:)/.exec(rest);
    if (line) { if (out.line) return undefined; out.line = line[1] as LineStyle; rest = rest.slice(line[1].length); continue; }
    const ch = rest[0];
    if (SPEC_COLOR[ch] && !out.color) out.color = SPEC_COLOR[ch];
    else if ('ox+*sd^v.'.includes(ch) && !out.marker) out.marker = ch as Marker;
    else return undefined;
    rest = rest.slice(1);
  }
  // Nur Marker: ohne Linie (wie in MATLAB); nur Linie: ohne Marker
  if (out.marker && !out.line) out.line = 'none';
  if (out.line && !out.marker) out.marker = 'none';
  return out;
}

/** Farbnamen wie in MATLAB (Kürzel) und die häufigsten CSS-Namen, für Deckkraft als rgba */
const NAMED: Record<string, string> = {
  r: '#ff0000', g: '#00ff00', b: '#0000ff', k: '#000000', w: '#ffffff', y: '#ffff00', c: '#00ffff', m: '#ff00ff',
  red: '#ff0000', green: '#008000', blue: '#0000ff', black: '#000000', white: '#ffffff', yellow: '#ffff00', cyan: '#00ffff', magenta: '#ff00ff',
  gray: '#808080', grey: '#808080', orange: '#ffa500', brown: '#a52a2a', navy: '#000080', lime: '#00ff00', purple: '#800080',
};
/** Farbe mit Deckkraft (Patch, Gitter): #rgb, #rrggbb, rgb(…) und Namen; Unbekanntes bleibt deckend */
export function withAlpha(color: string, alpha: number): string {
  const named = NAMED[color.trim().toLowerCase()];
  if (named) color = named;
  if (alpha >= 1) return color;
  let m = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(color);
  if (m) return `rgba(${m.slice(1).map(h => parseInt(h + h, 16)).join(',')},${alpha})`;
  m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color);
  if (m) return `rgba(${m.slice(1).map(h => parseInt(h, 16)).join(',')},${alpha})`;
  m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i.exec(color);
  if (m) return `rgba(${m[1]},${m[2]},${m[3]},${alpha})`;
  return color;
}

// ---------- Schema: für Monacos Prüfung im Editor und für checkStyle (Skript-API, Dialog) ----------

const COLOR = { type: 'string', pattern: '^(#[0-9a-fA-F]{3,8}|(rgb|rgba|hsl|hsla)\\(.*\\)|[a-zA-Z]+)$', description: 'CSS-Farbe: #rrggbb, rgb(…), rgba(…) oder Name' };
const LINE = { enum: ['-', '--', ':', '-.', 'none'] };
const num = (minimum: number, maximum: number, description: string) => ({ type: 'number', minimum, maximum, description });
const obj = (description: string, properties: Record<string, unknown>) => ({ type: 'object', description, additionalProperties: false, properties });

/** JSON-Schema eines Plot-Stils (draft-07) */
export const PLOT_STYLE_SCHEMA = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  title: 'MatPerfekt Plot-Stil (*.mpstyle.json)',
  ...obj('Alle Angaben sind freiwillig; was fehlt, kommt vom Standard', {
    $schema: { type: 'string' },
    name: { type: 'string', description: 'Anzeigename' },
    description: { type: 'string' },
    base: { enum: ['light', 'dark'], description: 'Grundlage hell oder dunkel' },
    colors: obj('Farben', {
      series: { type: 'array', items: COLOR, minItems: 1, description: 'Farbreihenfolge der Linien' },
      background: COLOR, plotArea: COLOR, text: COLOR, axis: COLOR, grid: COLOR, minorGrid: COLOR, legend: COLOR,
    }),
    lines: obj('Linien', {
      width: num(0.25, 12, 'Linienbreite in px'),
      styles: { type: 'array', items: LINE, minItems: 1, description: 'Linienarten, wechseln nach allen Farben' },
      markers: { type: 'array', items: { enum: ['none', 'o', 'x', '+', '*', 's', 'd', '^', 'v', '.'] }, minItems: 1 },
      markerSize: num(1, 20, 'Markergröße (Radius in px)'),
    }),
    axes: obj('Achsen', {
      box: { type: 'boolean' }, lineWidth: num(0.25, 6, 'Achsen und Teilstriche'),
      tickDir: { enum: ['in', 'out', 'both', 'none'] }, tickLength: num(0, 20, 'px'), minorTicks: { type: 'boolean' },
      grid: { type: 'boolean' }, minorGrid: { type: 'boolean' }, gridStyle: LINE, minorGridStyle: LINE,
      gridWidth: num(0.25, 6, 'px'), gridAlpha: num(0, 1, 'Deckkraft des Gitters'), padding: num(0, 0.5, 'Luft um die Daten'),
    }),
    font: obj('Schrift', {
      family: { type: 'string' }, size: num(6, 40, 'px'), titleSize: num(6, 48, 'px'), labelSize: num(6, 40, 'px'), legendSize: num(6, 40, 'px'),
      titleBold: { type: 'boolean' }, interpreter: { enum: ['tex', 'latex', 'none'] },
    }),
    legend: obj('Legende', { show: { type: 'boolean' }, location: { enum: ['ne', 'nw', 'se', 'sw'] }, box: { type: 'boolean' }, frame: COLOR }),
    show: obj('Sichtbare Elemente', { title: { type: 'boolean' }, labels: { type: 'boolean' }, tickLabels: { type: 'boolean' } }),
    annotations: obj('Zeichen- und Messwerkzeuge im Diagramm und Export (Griffe bleiben farbig)', {
      color: COLOR, lineStyle: LINE, tangentStyle: LINE, lineWidth: num(0.25, 8, 'px'), marker: COLOR, text: COLOR,
      fontSize: num(6, 40, 'px'), labelBackground: COLOR, labelAlpha: num(0, 1, 'Deckkraft des Kästchens hinter Beschriftungen'),
    }),
  }),
} as const;

interface SchemaNode { type?: string; enum?: readonly unknown[]; properties?: Record<string, SchemaNode>; additionalProperties?: boolean; items?: SchemaNode; minItems?: number; minimum?: number; maximum?: number; pattern?: string }

/** Prüft einen Stil gegen PLOT_STYLE_SCHEMA; Fehler mit Pfad, leer: in Ordnung */
export function checkStyle(value: unknown): string[] {
  const errors: string[] = [];
  const walk = (v: unknown, s: SchemaNode, path: string) => {
    const at = path || 'Stil';
    if (s.enum) { if (!s.enum.includes(v)) errors.push(`${at}: ${JSON.stringify(v)} geht nicht, erlaubt: ${s.enum.map(e => JSON.stringify(e)).join(', ')}`); return; }
    switch (s.type) {
      case 'object':
        if (typeof v !== 'object' || v === null || Array.isArray(v)) { errors.push(`${at}: Objekt { … } erwartet`); return; }
        for (const [k, x] of Object.entries(v)) {
          const sub = s.properties?.[k];
          if (sub) walk(x, sub, path ? `${path}.${k}` : k);
          else if (s.additionalProperties === false) errors.push(`${path ? `${path}.` : ''}${k}: unbekannte Angabe${s.properties ? ` (möglich: ${Object.keys(s.properties).filter(p => p !== '$schema').join(', ')})` : ''}`);
        }
        return;
      case 'array':
        if (!Array.isArray(v)) { errors.push(`${at}: Liste [ … ] erwartet`); return; }
        if (s.minItems && v.length < s.minItems) errors.push(`${at}: mindestens ${s.minItems} Eintrag`);
        v.forEach((x, i) => walk(x, s.items!, `${path}[${i}]`));
        return;
      case 'number':
        if (typeof v !== 'number' || !Number.isFinite(v)) { errors.push(`${at}: Zahl erwartet`); return; }
        if (s.minimum !== undefined && v < s.minimum) errors.push(`${at}: mindestens ${s.minimum}`);
        if (s.maximum !== undefined && v > s.maximum) errors.push(`${at}: höchstens ${s.maximum}`);
        return;
      case 'boolean': if (typeof v !== 'boolean') errors.push(`${at}: true oder false erwartet`); return;
      case 'string':
        if (typeof v !== 'string') errors.push(`${at}: Text erwartet`);
        else if (s.pattern && !new RegExp(s.pattern).test(v)) errors.push(`${at}: "${v}" ist keine Farbe`);
        return;
    }
  };
  walk(value, PLOT_STYLE_SCHEMA as unknown as SchemaNode, '');
  return errors;
}

/** Text einer Stil-Datei lesen; wirft mit verständlicher Meldung */
export function parseStyle(text: string, file = 'Stil'): PlotStyle {
  let v: unknown;
  try { v = JSON.parse(text); } catch (e) { throw new Error(`${file}: kein gültiges JSON (${(e as Error).message})`); }
  const errors = checkStyle(v);
  if (errors.length) throw new Error(`${file}: ${errors.slice(0, 4).join('; ')}${errors.length > 4 ? ` (und ${errors.length - 4} weitere)` : ''}`);
  return v as PlotStyle;
}

export const STYLE_EXT = '.mpstyle.json';

// ---------- Mitgelieferte Stile (Beispiele im Menü und in examples/stile) ----------

export const EXAMPLE_STYLES: { name: string; style: PlotStyle }[] = [
  { name: 'bericht', style: {
    name: 'Bericht (schwarz-weiß druckbar)',
    description: 'Schwarze Linien, die sich in der Linienart unterscheiden; Rahmen, Teilstriche innen, gepunktetes Gitter',
    base: 'light',
    colors: { series: ['#000000'], background: '#ffffff', text: '#000000', axis: '#000000', grid: '#000000', minorGrid: '#000000' },
    lines: { width: 1.5, styles: ['-', '--', ':', '-.'], markers: ['none'] },
    axes: { box: true, tickDir: 'in', tickLength: 5, minorTicks: true, grid: true, gridStyle: ':', gridAlpha: 0.35, minorGrid: false },
    font: { family: 'Arial, Helvetica, sans-serif', size: 10, titleSize: 11 },
    legend: { location: 'ne', box: true, frame: '#000000' },
    annotations: { color: '#000000', lineStyle: '-', tangentStyle: '--', lineWidth: 1, marker: '#000000', text: '#000000', labelBackground: '#ffffff', labelAlpha: 0.9 },
  } },
  { name: 'praesentation', style: {
    name: 'Präsentation (groß)',
    description: 'Große Schrift und dicke Linien für den Beamer, kräftige Farben wie MATLABs Farbreihenfolge',
    base: 'light',
    colors: { series: ['#0072BD', '#D95319', '#EDB120', '#7E2F8E', '#77AC30', '#4DBEEE', '#A2142F'] },
    lines: { width: 3.5, markerSize: 6 },
    axes: { grid: true, gridWidth: 1.5, tickDir: 'out', tickLength: 6, box: false, lineWidth: 1.5 },
    font: { size: 16, titleSize: 20, labelSize: 17, legendSize: 16 },
    legend: { location: 'se' },
    annotations: { color: '#c00000', lineWidth: 2.5, tangentStyle: '--', fontSize: 15 },
  } },
  { name: 'simulink-dunkel', style: {
    name: 'Simulink-dunkel',
    description: 'Dunkles Scope: schwarze Zeichnungsfläche, gelbe Linie zuerst, gepunktetes graues Gitter',
    base: 'dark',
    colors: { series: ['#ffff00', '#00ffff', '#ff00ff', '#ff4040', '#40ff40', '#4080ff', '#ffffff'], background: '#1a1a1a', plotArea: '#000000', text: '#e6e6e6', axis: '#bfbfbf', grid: '#7f7f7f', legend: 'rgba(0,0,0,0.75)' },
    lines: { width: 1.5 },
    axes: { box: true, grid: true, gridStyle: ':', tickDir: 'in' },
    legend: { frame: '#7f7f7f' },
    annotations: { color: '#ffffff', tangentStyle: '--', marker: '#ffff00', text: '#e6e6e6', labelBackground: '#000000', labelAlpha: 0.75 },
  } },
];

/** Inhalt von „Neu → Plot-Style“: die wichtigsten Angaben mit den Werten des Standards zum Anpassen */
export const NEW_STYLE: PlotStyle = {
  name: 'Mein Stil', base: 'light',
  colors: { series: [...(SERIES as readonly string[])].slice(0, 6) },
  lines: { width: 2, styles: ['-'] },
  axes: { grid: true, box: false, tickDir: 'out', tickLength: 5 },
  font: { family: 'system-ui', size: 11 },
  legend: { show: true, location: 'ne' },
};

/** Text einer Stil-Datei: JSON, zwei Leerzeichen eingerückt */
export const styleText = (style: PlotStyle) => JSON.stringify(style, null, 2) + '\n';

/** Setzt einen Wert; undefined löscht ihn und leere Gruppen */
export function setPath(o: Record<string, unknown>, path: string, value: unknown): Record<string, unknown> {
  const keys = path.split('.'), out = structuredClone(o);
  let cur = out;
  for (const k of keys.slice(0, -1)) cur = (cur[k] && typeof cur[k] === 'object' ? cur[k] : (cur[k] = {})) as Record<string, unknown>;
  const last = keys.at(-1)!;
  if (value === undefined) delete cur[last]; else cur[last] = value;
  if (keys.length > 1 && !Object.keys(cur).length) delete out[keys[0]];
  return out;
}

/** Beispieldiagramm der Vorschau: fünf Linien (Farben, dann Linienarten), Titel, Beschriftung, Legende */
export function previewSeries(): PlotSeries[] {
  const t = Array.from({ length: 121 }, (_, i) => i * 0.05);
  const pt2 = (T: number, d: number) => t.map(x => 1 - Math.exp(-d * x / T) * (Math.cos(Math.sqrt(1 - d * d) * x / T) + d / Math.sqrt(1 - d * d) * Math.sin(Math.sqrt(1 - d * d) * x / T)));
  return [
    { x: t, y: pt2(0.6, 0.3), label: 'D = 0.3' }, { x: t, y: pt2(0.6, 0.5), label: 'D = 0.5' }, { x: t, y: pt2(0.6, 0.7), label: 'D = 0.7' },
    { x: t, y: t.map(x => 1 - Math.exp(-x / 0.8)), label: 'PT1' }, { x: t, y: t.map(x => Math.min(1, x / 4)), label: 'Rampe' },
  ];
}

