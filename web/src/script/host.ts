// Die Web-App-Seite der C#-Skript-API (dotnet/MatPerfekt.Compiler/Api/ScriptApi.cs):
// Simulieren, Plotten, Ausgabe und Zugriff auf das Modell im Diagramm.
import { frestimate, type FreqSpec } from '../engine/frestimate';
import type { Model } from '../engine/model';
import type { SimResult } from '../engine/simulator';
import { flatten } from '../engine/submodel';
import { library, byType } from '../engine/library';
import { formatVector } from '../engine/block';
import { expressionsOf, withValues, workspaceSignals, type Values } from '../engine/expressions';
import { parse, serialize } from '../model-io';
import type { ScriptHost } from '../csharp/dotnet';
import type { Band, Fill, GuideLine, Handle, Interpreters, Patch, Point } from '../ui/scope';
import type { Interpreter } from '../ui/mathtext';
import { applyMasks, applyQuery, findModel, type SimQuery } from './sim-request';
import { UNREADABLE, findFile, targetPath } from './data-files';
import { parseStyle, STYLE_EXT, type PlotStyle } from '../ui/plot-style';
import { figurePdf, figureSvg } from '../ui/figure-render';
import { colormapColor, type Line3, type Surface3 } from '../ui/plot3d';
import type { LinSpec } from '../engine/sim-core';

/** Meldung eines interaktiven Skripts an die Oberfläche (Api/Ui.cs, Ui.Send): op und je nach op weitere Felder */
export interface UiUpdate { op: string; [key: string]: unknown }

export interface Series {
  x: number[]; y: number[]; label: string; style?: string; color?: string; width?: number; nolegend?: boolean;
  /** rechte y-Achse (Yyaxis); Fehlerbalken nach unten/oben (Errorbar) */
  axis?: 'left' | 'right'; neg?: number[]; pos?: number[];
  /** Grafikobjekte (Api/Hg.cs): Kennung (Animatedline), Gruppe (Hgtransform), höchstens so viele Punkte */
  id?: string; parent?: string; max?: number;
}
/** Gefülltes Vieleck (Patch), optional Kind einer Gruppe */
export interface PatchShape extends Patch { x: number[]; y: number[]; id?: string; parent?: string }
/** Gruppe (Hgtransform): Matrix 4×4 zeilenweise, wirkt auf die Kinder; parent: übergeordnete Gruppe */
export interface Group { id: string; parent?: string; matrix: number[]; visible?: boolean }
/** Ein (Teil-)Diagramm. Felder 0-basiert, zeilenweise; span umfasst ein Rechteck aus Feldern. */
export interface Axes {
  row: number; col: number; rowSpan: number; colSpan: number;
  title: string; xlabel: string; ylabel: string;
  xlim: [number | null, number | null]; ylim: [number | null, number | null];
  xscale: 'linear' | 'log';
  series: Series[];
  /** Zusätze (Ui.cs): Hilfslinien, Bänder, Flächen, Punkte, ziehbare Griffe, gleicher Maßstab */
  lines?: GuideLine[]; bands?: Band[]; fills?: Fill[]; points?: (Point & { parent?: string })[]; handles?: Handle[]; equal?: boolean;
  /** Grafikobjekte (Api/Hg.cs): gefüllte Vielecke und Gruppen mit Transformationsmatrix */
  patches?: PatchShape[]; groups?: Group[];
  /** Gitter (Vorgabe an), Legende (aus, Ecke), rechte y-Achse und welche Seite Plot/YLabel/Axis gerade meinen */
  grid?: boolean; legend?: { show?: boolean; location?: 'ne' | 'nw' | 'se' | 'sw' };
  ylabel2?: string; ylim2?: [number | null, number | null]; yaxis?: 'left' | 'right';
  /** Hold(false): der nächste Plot ersetzt den Inhalt (Vorgabe: Plot ergänzt wie hold on) */
  hold?: boolean;
  /** Formelsatz je Beschriftung (Title(…, interpreter: "latex")), Vorgabe "tex" */
  interpreters?: Interpreters;
  /** 3D (Api/Graphics3D.cs): Flächen, Raumkurven, Blickrichtung [az, el] in Grad, z-Achse, Farbtabelle, Farbskala */
  surfaces?: Surface3[]; lines3?: Line3[]; view?: [number, number]; zlabel?: string; zlim?: [number | null, number | null];
  colormap?: string; colorbar?: boolean;
}
export interface Figure { title: string; rows: number; cols: number; axes: Axes[]; interpreter?: Interpreter;
  /** Plot-Stil (Plotstyle("…"), plot-style.ts) und die Datei, aus der er kommt */
  style?: PlotStyle; stylePath?: string;
  /** Live-Skript: Zeile (0-basiert) der letzten Anweisung, die das Diagramm geändert hat */
  line?: number }

/** Ops, die Diagramme ändern */
export const DRAW_OPS = new Set(['figure', 'plotstyle', 'subplot', 'redraw', 'guide', 'band', 'fill', 'point', 'handle', 'labels', 'hold', 'yyaxis', 'legend', 'plot', 'patch', 'hgtransform', 'hg-set', 'al-add', 'al-clear', 'sgtitle', 'surf', 'plot3', 'contour']);

const newAxes = (row = 0, col = 0, rowSpan = 1, colSpan = 1): Axes =>
  ({ row, col, rowSpan, colSpan, title: '', xlabel: '', ylabel: '', xlim: [null, null], ylim: [null, null], xscale: 'linear', series: [] });

/** Eine Variable des Skripts: Tabelle (cells) oder Text. Werte sind fertig formatiert (Api/Workspace.cs). */
export interface Variable { name: string; type: string; size: string; value: string; text?: string; head?: string[]; cells?: string[][]; truncated?: boolean }

export interface HostIO {
  /** at: Zeile der Anweisung (nur im Live-Skript) */
  print(line: string, at?: number): void;
  /** Rechnet ein Modell im Simulationskern (im Skript-Worker direkt in dessen .NET-Laufzeit) */
  simulate(m: Model): SimResult;
  /** Berechnet Blockparameter im Workspace des Skripts */
  evaluate?(expressions: string[]): Values;
  /** Modell im Diagramm öffnen */
  show(m: Model): void;
  /** Modell, das im Diagramm offen ist */
  current(): Model;
  /** Variablen am Ende des Laufs, auch nach einem Laufzeitfehler */
  vars?(v: Variable[]): void;
  /** Zeitprofil: Zeile (ab 0), Durchläufe, Millisekunden */
  profile?(lines: [number, number, number][]): void;
  /** Bedienelemente, Messwerte, Linienschreiber, Flächen (Ui.cs) */
  ui?(updates: UiUpdate[]): void;
  /** Aufträge an die CAN-Messung (Api/CanLink.cs) als JSON-Liste */
  can?(ops: string): void;
  /** Schrittweise Simulation (SimRun in ScriptApi.cs): beginnen, weiterrechnen, Parameter ändern */
  start?(m: Model): void;
  advance?(steps: number): SimResult;
  tune?(m: Model): void;
  /** Das Modell des laufenden SimRun (für die Namen der To-Workspace-Blöcke) */
  session?: Model;
  /** Linearisieren (linearizeIn in sim-core.ts): Antwort als JSON */
  linearize?(m: Model, spec: LinSpec): string;
  /** Modelle des Projekts nach Pfad, für Sim("…") und Linearize("…") (offene in ihrem aktuellen Stand) */
  models?: Record<string, Model>;
  /** Textdateien des Projekts nach Pfad (data-files.ts), Schreiben ändert sie mit */
  files?: Record<string, string>;
  /** Datei in den Projektordner schreiben (im Worker: Nachricht an den Haupt-Thread) */
  /** Text oder Bytes (Exportgraphics als .pdf) */
  writeFile?(path: string, text: string | Uint8Array): void;
  /** Drawnow: Zwischenstand der Diagramme an die Oberfläche (im Skript-Editor gedrosselt), sonst nichts */
  drawnow?(figures: Figure[]): void;
  /** Pause(s): warten (im Worker-Lauf), in Takten nichts */
  pause?(seconds: number): void;
  /** Paper.Value/Table/Figure/Compile (Api/Paper.cs): an das offene LaTeX-Paper (paper/paper-link.ts); fehlt: kein Paper offen */
  paper?(op: PaperOp): void;
}

/** Auftrag an das LaTeX-Paper; figure: Index in den Figures des Laufs, pdf schon gezeichnet */
export type PaperOp =
  | { op: 'value'; name: string; tex: string; value?: number }
  | { op: 'table'; label: string; tex: string }
  | { op: 'figure'; label: string; figure: number; width: number; height: number; pdf: Uint8Array }
  | { op: 'compile' };

/** Ordnet Blöcke ohne Position von links nach rechts nach ihrer Tiefe im Signalfluss an. */
export function autoLayout(m: Model): Model {
  const missing = m.blocks.filter(b => typeof b.x !== 'number' || typeof b.y !== 'number');
  if (!missing.length) return m;
  const succ = new Map<string, string[]>(m.blocks.map(b => [b.id, []]));
  const hasInput = new Set<string>();
  for (const l of m.lines) { succ.get(l.from.block)?.push(l.to.block); hasInput.add(l.to.block); }
  const depth = new Map<string, number>();
  const onPath = new Set<string>();
  // Längster Pfad ab den Quellen, Rückführungen (Zyklen) werden ignoriert.
  const visit = (id: string, d: number) => {
    if (onPath.has(id) || (depth.get(id) ?? -1) >= d) return;
    depth.set(id, d); onPath.add(id);
    for (const s of succ.get(id) ?? []) visit(s, d + 1);
    onPath.delete(id);
  };
  for (const b of m.blocks) if (!hasInput.has(b.id)) visit(b.id, 0);
  for (const b of m.blocks) if (!depth.has(b.id)) visit(b.id, 0);
  const rows = new Map<number, number>();
  for (const b of m.blocks) {
    const d = depth.get(b.id)!, r = rows.get(d) ?? 0;
    rows.set(d, r + 1);
    if (missing.includes(b)) { b.x = 30 + d * 170; b.y = 40 + r * 110; }
  }
  return m;
}

/** Prüft ein Modell aus einem Skript wie eine Modelldatei (Blocktypen, IDs, Linien). */
export function modelFromScript(json: string): Model {
  const m = autoLayout(JSON.parse(json) as Model);
  for (const b of m.blocks)
    if (!byType.has(b.type)) throw new Error(`Unbekannter Blocktyp "${b.type}". Blocks() listet alle Typen.`);
  return parse(serialize({ name: 'Skript', model: m, csharp: '' })).model;
}

/** Skripte kennen den Inhalt und die Maske von Submodellen nicht: Er kommt aus dem Modell, das sie mit CurrentModel() gelesen haben. */
function withContent(m: Model, open?: Model): Model {
  const old = new Map(open?.blocks.map(b => [b.id, b]));
  for (const b of m.blocks) {
    const o = old.get(b.id);
    if (b.type !== 'Submodel' || o?.type !== 'Submodel') continue;
    if (!b.sub) b.sub = o.sub;
    if (!b.mask && o.mask) b.mask = o.mask; // die Maske auch, ihre Werte stehen in params
  }
  return m;
}

export function describeBlocks(): string {
  return library.map(b => {
    const p = b.params.map(q => `${q.name}=${Array.isArray(q.default) ? `[${formatVector(q.default)}]` : q.default}`).join(', ');
    return `${b.type.padEnd(18)} ${b.label ?? b.type} (${b.category})${p ? ': ' + p : ''}`;
  }).join('\n');
}

/** hold off: nur die Linien der gewählten Seite und die Zusätze weg, Beschriftungen bleiben */
function clearAxes(a: Axes) {
  a.series = a.series.filter(s => (s.axis ?? 'left') !== (a.yaxis ?? 'left'));
  delete a.lines; delete a.bands; delete a.fills; delete a.points; delete a.handles; delete a.patches; delete a.groups;
  delete a.surfaces; delete a.lines3;
}

/** figures: vorhandene Diagramme. Der erste Plot ersetzt sie, Figure() und Subplot() ergänzen sie, Title() usw. beschriften sie. */
export function createScriptHost(io: HostIO, figures: Figure[] = []): { host: ScriptHost; figures: Figure[] } {
  let axes: Axes | undefined = figures.at(-1)?.axes.at(-1), old = figures.length > 0;
  const figure = () => {
    if (!figures.length) figures.push({ title: '', rows: 1, cols: 1, axes: [] });
    return figures[figures.length - 1];
  };
  const currentAxes = () => {
    const f = figure();
    if (!axes || !f.axes.includes(axes)) { axes = newAxes(); f.axes.push(axes); }
    return axes;
  };
  let open: Model | undefined;
  /** Der erste Plot (Patch, Gruppe …) nach vorhandenen Diagrammen ersetzt sie */
  const fresh = () => { if (old) { figures.length = 0; axes = undefined; old = false; } };
  /** Diagramm, in dem eine Gruppe liegt; ihre Kinder kommen dorthin */
  const groupAxes = (id: string | undefined): Axes => {
    if (!id) return currentAxes();
    for (const f of figures) for (const a of f.axes) if (a.groups?.some(g => g.id === id)) return a;
    throw new Error('Die Gruppe (Hgtransform) gibt es nicht mehr: Nach Figure, Hold(false) oder Neuzeichnen neu anlegen');
  };
  const findSeries = (id: string) => { for (const f of figures) for (const a of f.axes) { const s = a.series.find(x => x.id === id); if (s) return s; } };
  /** Pause und Drawnow im Skript: Zwischenstände nur, wenn sich seit dem letzten etwas geändert hat */
  let drawn = 0, changes = 0;
  /** Modell für Sim/Linearize: aus dem Projekt oder dem Skript, mit den Parametern dieses Laufs und berechneten Ausdrücken */
  const prepared = (q: SimQuery) => {
    const source = q.name !== undefined ? structuredClone(findModel(io.models ?? {}, q.name)) : withContent(modelFromScript(JSON.stringify(q.model)), open);
    const { model, query } = applyMasks(source, q), m = applyQuery(flatten(model), query), formulas = expressionsOf(m);
    return withValues(m, formulas.length && io.evaluate ? io.evaluate(formulas) : new Map());
  };
  const host: ScriptHost = (op, json) => {
    switch (op) {
      case 'print': io.print(JSON.parse(json), line >= 0 ? line : undefined); return 'null';
      case 'can': if (!io.can) throw new Error('Keine CAN-Messung offen'); io.can(json); return 'null';
      case 'figure': {
        const title: string = JSON.parse(json).title ?? '', same = old && title ? figures.findIndex(f => f.title === title) : -1;
        if (same >= 0) figures.splice(same, 1); // Abschnitt noch einmal ausgeführt
        figures.push({ title, rows: 1, cols: 1, axes: [] });
        axes = undefined;
        old = false;
        return 'null';
      }
      case 'subplot': {
        const { rows, cols, span, title } = JSON.parse(json) as { rows: number; cols: number; span: number[]; title?: string };
        old = false;
        const f = figure();
        const placeholder = f.rows === 1 && f.cols === 1 && f.axes.length === 1 && !f.axes[0].series.length;
        if (placeholder) f.axes = [];
        else if (f.rows !== rows || f.cols !== cols)
          // Anderes Raster im selben Fenster: vorhandene Diagramme maßstäblich übertragen, überdeckte fallen weg (wie MATLAB).
          for (const a of f.axes) {
            a.row = Math.floor(a.row * rows / f.rows); a.col = Math.floor(a.col * cols / f.cols);
            a.rowSpan = Math.max(1, Math.round(a.rowSpan * rows / f.rows)); a.colSpan = Math.max(1, Math.round(a.colSpan * cols / f.cols));
          }
        f.rows = rows; f.cols = cols;
        const cells = span.map(i => ({ r: Math.floor((i - 1) / cols), c: (i - 1) % cols }));
        const r0 = Math.min(...cells.map(c => c.r)), r1 = Math.max(...cells.map(c => c.r));
        const c0 = Math.min(...cells.map(c => c.c)), c1 = Math.max(...cells.map(c => c.c));
        // Ein Feld, das schon belegt ist, wird wieder ausgewählt (wie in MATLAB); sonst neues Diagramm.
        axes = f.axes.find(a => a.row === r0 && a.col === c0 && a.rowSpan === r1 - r0 + 1 && a.colSpan === c1 - c0 + 1);
        if (!axes) {
          f.axes = f.axes.filter(a => a.row + a.rowSpan <= r0 || a.row > r1 || a.col + a.colSpan <= c0 || a.col > c1);
          axes = newAxes(r0, c0, r1 - r0 + 1, c1 - c0 + 1);
          f.axes.push(axes);
        }
        if (title !== undefined) axes.title = title;
        return 'null';
      }
      case 'redraw': figures.length = 0; axes = undefined; old = false; return 'null';
      case 'ui': io.ui?.(JSON.parse(json)); return 'null';
      case 'sgtitle': {
        const q = JSON.parse(json) as { title: string; interpreter?: Interpreter }, f = figure();
        f.title = q.title; f.interpreter = q.interpreter;
        return 'null';
      }
      case 'guide': { const a = currentAxes(); (a.lines ??= []).push(JSON.parse(json)); return 'null'; }
      case 'band': {
        const b = JSON.parse(json) as { x?: (number | null)[]; y?: (number | null)[]; color?: string }, a = currentAxes();
        (a.bands ??= []).push({ x: b.x?.map(v => v ?? NaN) as [number, number] | undefined, y: b.y?.map(v => v ?? NaN) as [number, number] | undefined, color: b.color });
        return 'null';
      }
      case 'fill': {
        const f = JSON.parse(json) as { x: (number | null)[]; y0: (number | null)[]; y1: (number | null)[]; color?: string }, a = currentAxes(), n = (v: (number | null)[]) => v.map(e => e ?? NaN);
        (a.fills ??= []).push({ x: n(f.x), y0: n(f.y0), y1: n(f.y1), color: f.color });
        return 'null';
      }
      case 'point': { const q = JSON.parse(json), a = groupAxes(q.parent); changes++; (a.points ??= []).push(q); return 'null'; }
      case 'patch': {
        const q = JSON.parse(json) as Omit<PatchShape, 'x' | 'y'> & { x: (number | null)[]; y: (number | null)[] };
        if (!q.parent) fresh();
        const a = groupAxes(q.parent);
        if (a.hold === false && !q.parent) clearAxes(a);
        changes++;
        (a.patches ??= []).push({ ...q, x: q.x.map(v => v ?? NaN), y: q.y.map(v => v ?? NaN) });
        return 'null';
      }
      case 'hgtransform': {
        const g = JSON.parse(json) as Group;
        if (!g.parent) fresh();
        const a = groupAxes(g.parent);
        changes++;
        (a.groups ??= []).push(g);
        return 'null';
      }
      case 'hg-set': {
        const q = JSON.parse(json) as { id: string; matrix?: number[]; visible?: boolean };
        for (const f of figures) for (const a of f.axes) for (const g of a.groups ?? []) if (g.id === q.id) {
          if (q.matrix) g.matrix = q.matrix;
          if (q.visible !== undefined) g.visible = q.visible;
          changes++;
        }
        return 'null';
      }
      case 'al-add': {
        const q = JSON.parse(json) as { id: string; x: (number | null)[]; y: (number | null)[] }, s = findSeries(q.id);
        if (!s) return 'null'; // nach Neuzeichnen nicht mehr da
        for (let i = 0; i < q.x.length; i++) { s.x.push(q.x[i] ?? NaN); s.y.push(q.y[i] ?? NaN); }
        if (s.max && s.x.length > s.max) { s.x.splice(0, s.x.length - s.max); s.y.splice(0, s.y.length - s.max); }
        changes++;
        return 'null';
      }
      case 'al-clear': { const s = findSeries((JSON.parse(json) as { id: string }).id); if (s) { s.x = []; s.y = []; changes++; } return 'null'; }
      case 'drawnow': if (changes !== drawn) { drawn = changes; io.drawnow?.(figures); } return 'null';
      case 'pause': io.pause?.((JSON.parse(json) as { seconds: number }).seconds); return 'null';
      case 'handle': { const a = currentAxes(); (a.handles ??= []).push(JSON.parse(json)); return 'null'; }
      case 'labels': {
        const l = JSON.parse(json) as Partial<Pick<Axes, 'title' | 'xlabel' | 'ylabel' | 'xlim' | 'ylim' | 'xscale' | 'equal' | 'grid'>> & { tight?: boolean; interpreter?: Interpreter }, a = currentAxes();
        if (l.interpreter) {
          // gilt für die Beschriftung, die mit diesem Aufruf kommt
          const ip = (a.interpreters ??= {});
          if (l.title !== undefined) ip.title = l.interpreter;
          if (l.xlabel !== undefined) ip.xlabel = l.interpreter;
          if (l.ylabel !== undefined) { if (a.yaxis === 'right') ip.ylabel2 = l.interpreter; else ip.ylabel = l.interpreter; }
          delete l.interpreter;
        } else if (a.interpreters) {
          // neue Beschriftung ohne Angabe: wieder die Vorgabe
          if (l.title !== undefined) delete a.interpreters.title;
          if (l.xlabel !== undefined) delete a.interpreters.xlabel;
          if (l.ylabel !== undefined) delete a.interpreters[a.yaxis === 'right' ? 'ylabel2' : 'ylabel'];
        }
        if (l.tight) {
          // axis tight: Grenzen genau an den Daten der gewählten Seite
          delete l.tight;
          const side = a.series.filter(s => (s.axis ?? 'left') === (a.yaxis ?? 'left'));
          const range = (v: number[]) => {
            let lo = Infinity, hi = -Infinity;
            for (const e of v) if (Number.isFinite(e)) { lo = Math.min(lo, e); hi = Math.max(hi, e); }
            return lo <= hi ? [lo, hi] as [number, number] : undefined;
          };
          const x = range(side.flatMap(s => s.x)), y = range(side.flatMap(s => s.y));
          if (x) l.xlim = x;
          if (y) l.ylim = y;
        }
        // YLabel und y-Grenzen gelten für die Seite, die Yyaxis gewählt hat
        if (a.yaxis === 'right') {
          if (l.ylabel !== undefined) { a.ylabel2 = l.ylabel; delete l.ylabel; }
          if (l.ylim !== undefined) { a.ylim2 = l.ylim; delete l.ylim; }
        }
        Object.assign(a, l);
        return 'null';
      }
      case 'hold': currentAxes().hold = (JSON.parse(json) as { on: boolean }).on; return 'null';
      case 'yyaxis': currentAxes().yaxis = (JSON.parse(json) as { side: 'left' | 'right' }).side; return 'null';
      case 'legend': {
        const q = JSON.parse(json) as { names?: string[]; show?: boolean; location?: 'ne' | 'nw' | 'se' | 'sw'; interpreter?: Interpreter }, a = currentAxes();
        if (q.interpreter) (a.interpreters ??= {}).legend = q.interpreter;
        // Namen der Reihe nach an die Linien (wie legend('a','b'))
        q.names?.forEach((name, i) => { const s = a.series[i]; if (s) { s.label = name; s.nolegend = !name; } });
        a.legend = { show: q.show ?? true, location: q.location ?? a.legend?.location };
        return 'null';
      }
      case 'paper': {
        const q = JSON.parse(json) as { op: string; name?: string; tex?: string; value?: number; label?: string; figure?: number; width?: number; height?: number };
        if (!io.paper) return JSON.stringify({ error: 'Kein Paper offen: erst ein Paper in der App „LaTeX“ öffnen (es ist das Ziel von Paper.…)' });
        if (q.op === 'figure') {
          const i = q.figure ? q.figure - 1 : figures.length - 1, f = figures[i];
          if (!f || !f.axes.length) return JSON.stringify({ error: q.figure ? `Figure ${q.figure} gibt es nicht (${figures.length} Figures)` : 'Kein Diagramm zum Speichern' });
          const width = q.width ?? 560, height = q.height ?? 300;
          io.paper({ op: 'figure', label: q.label!, figure: i, width, height, pdf: figurePdf(f, width, height) });
        } else if (q.op === 'value') io.paper({ op: 'value', name: q.name!, tex: q.tex!, value: q.value });
        else if (q.op === 'table') io.paper({ op: 'table', label: q.label!, tex: q.tex! });
        else io.paper({ op: 'compile' });
        return 'null';
      }
      case 'export': {
        const q = JSON.parse(json) as { name: string; width?: number; height?: number };
        if (!io.writeFile) return JSON.stringify({ error: 'Kein Projektordner offen: Exportgraphics geht nur in einem Projekt' });
        if (!figures.length || !figure().axes.length) return JSON.stringify({ error: 'Kein Diagramm zum Speichern' });
        const files = (io.files ??= {}), f = targetPath(files, q.name, /\.(svg|pdf)$/i);
        if (!('path' in f)) return JSON.stringify(f);
        // .pdf: Vektorgrafik für LaTeX (\includegraphics), gleiche Zeichnung wie das SVG (ui/pdf-context.ts)
        io.writeFile(f.path, /\.pdf$/i.test(f.path) ? figurePdf(figure(), q.width, q.height) : figureSvg(figure(), q.width, q.height));
        return 'null';
      }
      case 'surf': case 'plot3': {
        fresh();
        const a = currentAxes(), n = (v: (number | null)[]) => v.map(e => e ?? NaN);
        if (a.hold === false) clearAxes(a);
        changes++;
        if (op === 'surf') {
          const q = JSON.parse(json) as Omit<Surface3, 'x' | 'y' | 'z'> & { x: (number | null)[]; y: (number | null)[]; z: (number | null)[] };
          (a.surfaces ??= []).push({ ...q, x: n(q.x), y: n(q.y), z: n(q.z) });
        } else {
          const q = JSON.parse(json) as Omit<Line3, 'x' | 'y' | 'z'> & { x: (number | null)[]; y: (number | null)[]; z: (number | null)[] };
          (a.lines3 ??= []).push({ ...q, x: n(q.x), y: n(q.y), z: n(q.z) });
        }
        return 'null';
      }
      case 'contour': {
        fresh();
        const q = JSON.parse(json) as { lo: number; hi: number; lines: { level: number; x: (number | null)[]; y: (number | null)[] }[] };
        const a = currentAxes(), n = (v: (number | null)[]) => v.map(e => e ?? NaN);
        if (a.hold === false) clearAxes(a);
        changes++;
        for (const l of q.lines) a.series.push({ x: n(l.x), y: n(l.y), label: '', nolegend: true, width: 1.5, color: colormapColor(a.colormap, l.level, q.lo, q.hi) });
        return 'null';
      }
      case 'plot': {
        const { x, y, label, style, color, width, nolegend, neg, pos, id, parent, max } = JSON.parse(json) as {
          x: (number | null)[]; y: (number | null)[]; label: string; style?: string; color?: string; width?: number; nolegend?: boolean; neg?: (number | null)[]; pos?: (number | null)[];
          id?: string; parent?: string; max?: number;
        };
        if (!parent) fresh();
        const a = groupAxes(parent), num = (v: (number | null)[]) => v.map(e => e ?? NaN);
        if (a.hold === false && !parent) clearAxes(a);
        changes++;
        a.series.push({ x: num(x), y: num(y), label: nolegend ? '' : label || `y${a.series.length + 1}`, style, color, width, nolegend,
          ...(a.yaxis === 'right' ? { axis: 'right' as const } : {}), ...(neg ? { neg: num(neg) } : {}), ...(pos ? { pos: num(pos) } : {}),
          ...(id ? { id } : {}), ...(parent ? { parent } : {}), ...(max ? { max } : {}) });
        return 'null';
      }
      case 'simulate': {
        const m = flatten(withContent(modelFromScript(json), open)), formulas = expressionsOf(m);
        const res = io.simulate(withValues(m, formulas.length && io.evaluate ? io.evaluate(formulas) : new Map()));
        return JSON.stringify({ t: res.t, scopes: Object.fromEntries(res.scopes), out: workspaceSignals(m, res) });
      }
      case 'sim-model': {
        const m = prepared(JSON.parse(json) as SimQuery);
        const res = io.simulate(m);
        return JSON.stringify({ t: res.t, scopes: Object.fromEntries(res.scopes), out: workspaceSignals(m, res), ...(res.finalState && { finalState: res.finalState }) });
      }
      case 'frestimate': {
        const q = JSON.parse(json) as SimQuery & FreqSpec;
        return JSON.stringify(frestimate(prepared(q), q, m => io.simulate(m)));
      }
      case 'linearize': {
        if (!io.linearize) throw new Error('Linearisieren gibt es hier nicht');
        const q = JSON.parse(json) as SimQuery & LinSpec;
        return io.linearize(prepared(q), { inputs: q.inputs, outputs: q.outputs, t: q.t, op: q.op, trim: q.trim });
      }
      case 'sim-start': case 'sim-tune': {
        if (!io.start || !io.tune) throw new Error('Schrittweise Simulation gibt es hier nicht');
        const m = flatten(withContent(modelFromScript(json), open)), formulas = expressionsOf(m);
        const resolved = withValues(m, formulas.length && io.evaluate ? io.evaluate(formulas) : new Map());
        if (op === 'sim-start') { io.session = resolved; io.start(resolved); } else io.tune(resolved);
        return '{}';
      }
      case 'sim-advance': {
        if (!io.advance || !io.session) throw new Error('Advance: Erst Start(modell) aufrufen');
        const res = io.advance((JSON.parse(json) as { steps: number }).steps);
        return JSON.stringify({ t: res.t, scopes: Object.fromEntries(res.scopes), out: workspaceSignals(io.session, res) });
      }
      case 'plotstyle': {
        // Stil der aktuellen Figure: Datei im Projekt (mitgegeben wie bei Readmatrix) oder "dunkel"/"standard"
        fresh();
        const name = (JSON.parse(json) as { name: string }).name.trim(), f = figure();
        if (/^(standard|hell|light|default|none|)$/i.test(name)) { delete f.style; delete f.stylePath; return 'null'; }
        if (/^(dunkel|dark)$/i.test(name)) { f.style = { base: 'dark' }; f.stylePath = 'dunkel'; return 'null'; }
        const files = Object.fromEntries(Object.entries(io.files ?? {}).filter(([p]) => p.toLowerCase().endsWith(STYLE_EXT)));
        const found = findFile(files, /\.mpstyle\.json$/i.test(name) ? name : name + STYLE_EXT);
        if (!('path' in found)) return JSON.stringify({ error: found.error.replace(/Im Projekt ist keine lesbare Datei \(.*\)\./, 'Im Projekt ist keine Stil-Datei (*.mpstyle.json).') });
        try { f.style = parseStyle(files[found.path], found.path); f.stylePath = found.path; } catch (e) { return JSON.stringify({ error: (e as Error).message }); }
        return 'null';
      }
      case 'read-file': {
        const files = io.files ?? {}, f = findFile(files, (JSON.parse(json) as { name: string }).name);
        if (!('path' in f)) return JSON.stringify(f);
        const text = files[f.path];
        // .mat, die sich nicht übersetzen ließ: der Grund als Fehler (Load meldet ihn)
        return JSON.stringify(text.startsWith(UNREADABLE) ? { error: text.slice(UNREADABLE.length) } : { path: f.path, text });
      }
      case 'write-file': {
        const q = JSON.parse(json) as { name: string; text: string };
        if (!io.writeFile) return JSON.stringify({ error: 'Kein Projektordner offen: Dateien schreiben geht nur in einem Projekt' });
        const files = (io.files ??= {}), f = targetPath(files, q.name);
        if (!('path' in f)) return JSON.stringify(f);
        files[f.path] = q.text;
        io.writeFile(f.path, q.text);
        return 'null';
      }
      case 'current': return JSON.stringify(open = io.current());
      case 'show': io.show(withContent(modelFromScript(json), open)); return 'null';
      case 'vars': io.vars?.(JSON.parse(json).vars); return 'null';
      case 'profile': io.profile?.(JSON.parse(json)); return 'null';
      case 'blocks': return JSON.stringify(describeBlocks());
      default: throw new Error(`Unbekannte Skript-Funktion ${op}`);
    }
  };
  // Live-Skript: host("at", zeile) vor Ausgaben; geänderte Diagramme merken sich die Zeile
  let line = -1;
  const tagged: ScriptHost = (op, json) => {
    if (op === 'at') { line = Number(json); return 'null'; }
    const r = host(op, json);
    if (line >= 0 && DRAW_OPS.has(op) && figures.length) figures[figures.length - 1].line = line;
    return r;
  };
  return { host: tagged, figures };
}
