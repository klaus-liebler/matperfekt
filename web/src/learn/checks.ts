// Automatische Prüfung von Lernaufgaben. Die Prüfungen stehen deklarativ in kurs.json (siehe docs/lernsystem.md)
// und sehen nur, was auch die Lernenden sehen: Workspace, Command Window, Diagramme, das Modell im Editor.
import type { Values } from '../engine/expressions';
import type { Model } from '../engine/model';
import { simulate } from '../engine/sim-core';
import { openInputs, openInputText } from '../engine/checks';
import { deviceModel } from '../engine/device-model';
import { byType } from '../engine/library';
import type { Figure, Variable } from '../script/host';

/** Toleranz: |ist − soll| ≤ tol · max(1, |soll|) */
const TOL = 1e-6;

interface Base {
  /** Meldung, wenn die Prüfung fehlschlägt (statt der eingebauten) */
  message?: string;
}
/** Variable im Workspace: gibt es, hat den Wert (Zahl oder Vektor), hat die Größe ("3×3", "1") */
export interface VarCheck extends Base { var: string; value?: number | number[]; tol?: number; size?: string; type?: string }
/** Beliebiger C#-Ausdruck im Workspace (bool zählt als 1/0): Wert, Mindest- oder Höchstwert */
export interface ExprCheck extends Base { expr: string; value?: number | number[]; min?: number; max?: number; tol?: number }
/** Command Window enthält den Text (oder passt zum regulären Ausdruck) */
export interface OutputCheck extends Base { output?: string; outputMatch?: string }
/** Das Skript im Editor enthält etwas (regulärer Ausdruck); absent: darf es nicht enthalten */
export interface SourceCheck extends Base { source: string; absent?: boolean }
/** Ein Diagrammfenster mit mindestens so vielen Teildiagrammen und Kurven, Beschriftung enthält den Text ("*": irgendeine) */
export interface FigureCheck extends Base { figure: { subplots?: number; series?: number; title?: string; xlabel?: string; ylabel?: string; xscale?: 'linear' | 'log' } }
/** Block (Typ oder Name) im Modell, mindestens count-mal, mit diesen Parametern */
export interface BlockCheck extends Base { block: string; count?: number; params?: Record<string, number | string>; tol?: number }
/** Leitung von Block zu Block (Typ oder Name); Ein- und Ausgänge ab 1 gezählt */
export interface LineCheck extends Base { line: { from: string; to: string; output?: number; input?: number } }
/** Kein Eingang offen (außer am Scope) */
export interface ConnectedCheck extends Base { connected: true }
/** Simulationseinstellung */
export interface SettingCheck extends Base { setting: 'stopTime' | 'step' | 'solver'; value: number | string; tol?: number }
/**
 * Signal am Ausgang eines Blocks (Typ oder Name; bei Senken das Signal am ersten Eingang) nach der Simulation:
 * Wert zur Zeit at, Endwert, Überschwingen in % bezogen auf den Endwert (oder reference), kleinster/größter Wert.
 */
export interface SignalCheck extends Base {
  signal: string; /** Ausgang ab 1 */ port?: number; tol?: number;
  at?: number; value?: number;
  final?: number;
  overshoot?: { min?: number; max?: number; reference?: number };
  min?: number; max?: number;
}
/** Das Modell lässt sich für das Gerät übersetzen (ohne Board prüfbar) */
export interface DeviceCheck extends Base { device: true }
/** Ein Board ist über WebUSB verbunden (für freiwillige Aufgaben am echten Gerät) */
export interface BoardCheck extends Base { board: true }

export type Check = VarCheck | ExprCheck | OutputCheck | SourceCheck | FigureCheck | BlockCheck | LineCheck | ConnectedCheck | SettingCheck | SignalCheck | DeviceCheck | BoardCheck;

/** Was die Prüfung sehen darf. In der App verdrahtet learn-panel.ts das mit Workspace, Ausgabe und Modelleditor. */
export interface LearnContext {
  /** Berechnet C#-Ausdrücke mit den Variablen des Workspace */
  evaluate(expressions: string[]): Promise<Values>;
  vars(): Variable[];
  /** Zeilen im Command Window */
  output(): string[];
  figures(): Figure[];
  /** Quelltext des Skripts im Editor, falls eins offen ist */
  source(): string | undefined;
  /** Modell im Editor */
  model(): Model;
  /** Modell mit berechneten Parametern, flach; wirft, wenn es nicht simulierbar ist */
  runnable(): Model;
  /** Quelltext der C#-Blöcke, wenn das Modell welche benutzt */
  csharp?(): string | undefined;
  /** Name des verbundenen Boards, sonst undefined */
  board?(): string | undefined;
}

export interface CheckResult { ok: boolean; text: string }

const num = (v: number) => +v.toPrecision(6);
const show = (v: number | number[]) => Array.isArray(v) ? `[${v.map(num).join(', ')}]` : String(num(v));
const close = (a: number, b: number, tol = TOL) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));
function sameValue(got: number[], want: number | number[], tol?: number) {
  const w = Array.isArray(want) ? want : [want];
  return got.length === w.length && got.every((g, i) => close(g, w[i], tol));
}

/** Block nach Name, sonst nach Typ (auch der deutsche Bibliotheksname geht) */
function findBlocks(m: Model, key: string) {
  const byId = m.blocks.filter(b => b.id === key);
  if (byId.length) return byId;
  const k = key.toLowerCase();
  return m.blocks.filter(b => b.type.toLowerCase() === k || byType.get(b.type)?.label?.toLowerCase() === k);
}
const label = (key: string) => byType.get(key)?.label ?? key;

/** Signal eines Blocks: hängt einen unsichtbaren "To Workspace" an und simuliert. */
export async function probe(m: Model, key: string, output = 1, csharp?: string): Promise<{ t: number[]; y: number[] }> {
  const [b] = findBlocks(m, key);
  if (!b) throw new Error(`Im Modell fehlt ${label(key)}`);
  let from = { block: b.id, port: output - 1 };
  if (!byType.get(b.type)?.outputs) {
    const l = m.lines.find(l => l.to.block === b.id && l.to.port === 0);
    if (!l) throw new Error(`${b.id}: Eingang 1 ist nicht verbunden`);
    from = l.from;
  }
  const id = '⁣Prüfung';
  const r = await simulate({ ...m, blocks: [...m.blocks, { id, type: 'ToWorkspace', x: 0, y: 0, params: { Variable: 'pruefung' } }],
    lines: [...m.lines, { from, to: { block: id, port: 0 } }] }, { csharp });
  return { t: r.t, y: r.recorded.get(id)! };
}

async function checkVar(c: VarCheck, ctx: LearnContext): Promise<CheckResult> {
  const v = ctx.vars().find(v => v.name === c.var);
  if (!v) return { ok: false, text: `Die Variable ${c.var} gibt es noch nicht im Workspace` };
  if (c.type && v.type !== c.type) return { ok: false, text: `${c.var} ist ${v.type}, erwartet ${c.type}` };
  if (c.size && v.size !== c.size) return { ok: false, text: `${c.var} hat die Größe ${v.size}, erwartet ${c.size}` };
  if (c.value !== undefined) {
    const r = (await ctx.evaluate([c.var])).get(c.var);
    if (!r?.value) return { ok: false, text: `${c.var}: ${r?.error ?? 'kein Zahlenwert'}` };
    if (!sameValue(r.value, c.value, c.tol)) return { ok: false, text: `${c.var} ist ${show(r.scalar ? r.value[0] : r.value)}, erwartet ${show(c.value)}` };
  }
  return { ok: true, text: `${c.var} stimmt` };
}

async function checkExpr(c: ExprCheck, ctx: LearnContext): Promise<CheckResult> {
  const r = (await ctx.evaluate([c.expr])).get(c.expr);
  if (!r?.value) return { ok: false, text: `${c.expr}: ${r?.error ?? 'kein Zahlenwert'}` };
  const v = r.scalar ? r.value[0] : r.value;
  if (c.value !== undefined && !sameValue(r.value, c.value, c.tol)) return { ok: false, text: `${c.expr} ergibt ${show(v)}, erwartet ${show(c.value)}` };
  if (c.min !== undefined && r.value.some(x => x < c.min!)) return { ok: false, text: `${c.expr} ergibt ${show(v)}, erwartet mindestens ${c.min}` };
  if (c.max !== undefined && r.value.some(x => x > c.max!)) return { ok: false, text: `${c.expr} ergibt ${show(v)}, erwartet höchstens ${c.max}` };
  return { ok: true, text: `${c.expr} stimmt` };
}

function checkFigure({ figure: f }: FigureCheck, ctx: LearnContext): CheckResult {
  const figs = ctx.figures();
  if (!figs.length) return { ok: false, text: 'Es gibt noch kein Diagramm' };
  const has = (text: string | undefined, values: string[]) => !text || values.some(v => text === '*' ? v.trim() !== '' : v.toLowerCase().includes(text.toLowerCase()));
  const fits = (g: Figure) => g.axes.length >= (f.subplots ?? 1)
    && (!f.series || g.axes.some(a => a.series.length >= f.series!))
    && has(f.title, [g.title, ...g.axes.map(a => a.title)]) && has(f.xlabel, g.axes.map(a => a.xlabel)) && has(f.ylabel, g.axes.map(a => a.ylabel))
    && (!f.xscale || g.axes.some(a => a.xscale === f.xscale));
  if (figs.some(fits)) return { ok: true, text: 'Diagramm passt' };
  const want = [f.subplots && `${f.subplots} Teildiagrammen`, f.series && `${f.series} Kurven in einem Teildiagramm`, f.title && `Titel „${f.title}“`,
    f.xlabel && `x-Achse „${f.xlabel}“`, f.ylabel && `y-Achse „${f.ylabel}“`, f.xscale === 'log' && 'logarithmische x-Achse'].filter(Boolean);
  return { ok: false, text: `Kein Diagramm mit ${want.join(', ').replace(/„\*“/g, 'beschriftet') || 'diesen Eigenschaften'}` };
}

function checkBlock(c: BlockCheck, ctx: LearnContext): CheckResult {
  const raw = findBlocks(ctx.model(), c.block), name = label(c.block);
  if (raw.length < (c.count ?? 1)) return { ok: false, text: raw.length ? `${c.count} Blöcke ${name} erwartet, im Modell sind ${raw.length}` : `Im Modell fehlt ein Block ${name}` };
  if (!c.params) return { ok: true, text: `${name} ist da` };
  let resolved: Model | undefined;
  try { resolved = ctx.runnable(); } catch { /* Parameter noch nicht berechnet: dann die eingetragenen Werte */ }
  const value = (id: string, p: string) => resolved?.blocks.find(b => b.id === id)?.params[p] ?? raw.find(b => b.id === id)!.params[p] ?? byType.get(raw.find(b => b.id === id)!.type)?.params.find(d => d.name === p)?.default;
  const wrong: string[] = [];
  for (const b of raw) {
    wrong.length = 0;
    for (const [p, want] of Object.entries(c.params)) {
      const got = value(b.id, p);
      const ok = typeof want === 'number' ? (Array.isArray(got) ? got.length === 1 && close(got[0], want, c.tol) : close(Number(got), want, c.tol)) : String(got).replace(/\s/g, '') === want.replace(/\s/g, '');
      if (!ok) wrong.push(`${p} ist ${Array.isArray(got) ? show(got as number[]) : got}, erwartet ${want}`);
    }
    if (!wrong.length) return { ok: true, text: `${b.id} ist richtig eingestellt` };
  }
  return { ok: false, text: `${raw.length === 1 ? raw[0].id : name}: ${wrong.join('; ')}` };
}

function checkLine({ line: l }: LineCheck, ctx: LearnContext): CheckResult {
  const m = ctx.model(), from = new Set(findBlocks(m, l.from).map(b => b.id)), to = new Set(findBlocks(m, l.to).map(b => b.id));
  const ok = m.lines.some(x => from.has(x.from.block) && to.has(x.to.block) && (!l.output || x.from.port === l.output - 1) && (!l.input || x.to.port === l.input - 1));
  return { ok, text: ok ? `${label(l.from)} → ${label(l.to)} ist verbunden` : `Es fehlt die Leitung von ${label(l.from)}${l.output ? ` (Ausgang ${l.output})` : ''} nach ${label(l.to)}${l.input ? ` (Eingang ${l.input})` : ''}` };
}

function checkSetting(c: SettingCheck, ctx: LearnContext): CheckResult {
  const m = ctx.model(), got = c.setting === 'solver' ? m.solver ?? 'rk4' : m[c.setting];
  const ok = typeof c.value === 'number' ? close(Number(got), c.value, c.tol) : got === c.value;
  const name = { stopTime: 'Stoppzeit', step: 'Schrittweite', solver: 'Solver' }[c.setting];
  return { ok, text: ok ? `${name} stimmt` : `${name} ist ${got}, erwartet ${c.value}` };
}

async function checkSignal(c: SignalCheck, ctx: LearnContext): Promise<CheckResult> {
  const { t, y } = await probe(ctx.runnable(), c.signal, c.port, ctx.csharp?.()), name = `Signal an ${label(c.signal)}`, tol = c.tol ?? 1e-3;
  const at = (time: number) => y[Math.min(y.length - 1, Math.max(0, Math.round(time / (t[1] - t[0]))))];
  const final = y[y.length - 1];
  if (c.at !== undefined && c.value !== undefined && !close(at(c.at), c.value, tol))
    return { ok: false, text: `${name} ist bei t = ${c.at} s ${num(at(c.at))}, erwartet ${c.value}` };
  if (c.final !== undefined && !close(final, c.final, tol)) return { ok: false, text: `${name} endet bei ${num(final)}, erwartet ${c.final}` };
  const lo = Math.min(...y), hi = Math.max(...y);
  if (c.min !== undefined && lo < c.min - tol * Math.max(1, Math.abs(c.min))) return { ok: false, text: `${name} geht bis ${num(lo)} hinunter, erlaubt sind ${c.min}` };
  if (c.max !== undefined && hi > c.max + tol * Math.max(1, Math.abs(c.max))) return { ok: false, text: `${name} geht bis ${num(hi)} hinauf, erlaubt sind ${c.max}` };
  if (c.overshoot) {
    const ref = c.overshoot.reference ?? final;
    const os = ref ? Math.max(0, 100 * (ref > 0 ? hi - ref : ref - lo) / Math.abs(ref)) : 0;
    if (c.overshoot.max !== undefined && os > c.overshoot.max) return { ok: false, text: `Überschwingen ${os.toFixed(1)} %, erlaubt sind höchstens ${c.overshoot.max} %` };
    if (c.overshoot.min !== undefined && os < c.overshoot.min) return { ok: false, text: `Überschwingen ${os.toFixed(1)} %, erwartet mindestens ${c.overshoot.min} %` };
  }
  return { ok: true, text: `${name} stimmt` };
}

/** Prüft eine Bedingung. Fehler in der Prüfung selbst (Modell nicht simulierbar …) zählen als nicht bestanden. */
export async function runCheck(c: Check, ctx: LearnContext): Promise<CheckResult> {
  let r: CheckResult;
  try {
    if ('var' in c) r = await checkVar(c, ctx);
    else if ('expr' in c) r = await checkExpr(c, ctx);
    else if ('output' in c || 'outputMatch' in c) {
      const lines = ctx.output(), want = (c as OutputCheck).output, match = (c as OutputCheck).outputMatch;
      const ok = want !== undefined ? lines.some(l => l.includes(want)) : lines.some(l => new RegExp(match!).test(l));
      r = { ok, text: ok ? 'Ausgabe stimmt' : `Im Command Window fehlt „${want ?? match}“` };
    } else if ('source' in c) {
      const src = ctx.source();
      const found = src !== undefined && new RegExp(c.source, 'm').test(src);
      r = src === undefined ? { ok: false, text: 'Es ist kein Skript offen' } : { ok: found !== !!c.absent, text: found === !!c.absent ? `Das Skript ${c.absent ? 'enthält' : 'enthält nicht'} ${c.source}` : 'Skript passt' };
    } else if ('figure' in c) r = checkFigure(c, ctx);
    else if ('block' in c) r = checkBlock(c, ctx);
    else if ('line' in c) r = checkLine(c, ctx);
    else if ('connected' in c) {
      const open = openInputs(ctx.model());
      r = { ok: !open.length, text: open.length ? openInputText(open[0]) : 'Alle Eingänge sind verbunden' };
    } else if ('setting' in c) r = checkSetting(c, ctx);
    else if ('signal' in c) r = await checkSignal(c, ctx);
    else if ('device' in c) { deviceModel(ctx.model()); r = { ok: true, text: 'Das Modell passt auf das Gerät' }; }
    else if ('board' in c) { const name = ctx.board?.(); r = { ok: !!name, text: name ? `Verbunden mit ${name}` : 'Kein Board verbunden (Start → Gerät verbinden)' }; }
    else r = { ok: false, text: `Unbekannte Prüfung ${JSON.stringify(c)}` };
  } catch (e) { r = { ok: false, text: (e as Error).message }; }
  return r.ok || !c.message ? r : { ok: false, text: c.message };
}

/** Alle Prüfungen einer Aufgabe; der Ausdruck-Workspace wird dabei nacheinander gefragt. */
export async function runChecks(checks: Check[], ctx: LearnContext): Promise<CheckResult[]> {
  const out: CheckResult[] = [];
  for (const c of checks) out.push(await runCheck(c, ctx));
  return out;
}
