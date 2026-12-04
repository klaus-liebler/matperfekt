// Die Web-App-Seite der C#-Skript-API (dotnet/MatPerfekt.Compiler/Api/ScriptApi.cs):
// Simulieren, Plotten, Ausgabe und Zugriff auf das Modell im Diagramm.
import type { Model } from '../engine/model';
import { Simulator } from '../engine/simulator';
import { library, byType } from '../engine/library';
import { formatVector } from '../engine/block';
import { parse, serialize } from '../model-io';
import type { ScriptHost } from '../csharp/dotnet';

export interface Series { x: number[]; y: number[]; label: string; style?: string }
/** Ein (Teil-)Diagramm. Felder 0-basiert, zeilenweise; span umfasst ein Rechteck aus Feldern. */
export interface Axes {
  row: number; col: number; rowSpan: number; colSpan: number;
  title: string; xlabel: string; ylabel: string;
  xlim: [number | null, number | null]; ylim: [number | null, number | null];
  xscale: 'linear' | 'log';
  series: Series[];
}
export interface Figure { title: string; rows: number; cols: number; axes: Axes[] }

const newAxes = (row = 0, col = 0, rowSpan = 1, colSpan = 1): Axes =>
  ({ row, col, rowSpan, colSpan, title: '', xlabel: '', ylabel: '', xlim: [null, null], ylim: [null, null], xscale: 'linear', series: [] });

export interface HostIO {
  print(line: string): void;
  /** Modell im Diagramm öffnen */
  show(m: Model): void;
  /** Modell, das im Diagramm offen ist */
  current(): Model;
}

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

export function describeBlocks(): string {
  return library.map(b => {
    const p = b.params.map(q => `${q.name}=${Array.isArray(q.default) ? `[${formatVector(q.default)}]` : q.default}`).join(', ');
    return `${b.type.padEnd(18)} ${b.label ?? b.type} (${b.category})${p ? ': ' + p : ''}`;
  }).join('\n');
}

export function createScriptHost(io: HostIO): { host: ScriptHost; figures: Figure[] } {
  const figures: Figure[] = [];
  let axes: Axes | undefined;
  const figure = () => {
    if (!figures.length) figures.push({ title: '', rows: 1, cols: 1, axes: [] });
    return figures[figures.length - 1];
  };
  const currentAxes = () => {
    const f = figure();
    if (!axes || !f.axes.includes(axes)) { axes = newAxes(); f.axes.push(axes); }
    return axes;
  };
  const host: ScriptHost = (op, json) => {
    switch (op) {
      case 'print': io.print(JSON.parse(json)); return 'null';
      case 'figure': figures.push({ title: JSON.parse(json).title ?? '', rows: 1, cols: 1, axes: [] }); axes = undefined; return 'null';
      case 'subplot': {
        const { rows, cols, span, title } = JSON.parse(json) as { rows: number; cols: number; span: number[]; title?: string };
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
      case 'labels': {
        const l = JSON.parse(json) as Partial<Pick<Axes, 'title' | 'xlabel' | 'ylabel' | 'xlim' | 'ylim' | 'xscale'>>;
        Object.assign(currentAxes(), l);
        return 'null';
      }
      case 'plot': {
        const { x, y, label, style } = JSON.parse(json) as { x: (number | null)[]; y: (number | null)[]; label: string; style?: string };
        const a = currentAxes();
        a.series.push({ x: x.map(v => v ?? NaN), y: y.map(v => v ?? NaN), label: label || `y${a.series.length + 1}`, style });
        return 'null';
      }
      case 'simulate': {
        const res = new Simulator(modelFromScript(json)).run();
        return JSON.stringify({ t: res.t, scopes: Object.fromEntries(res.scopes) });
      }
      case 'current': return JSON.stringify(io.current());
      case 'show': io.show(modelFromScript(json)); return 'null';
      case 'blocks': return JSON.stringify(describeBlocks());
      default: throw new Error(`Unbekannte Skript-Funktion ${op}`);
    }
  };
  return { host, figures };
}
