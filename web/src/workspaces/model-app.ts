// Ansicht für Modelle: Blockdiagramm mit Bibliothek, Eigenschaften und Scope-Fenstern; Simulation per Ribbon.
import { LitElement, html, nothing, render, svg } from 'lit';
import { live } from 'lit/directives/live.js';
import { editable } from '../ui/editable';
import { unsafeSVG } from 'lit/directives/unsafe-svg.js';
import { customElement, query, state } from 'lit/decorators.js';
import { messageDialog, promptDialog } from '@klaus-liebler/ui-shell/shell/dialogs.ts';
import { firstHit, haltText, parseHalt, withHaltProbes } from '../engine/breakpoints';
import type { WorkspaceApp } from '@klaus-liebler/ui-shell/shell/workspace-app.ts';
import { setAppStatus } from '@klaus-liebler/ui-shell/shell/status-bar.ts';
import { setAppRibbon } from '@klaus-liebler/ui-shell/shell/ribbon.ts';
import { library, byType, onLibraryChange, MB_COLORS } from '../engine/library';
import { expressionsOf, numericParams, problemOf, withValues, workspaceSignals, type Values } from '../engine/expressions';
import { BUFFER_S, SOLVERS, type BlockInstance, type Diagram, type Line, type Shape, type ShapeType, type Solver } from '../engine/model';
import { fiabSetup, isFiab } from '../engine/fiab';
import { Cap, ioCap, ioPins, ioProblems, isIo, SERVO_PIN, type Recording } from '../engine/io';
import { isSensor, sensorList } from '../engine/sensors';
import { BOARDS, boardOf, DEFAULT_BOARD, pinChoices, type Board, type BoardId } from '../engine/boards';
import { keyName, knobOf, knobProblem, limit, stepped } from '../engine/knob';
import { DeviceRun } from '../engine/device-run';
import { Realtime, type LiveRun } from '../engine/realtime';
import { startTicker, type StopTicker } from '../engine/ticker';
import type { SimResult } from '../engine/simulator';
import { simulate, validate } from '../engine/sim-core';
import { DiagramEditor, DBL_CLICK_MS } from '../ui/diagram';
import { ScopeWindow, type ScopeData } from '../ui/scope-window';
import { MechanicsWindow, type MbData } from '../ui/mechanics-view';
import { CharacteristicWindow } from '../ui/characteristic-window';
import { withIcon } from './ribbon-icons';
import { output } from './output-panel';
import { knobWidget, toggleWidget } from '../ui/knob';
import { displayWidget } from '../ui/displays';
import { DISPLAYS, WINDOWED } from '../engine/displays';
import { applyTriggers, STOPPERS, type TriggerState } from '../engine/trigger';
import { spectrum } from '../engine/spectrum';
import { openInputText, openInputs } from '../engine/checks';
import { curvePath, look, portY } from '../ui/symbols';
import { lookupProblem, parseCsv, toCsv } from '../engine/lookup';
import { signalProblem } from '../engine/signal-editor';
import { signalDraw } from '../ui/signal-draw';
import { ptnOf, type Ptn } from '../engine/ptn';
import { allBlocks, flatten, keyOf, MASK_NAME, portsOf, reconnect } from '../engine/submodel';
import { newTwin, outputsOf, type Twin } from '../engine/output-once';
import { DEFAULT_STOP, HW_STOP, hasIo } from '../engine/hw-defaults';
import { combine, rateColors, sampleTimes, type Rate } from '../engine/sample-times';
import { SHAPES, shapeProps } from '../ui/shapes';
import { scripts } from '../script/engine';
import { runs, type RunSignal } from '../engine/runs';
import { CS_PREFIX } from '../csharp/dotnet';
import { csharp, model } from '../model-store';
import { baseName, modelText, openFile, parse, parseStopTime, saveFile, showStopTime, usesCSharp } from '../model-io';
import type { Model } from '../engine/model';
import { formatVector, ownInputsOf, parseVector, portable, rangeOf, resolve, type BlockType, type ParamDef, type ParamValue } from '../engine/block';
import { exposeParam, shiftPorts, unexposeParam } from '../engine/param-ports';
import { log } from '../log';
import { ModelDoc, documents } from '../project/documents';
import { copyShareLink, createFile, guarded } from '../project/editors';
import { project } from '../project/project';
import { explorerShown, toggleExplorer } from '../project/project-explorer';
import { connectedDevice, deviceConnection, ensureDevice } from './monitor-app';
import './model-app.css';

/** Kleines Symbol für Parameter, die im Betrieb einstellbar sind (Schieberegler) */
/** Einheit eines Zahlenparameters, aus dem Namen (_Hz, _Prozent, _rad) oder der Hilfe („… in s“) */
function unitOf(d: ParamDef) {
  if (d.check || d.options || d.key || typeof d.default === 'string') return '';
  const suffix = /_(Hz|Prozent|rad)$/.exec(d.name)?.[1];
  if (suffix) return suffix === 'Prozent' ? '%' : suffix;
  return /\bin (s|ms|Hz|%|V|rad|°C)(?=[\s.,;)]|$)/.exec(d.help ?? '')?.[1] ?? '';
}
const PALETTE = 'matperfekt.palette';
const TUNE = svg`<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M2 4h12M2 8h12M2 12h12" stroke="currentColor" stroke-width="1.2"/><circle cx="5" cy="4" r="1.8"/><circle cx="11" cy="8" r="1.8"/><circle cx="7" cy="12" r="1.8"/></svg>`;

/** Zwei Ribbons: reine Software-Simulation und Läufe mit Hardware (Echtzeit, Auf Gerät, Aufzeichnen) */
const SIM_TAB = 'Simulation', HW_TAB = 'Hardware';

/** Spalten der Stützpunkt-Tabelle: Parameter und Überschriften */
interface CurveTable { x: string; y: string; hx: string; hy: string }
const LOOKUP_TABLE: CurveTable = { x: 'X', y: 'Y', hx: 'x', hy: 'y' };
const SIGNAL_TABLE: CurveTable = { x: 'Zeiten', y: 'Werte', hx: 't in s', hy: 'Wert' };

@customElement('model-app')
export class ModelApp extends LitElement implements WorkspaceApp {
  @state() private selected: BlockInstance | null = null;
  @state() private selectedLine = false;
  /** Fenster eines Blocks (Scope, XY-Graph, 3D-Welt) per Doppelklick geöffnet: Eigenschaften zu, bis wieder etwas markiert wird */
  @state() private propsHidden = false;
  /** Nach einem Klick auf einen Block: Eigenschaften erst, wenn kein zweiter Klick (Doppelklick) folgt (Klaus, 9.12.) */
  @state() private propsWait = false;
  private waitTimer = 0;
  /** Mehrere Elemente markiert: so viele, sonst 0 */
  @state() private multi = 0;
  /** Geöffnetes Submodell: Namen der Submodell-Blöcke von außen nach innen */
  @state() private path: string[] = [];
  /** Ports des geöffneten Submodells vor der letzten Änderung */
  private ports = portsOf(undefined);
  /** Breite des Eigenschaften-Panels in Pixeln */
  @state() private propsWidth = Number(localStorage.getItem('matperfekt.propsWidth')) || 260;
  /** Markierte Grafik */
  @state() private shape?: Shape;
  @state() private result: { text: string; kind: 'ok' | 'error' | 'idle' | 'busy' | 'warning' } = { text: 'Bereit', kind: 'idle' };
  @state() private libVersion = 0;
  @state() private rev = 0;
  /** Blockbibliothek links; ausgeblendet bleibt eine schmale Leiste. Gemerkt, beim ersten Start eingeblendet */
  @state() private palette = localStorage.getItem(PALETTE) !== '0';
  @state() private filter = '';
  @state() private menu?: { line: Line; x: number; y: number };
  @state() private zoom = 1;
  /** Raster zeigen; gilt für alle Modelle */
  @state() private grid = localStorage.getItem('matperfekt.grid') !== '0';
  /** Abtastzeit-Farben an Blöcken und Leitungen */
  @state() private rates = localStorage.getItem('matperfekt.rates') === '1';
  private rateCache?: { key: string; rates: Map<string, Rate>; cls: (r: Rate) => string; legend: { cls: string; text: string }[] };
  /** Schrittweise Simulation: Nummer des gezeigten Schritts */
  @state() private at?: number;
  private sim?: SimResult;
  /** Lauf in Echtzeit */
  @state() private live?: LiveRun;
  private stopTicker: StopTicker = () => {};
  /** Messung vom Gerät, mit der das Modell rechnet */
  private recording?: Recording;
  /** true: das Gerät misst, 'fetch': Werte kommen */
  @state() private capturing: boolean | 'fetch' = false;
  /** Offene Fenster: Scopes und 3D-Ansichten der Mehrkörper-Welten */
  private windows = new Map<string, ScopeWindow | MechanicsWindow>();
  /** Offene Fenster „Kennlinie erstellen“ je Block „Kennlinie messen“ */
  private sweeps = new Map<string, CharacteristicWindow>();
  /** Lauf für die Kennlinie: Echtzeit ohne Stoppzeit, auch wenn das Modell eine hat */
  private endlessRun = false;
  @query('.ma-center') private center!: HTMLElement;
  /** Ausgerechnete Ausdrücke in Blockparametern */
  private values: Values = new Map();
  private asked = 0;
  /** Im Betrieb eingestellte Werte der Blöcke "Variable Value" */
  private knobs = new Map<string, number>();
  /** Eingabefelder im Ribbon (ui-shell kennt dort nur Schaltflächen): Zeit und Solver in der Gruppe „Simulation“, das Board in „Hardware“ */
  private settings = Object.assign(document.createElement('div'), { className: 'ma-fields ma-settings' });
  /** Dieselben Felder noch einmal im Reiter „Hardware“ (Stoppzeit gesperrt bei „Endzeit unbestimmt“) */
  private settingsHw = Object.assign(document.createElement('div'), { className: 'ma-fields ma-settings-hw' });
  private boardField = Object.assign(document.createElement('div'), { className: 'ma-fields ma-board' });
  /** Das angezeigte Dokument; sein Inhalt steht zum Bearbeiten in model. */
  private doc?: ModelDoc;
  @query('#diagram') private svg!: SVGSVGElement;
  editor!: DiagramEditor;

  protected createRenderRoot() { return this; }

  /** Eigenschaftenfenster offen: rechts angedockt, die Zeichenfläche wird schmaler (model-app.css, Klasse props-open) */
  private get propsOpen() { return !!(this.selected || this.shape || this.multi) && !this.propsHidden && !this.propsWait; }


  /** Block nach dem Andocken des Eigenschaftenfensters wieder ganz sichtbar machen: sanft verschieben, Zoom bleibt */
  private keepVisible(id: string) {
    const g = this.svg.querySelector(`[data-block="${CSS.escape(id)}"]`);
    if (!g || !this.propsOpen) return;
    const b = g.getBoundingClientRect(), s = this.svg.getBoundingClientRect(), m = 24;
    const dx = b.right > s.right - m ? Math.min(b.right - s.right + m, b.left - s.left - m) : b.left < s.left + m ? b.left - s.left - m : 0;
    const dy = b.bottom > s.bottom - m ? Math.min(b.bottom - s.bottom + m, b.top - s.top - m) : 0;
    if (!dx && !dy) return;
    let done = 0;
    const steps = matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 8;
    const step = () => { done++; this.editor.scrollBy(dx / steps, dy / steps); if (done < steps) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }

  protected firstUpdated() {
    this.editor = new DiagramEditor(this.svg, model);
    this.editor.onSelect = b => {
      const s = this.editor.selected;
      // Fenster per Doppelklick offen: Eigenschaften bleiben zu, solange derselbe Block markiert bleibt (Neuladen nach dem Öffnen)
      this.propsHidden &&= !!b && b.id === this.selected?.id;
      this.selected = b; this.multi = this.editor.count > 1 ? this.editor.count : 0; this.selectedLine = s?.kind === 'line'; this.shape = s?.kind === 'shape' ? model.shapes?.[s.id as number] : undefined;
      this.draw();
    };
    this.editor.onChange = () => this.commit();
    // Klick auf einen Block: Ist das Eigenschaftenfenster zu, dockt es erst nach der Doppelklickzeit an (Klaus, 9.12.), sonst
    // verschöbe sich die Zeichenfläche zwischen den beiden Klicks. Ist es schon offen, zeigt es gleich den neuen Block
    this.editor.onBlockClick = b => {
      clearTimeout(this.waitTimer);
      if (this.propsOpen) { this.propsHidden = false; return; }
      this.propsHidden = false; this.propsWait = true;
      // Wird der Block noch gezogen, erst beim Loslassen andocken: Die Zeichenfläche ändert sich nicht unter der Maus
      const show = () => { this.propsWait = false; void this.updateComplete.then(() => this.keepVisible(b.id)); };
      let held = true;
      const up = () => { held = false; };
      window.addEventListener('mouseup', up, { once: true, capture: true });
      this.waitTimer = window.setTimeout(() => {
        if (!held) { show(); return; }
        window.removeEventListener('mouseup', up, { capture: true });
        window.addEventListener('mouseup', () => { if (this.propsWait) show(); }, { once: true, capture: true });
      }, DBL_CLICK_MS);
    };
    this.editor.onLineMenu = (line, x, y) => { this.editor.select({ kind: 'line', id: this.editor.model.lines.indexOf(line) }); this.menu = { line, x, y }; };
    // Doppelklick auf einen Block. Regel (Klaus, 8.12.): öffnet er ein eigenes Fenster, schließt das Eigenschaftenfenster,
    // das der erste Klick geöffnet hat; ein einfacher Klick auf einen Block zeigt die Eigenschaften wieder
    this.editor.onOpen = b => { clearTimeout(this.waitTimer); this.propsWait = false; if (this.openBlock(b) === 'window') this.propsHidden = true; };
    this.editor.onRename = l => void this.rename(l);
    this.editor.onBlockRenamed = (b, old) => {
      // Auch die Blöcke im Inneren eines umbenannten Submodells heißen jetzt anders
      const from = keyOf(this.path, old), to = this.key(b), moved = (k: string) => k === from || k.startsWith(from + '/') ? to + k.slice(from.length) : undefined;
      for (const [k, w] of [...this.windows]) { const n = moved(k); if (n) { w.close(); this.windows.delete(k); void this.updateComplete.then(() => this.openScope(n)); } }
      for (const [k, v] of [...this.knobs]) { const n = moved(k); if (n) { this.knobs.delete(k); this.knobs.set(n, v); } }
      for (const [k, w] of [...this.sweeps]) if (moved(k)) { w.close(); this.sweeps.delete(k); }
    };
    this.editor.onZoom = () => (this.zoom = this.editor.scale);
    this.editor.onHint = text => (this.result = { text, kind: 'warning' });
    this.editor.grid = this.grid;
    this.editor.problem = b => problemOf(b, this.values) ?? this.ioProblems().get(this.key(b)) ?? (b.type === 'VariableValue' ? knobProblem(this.knob(b)) : undefined)
      ?? (!this.path.length && b.type === 'SubIn' ? 'Gehört in ein Submodell' : undefined);
    this.editor.widget = (b, g) => {
      if (DISPLAYS.has(b.type)) { displayWidget(g, b.type, this.displayParams(b), this.displayValue(b)); return; }
      if (b.type === 'Toggle') { toggleWidget(g, this.switchOn(b), () => this.turn(b, this.switchOn(b) ? 0 : 1)); return; }
      if (b.type !== 'VariableValue' || knobProblem(this.knob(b))) return;
      knobWidget(g, this.knob(b), this.knobValue(b), (v, done) => this.turn(b, v, done));
    };
    this.editor.numeric = b => numericParams(this.unmasked(b), this.values);
    this.editor.pinTag = pin => this.board().pinTag(pin);
    this.editor.rate = b => (this.rates ? this.rateOf(this.key(b)) : undefined);
    this.editor.lineRate = l => {
      if (!this.rates) return undefined;
      // Ausgang eines Submodells: die Abtastzeit an seinem Block „Submodellausgang“
      const sub = this.editor.model.blocks.find(b => b.id === l.from.block && b.type === 'Submodel'), out = sub && portsOf(sub.sub).out[l.from.port];
      return this.rateOf(out ? keyOf([...this.path, sub.id], out.id) : keyOf(this.path, l.from.block));
    };
    this.editor.value = (id, port) => {
      // Ausgang eines Submodells: der Wert an seinem Block "Submodellausgang"
      const sub = this.editor.model.blocks.find(b => b.id === id && b.type === 'Submodel'), out = sub && portsOf(sub.sub).out[port];
      if (out) return this.portValue(keyOf([...this.path, id], out.id), 0);
      return this.portValue(keyOf(this.path, id), port);
    };
    this.editor.width = (id, port) => this.sim?.vectors?.get(keyOf(this.path, id))?.out[port] ?? 1;
    scripts.onWorkspace = () => this.evaluate();
    window.addEventListener('mousedown', e => { if (this.menu && !(e.target as Element).closest?.('.ma-menu')) this.menu = undefined; }, true);
    const shell = document.querySelector<LitElement>('app-shell');
    shell?.addController({ hostUpdated: () => {
      // Felder an das Ende der Gruppe hängen; ui-shell rendert die Gruppen neu, dann wieder einhängen
      const place = (el: HTMLElement, tab: string, group: string) => {
        const bar = shell.querySelector(`.rb-groups[aria-label="${tab}"]`);
        const body = [...bar?.querySelectorAll('.rb-group') ?? []].find(g => g.querySelector('.rb-group-caption')?.textContent?.trim().startsWith(group))?.querySelector('.rb-group-body');
        if (!body) el.remove(); else if (el.parentElement !== body) body.append(el);
      };
      place(this.settings, SIM_TAB, 'Vorbereiten');
      place(this.settingsHw, HW_TAB, 'Zeit und Solver');
      place(this.boardField, HW_TAB, 'Zielhardware');
    } });
    addEventListener('explorer-toggle', () => this.requestUpdate());   // Ribbon-Knopf „Dateiliste“
    deviceConnection.onChange(() => this.requestUpdate()); // Verbinden/Trennen im Reiter „Hardware“
    window.addEventListener('keydown', e => { this.onKey(e); this.onKnobKey(e); this.onEscape(e); });
    // F5 simuliert, Umschalt+F5 hält an (wie Ausführen/Stopp im Skript)
    window.addEventListener('keydown', e => {
      if (e.key !== 'F5' || this.hidden || !this.doc || e.ctrlKey || e.altKey || e.metaKey || (e.target as Element).closest?.('.monaco-editor, input, textarea, select')) return;
      e.preventDefault();
      if (e.shiftKey) this.halt(); else this.simulate();
    });
    onLibraryChange(() => { this.libVersion++; this.editor.render(); });
    project.subscribe(() => this.requestUpdate());
    // Im Hintergrund läuft die Echtzeit weiter (Takt aus dem Worker, engine/ticker.ts); fehlt Rechenzeit, zeigt die Statuszeile sie gelb
    window.addEventListener('pagehide', () => this.stopLive());
  }

  onShow() { this.editor?.render(); this.draw(); void this.ensureBlocks(); }

  /** Zeigt ein anderes Dokument (project/documents.ts). */
  showDoc(d: ModelDoc | undefined) {
    this.stopLive();
    this.knobs.clear();
    this.recording = undefined;
    this.doc = d;
    if (!d) {
      Object.assign(model, { blocks: [], lines: [], shapes: undefined });
      this.path = [];
      this.editor.open(model);
      this.sim = undefined;
      this.closeWindows();
      this.draw();
      this.result = { text: 'Kein Modell geöffnet', kind: 'idle' };
      return;
    }
    this.at = undefined;
    this.sim = undefined;
    this.closeWindows();
    this.path = [];
    this.load(!this.needsBlocks); // sonst simuliert ensureBlocks() nach dem Kompilieren
    this.editor.fit();
    this.reportTwin();
    void this.ensureBlocks();
  }

  /** Datei von außen geändert und neu geladen (project/watch.ts): Diagramm neu zeichnen, neu simulieren */
  reloaded(d: unknown) { if (d === this.doc) { this.load(); this.reportTwin(); project.changed(); } }
  /** Läuft gerade etwas mit diesem Modell (Simulation, Echtzeit, Hardware)? Dann erst danach neu laden */
  busyWith(d: unknown): string | undefined { return d === this.doc && this.running ? 'Simulation läuft' : undefined; }

  private load(run = true) {
    Object.assign(model, { solver: undefined, relTol: undefined, maxStep: undefined, zeroCrossing: undefined, buffer: undefined, board: undefined, shapes: undefined, finalStateVar: undefined, initialStateVar: undefined }, this.doc!.model);
    // Rückgängig ändert das Modell, nicht die offenen Scope-Fenster
    for (const { block: b, key } of allBlocks(model)) {
      const w = this.windows.get(key);
      if (w) b.window = w.pos; else if (b.window?.open) this.openScope(key);
    }
    this.values = new Map();
    this.show(this.path);
    this.rev++;
    if (run) this.run();
  }

  /** Dokumente, deren doppelte Ausgänge schon gemeldet sind (einmal je Ausgang, nicht bei jedem Tabwechsel) */
  private twins = new WeakMap<ModelDoc, string>();
  private showTwin(t: Twin) {
    log('Modell', `${t.message} (${t.added.output}: „${t.existing.key}“ und „${t.added.key}“)`, 'error');
    void messageDialog({ title: 'Ausgang doppelt', message: t.message });
  }
  /** Ein Hardware-Ausgang darf nur einmal im Modell vorkommen: Die letzte Änderung zurücknehmen, wenn sie einen zweiten Block dafür bringt */
  private rejectTwin(): boolean {
    const after = outputsOf(model, this.values);
    if (after.length < 2) return false;
    const twin = newTwin(after, outputsOf(this.doc!.model, this.values));
    if (!twin) return false;
    const selected = this.selected?.id, focus = document.activeElement;
    // Feld mit dem abgelehnten Wert verlassen, sonst bliebe er stehen (editable() schont das fokussierte Feld)
    if (focus instanceof HTMLElement && this.contains(focus)) focus.blur();
    this.load();
    if (selected !== undefined && this.editor.model.blocks.some(b => b.id === selected)) this.editor.select({ kind: 'block', id: selected });
    this.requestUpdate();
    this.showTwin(twin);
    return true;
  }
  /** Geöffnetes Modell (oder ein neu berechneter Ausdruck) mit doppeltem Ausgang: melden, das Modell bleibt zum Reparieren offen */
  private reportTwin() {
    const twin = this.doc && newTwin(outputsOf(model, this.values)), key = twin ? `${twin.added.output} ${twin.added.key}` : '';
    if (!this.doc || this.twins.get(this.doc) === key) return;
    this.twins.set(this.doc, key);
    if (twin) this.showTwin(twin);
  }

  /** Nach jeder Änderung: Rückgängig-Stapel, neu simulieren. */
  /** Hatte das Modell beim letzten Stand schon Hardware-Blöcke? (Stoppzeit 30 s beim ersten) */
  private hadIo = false;

  private commit() {
    if (!this.doc || this.rejectTwin()) return;
    // Andere Ein- oder Ausgänge im Submodell: Leitungen außen an den Block anpassen
    const now = portsOf(this.editor.model), parent = this.diagramAt(this.path.slice(0, -1));
    if (parent && this.path.length) reconnect(parent, this.path.at(-1)!, this.ports, now);
    this.ports = now;
    // Erster Hardware-Block im Modell: Standard-Stoppzeit 10 s wird 30 s (Zeit zum Drehen, Drücken, Zuschauen); im selben Rückgängig-Schritt.
    // Nur ohne „Endzeit unbestimmt“: sonst laufen die Hardware-Läufe ohnehin bis Stopp
    const io = hasIo(model);
    if (io && !this.hadIo && model.stopTime === DEFAULT_STOP && model.untilStop === false) { model.stopTime = HW_STOP; log('Simulation', `Stoppzeit ${HW_STOP} s: Standard für Modelle mit Hardware-Blöcken`); }
    this.hadIo = io;
    this.doc.history.push(modelText(model));
    this.linkBlocks();
    this.rev++;
    this.run();
    project.changed();
  }

  /** Diagramm des Submodells am Pfad, undefined wenn es den Pfad nicht mehr gibt */
  private diagramAt(path: string[]): Diagram | undefined {
    let d: Diagram | undefined = model;
    for (const id of path) d = d?.blocks.find(b => b.id === id && b.type === 'Submodel')?.sub;
    return d;
  }

  /** Zeigt ein Submodell; ohne Rückgängig-Eintrag, das Modell ändert sich dabei nicht. */
  private show(path: string[]) {
    while (path.length && !this.diagramAt(path)) path = path.slice(0, -1);
    const d = this.diagramAt(path)!;
    this.path = path;
    this.ports = portsOf(d);
    this.hadIo = hasIo(model);
    this.editor.open(d);
  }

  /** Öffnet ein Submodell (Doppelklick) oder geht zurück nach außen. */
  enter(path: string[]) {
    this.show(path);
    this.editor.fit();
  }

  /** Name eines Blocks im geöffneten Diagramm nach dem Auflösen der Submodelle */
  private key(b: BlockInstance) { return keyOf(this.path, b.id); }
  /** Block in einem maskierten Submodell: so, wie er gerechnet wird (Maskenparameter in die Ausdrücke eingesetzt) */
  private unmasked(b: BlockInstance): BlockInstance {
    if (b.type === 'Submodel' || !this.path.some((_, i) => this.diagramAt(this.path.slice(0, i))?.blocks.find(x => x.id === this.path[i])?.mask)) return b;
    const f = this.flat().blocks.find(x => x.id === this.key(b));
    return f ? { ...b, params: f.params } : b;
  }

  /** Das Modell ohne Submodelle; bei doppelten Namen so, wie es ist (der Fehler kommt beim Simulieren). */
  private flat(): Model { try { return flatten(model); } catch { return model; } }

  /** Das Modell benutzt die C#-Blöcke der Bibliothek: es speichert deren Code mit. */
  linkBlocks() {
    const code = csharp.compiled();
    if (this.doc && code && usesCSharp(model) && allBlocks(model).every(({ block: b }) => !b.type.startsWith(CS_PREFIX) || byType.has(b.type))) this.doc.code = code;
  }

  /** Das Modell benutzt C#-Blöcke, und in der Bibliothek stehen gerade andere. */
  private get needsBlocks() { return !!this.doc?.code && usesCSharp(this.doc.model) && csharp.compiled() !== this.doc.code; }

  /** Stellt die C#-Blöcke dieses Modells bereit. */
  private async ensureBlocks() {
    if (!this.needsBlocks) return;
    const d = this.doc!, ok = await csharp.compile(d.code!);
    if (d !== this.doc) return; // inzwischen anderer Tab
    if (ok) this.run();
    else this.result = { text: 'C#-Blöcke des Modells ließen sich nicht kompilieren (siehe Meldungen)', kind: 'error' };
    this.editor.render();
  }

  /** Modell aus einem C#-Skript. update: das angezeigte ändern (Rückgängig geht), sonst in den Tab "Skriptmodell". */
  replaceModel(m: Model, update = false) {
    if (!project.ready) return; // Ordner inzwischen geschlossen
    if (!update || !this.doc) documents.select(documents.list.find((d): d is ModelDoc => d instanceof ModelDoc && d.name === 'Skriptmodell' && !d.file)
      ?? new ModelDoc('Skriptmodell', { ...m, blocks: [], lines: [] }));
    // Leitungen, die es schon gab, behalten Namen und Verlauf: das Skript kennt beides nicht
    const end = (l: Line) => JSON.stringify([l.from, l.to]), old = new Map((update ? model.lines : []).map(l => [end(l), l]));
    // Ebenso Fensterlagen, Inhalte von Submodellen und Grafik
    const keep = new Map((update ? model.blocks : []).map(b => [b.id, { window: b.window, sub: b.sub }]));
    this.doc!.history.push(modelText({ ...m, shapes: m.shapes ?? (update ? model.shapes : undefined), blocks: m.blocks.map(b => ({ ...keep.get(b.id), ...b })), lines: m.lines.map(l => ({ ...old.get(end(l)), ...l })) }));
    if (!update) this.path = [];
    this.load();
    this.reportTwin();
    if (!update) this.editor.fit();
    this.linkBlocks();
    project.changed();
  }

  undo() { if (this.doc?.history.undo() !== undefined) { this.load(); project.changed(); } }
  redo() { if (this.doc?.history.redo() !== undefined) { this.load(); project.changed(); } }

  /** Modelldatei von außerhalb als neue Datei ins Projekt übernehmen. */
  async importFile() {
    const f = await openFile();
    if (!f) return;
    parse(f.text); // kaputte Dateien gar nicht erst anlegen
    await createFile('model', f.text, baseName(f.name));
  }

  /** Kopie außerhalb des Projekts speichern. */
  async exportFile() {
    if (!this.doc) return;
    try {
      const saved = await saveFile(this.doc.name, this.doc.fileText(this.doc.name));
      if (!saved) return;
      log('Modell', `Kopie gespeichert als ${saved}`);
    } catch (e) {
      log('Modell', `Speichern fehlgeschlagen: ${(e as Error).message}`, 'error');
    }
  }

  private knob(b: BlockInstance) { return knobOf(numericParams(b, this.values)); }
  private knobValue(b: BlockInstance, key = this.key(b)) { const k = this.knob(b); return limit(k, this.knobs.get(key) ?? k.start); }
  /** Stellung eines Schalters (Toggle): im Lauf umgelegt oder der Startwert */
  private switchOn(b: BlockInstance, key = this.key(b)) { return (this.knobs.get(key) ?? Number(numericParams(b, this.values).Startwert)) !== 0; }
  /** done = false: der Slider bewegt sich noch, dann darf das Diagramm nicht neu entstehen. */
  private turn(b: BlockInstance, v: number, done = true, key = this.key(b)) { this.knobs.set(key, v); this.run(done); this.requestUpdate(); }

  /** Modell zum Simulieren, mit den Werten der Bedienelemente */
  /** Modell mit berechneten Parametern (Workspace) und ohne Submodelle; wirft, solange etwas fehlt */
  runnable(hw = false): Model {
    const m = withValues(flatten(model), this.values);
    return { ...m, ...(hw && { stopTime: this.endlessRun ? Infinity : this.hwStop() }), blocks: m.blocks.map(b => (this.knobs.has(b.id) ? { ...b, params: { ...b.params, Startwert: this.knobs.get(b.id)! } } : b)) };
  }

  /** Tasten der Blöcke "Variable Value" */
  private onKnobKey(e: KeyboardEvent) {
    if (this.hidden || !this.doc || e.ctrlKey || e.metaKey || e.altKey) return;
    if ((e.target as Element).closest?.('textarea, select, dialog, .monaco-editor, [contenteditable], input:not([type=range])')) return;
    const key = e.key.toLowerCase(), is = (b: BlockInstance, name: string) => String(b.params[name] ?? '').toLowerCase() === key;
    for (const { block: b, key: k } of allBlocks(model)) {
      const dir = b.type !== 'VariableValue' || knobProblem(this.knob(b)) ? 0 : is(b, 'TasteAuf') ? 1 : is(b, 'TasteAb') ? -1 : 0;
      if (dir) { e.preventDefault(); this.turn(b, stepped(this.knob(b), this.knobValue(b, k), dir), true, k); }
      if (b.type === 'Toggle' && is(b, 'Taste')) { e.preventDefault(); this.turn(b, this.switchOn(b, k) ? 0 : 1, true, k); }
    }
  }

  /** Esc schließt das Eigenschaftenfenster (hebt die Auswahl auf) */
  private onEscape(e: KeyboardEvent) {
    if (e.key !== 'Escape' || this.hidden || e.defaultPrevented || !(this.selected || this.shape || this.selectedLine || this.multi)) return;
    if ((e.target as Element).closest?.('dialog, .monaco-editor, .ma-rename, .ma-menu')) return;
    this.editor.select(null);
  }

  /** Abtastzeiten des aufgelösten Modells, neu nur nach Änderungen */
  private rateInfo() {
    const m = this.flat(), params = new Map(m.blocks.map(b => [b.id, numericParams(b, this.values)]));
    const key = JSON.stringify([m.step, m.lines.map(l => [l.from.block, l.to.block]), [...params]]);
    if (this.rateCache?.key !== key) {
      const rates = sampleTimes(m, id => params.get(id)!), { cls, legend } = rateColors(rates.values());
      this.rateCache = { key, rates, cls, legend };
    }
    return this.rateCache;
  }
  /** CSS-Klasse der Abtastzeit; ein Submodell fasst seine Blöcke zusammen */
  private rateOf(key: string) {
    const { rates, cls } = this.rateInfo(), own = rates.get(key);
    if (own) return cls(own);
    const inner = [...rates].filter(([k]) => k.startsWith(key + '/')).map(([, r]) => r);
    return inner.length ? cls(combine(inner)) : undefined;
  }
  private setRates(on: boolean) { this.rates = on; localStorage.setItem('matperfekt.rates', on ? '1' : '0'); this.editor.render(); }
  private setGrid(on: boolean) { this.grid = this.editor.grid = on; localStorage.setItem('matperfekt.grid', on ? '1' : '0'); }

  private onKey(e: KeyboardEvent) {
    if (this.hidden || !(e.ctrlKey || e.metaKey)) return;
    const t = e.target as HTMLElement;
    if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement || t.closest?.('.monaco-editor')) return;
    // Fokus in einem anderen Editor (LaTeX „Bearbeiten“ nutzt Strg+Umschalt+X für Kommentare): dessen Kürzel, nicht unsere
    if (t.isContentEditable || t.closest?.('latex-app')) return;
    const k = e.key.toLowerCase(), view = this.doc && { '+': 1.25, '=': 1.25, '-': 0.8, '0': 0 }[k];
    if (view !== undefined && !e.altKey) { e.preventDefault(); if (view) this.editor.zoom(view); else this.editor.actualSize(); }
    else if (k === 'x' && e.shiftKey && !e.altKey) { e.preventDefault(); this.togglePalette(); }
    else if (k === 'z' && !e.shiftKey) { e.preventDefault(); this.undo(); }
    else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); this.redo(); }
  }
  private togglePalette() { this.palette = !this.palette; localStorage.setItem(PALETTE, this.palette ? '1' : '0'); }
  onHide() {}

  protected willUpdate() {
    setAppStatus(this, { text: this.result.text, kind: this.result.kind,
      extra: this.doc ? html`<span class="sb-chip">${Math.round(this.zoom * 100)} %</span><span class="sb-chip">${SOLVERS[model.solver ?? 'rk4']}, ${model.step} s${model.solver === 'ode45' ? `, Toleranz ${model.relTol ?? 1e-3}` : ''}</span>` : null });
    const sel = this.selected || this.selectedLine || this.shape || this.multi, noDoc = !this.doc, d = this.doc;
    const line = this.selectedLine ? this.editor.model.lines[this.editor.selected?.id as number] : undefined;
    // Reiter wie Simulink (docs/ribbon-vorschlag.md): Simulation (laufen lassen), Modellieren, Format; „Hardware“ setzt
    // studio-app.ts aus der Gruppe „Gerät“ (immer) und den Gruppen hier zusammen
    setAppRibbon(this, [
      { id: 'model-sim', label: SIM_TAB, groups: [
        // Felder (renderSettings) hängt firstUpdated hier ein
        { label: 'Vorbereiten', commands: [] },
        { label: 'Simulieren', commands: [
          { id: 'run', label: 'Simulieren', icon: 'run', disabled: noDoc, title: 'Ganzes Modell simulieren (F5)', run: () => this.simulate() },
          { id: 'stop', label: 'Stopp', icon: 'stop', disabled: this.at === undefined && !this.live && this.capturing !== true, title: 'Echtzeit, Aufzeichnen oder schrittweise Simulation beenden (Umschalt+F5)', run: () => this.halt() },
        ] },
        { label: 'Schrittweise', commands: [
          { id: 'back', label: 'Schritt zurück', icon: 'step-out', size: 'small', disabled: noDoc || !this.at, title: 'Einen Zeitschritt zurück', run: () => this.step(-1) },
          { id: 'forward', label: 'Schritt vor', icon: 'step-over', size: 'small', disabled: noDoc, title: 'Einen Zeitschritt weiter: zeigt die Werte aller Signale', run: () => this.step(1) },
          { id: 'to-halt', label: 'Bis Haltepunkt', icon: 'continue', size: 'small', disabled: noDoc || !model.lines.some(l => l.halt), title: 'Weiterrechnen, bis eine Haltepunkt-Bedingung wahr wird (Modellieren ▸ Haltepunkt), dann diesen Schritt mit allen Werten zeigen', run: () => void this.runToHalt() },
        ] },
        { label: 'Ergebnisse', commands: [
          { id: 'data', label: 'Daten-Inspektor', icon: 'chart', title: 'Signale der Läufe vergleichen (unten im Ausgabebereich)', run: () => output.show('data') },
          withIcon({ id: 'figs', label: 'Diagramme', icon: 'chart', size: 'small', title: 'Diagramme aus Skripten (unten im Ausgabebereich)', run: () => output.show('figs') }),
        ] },
      ] },
      { id: 'model-edit', label: 'Modellieren', groups: [
        { label: 'Bibliothek', commands: [
          { id: 'palette', label: 'Bibliothek', icon: 'stack', active: this.palette, title: 'Blockbibliothek ein- oder ausblenden (Strg+Umschalt+X)', run: () => this.togglePalette() },
          { id: 'code', label: 'C#-Code', icon: 'build', size: 'small', disabled: !d?.code, title: 'C#-Blöcke öffnen, die dieses Modell benutzt', run: () => documents.activate(d!.code!) },
        ] },
        { label: 'Bearbeiten', commands: [
          withIcon({ id: 'undo', label: 'Rückgängig', icon: 'left', size: 'small', disabled: !d?.history.canUndo, title: 'Letzte Änderung zurücknehmen (Strg+Z)', run: () => this.undo() }),
          withIcon({ id: 'redo', label: 'Wiederholen', icon: 'right', size: 'small', disabled: !d?.history.canRedo, title: 'Zurückgenommene Änderung wiederholen (Strg+Y)', run: () => this.redo() }),
          withIcon({ id: 'delete', label: 'Löschen', icon: 'clear', size: 'small', disabled: !sel, title: 'Markierte Blöcke, Leitungen und Grafik löschen (Entf)', run: () => this.editor.deleteSelected() }),
          withIcon({ id: 'copy', label: 'Kopieren', icon: 'page', size: 'small', disabled: !this.selected && !this.multi && !this.shape, title: 'Markierte Blöcke mit den Leitungen zwischen ihnen kopieren (Strg+C)', run: () => this.editor.copy() }),
          withIcon({ id: 'paste', label: 'Einfügen', icon: 'page', size: 'small', disabled: noDoc, title: 'Kopierte Blöcke versetzt einfügen, mit neuen Namen (Strg+V)', run: () => this.editor.paste() }),
          withIcon({ id: 'duplicate', label: 'Duplizieren', icon: 'page', size: 'small', disabled: !this.selected && !this.multi, title: 'Markierte Blöcke verdoppeln (Strg+D)', run: () => this.editor.duplicate() }),
        ] },
        { label: 'Block', commands: [
          withIcon({ id: 'rotate', label: 'Drehen', icon: 'reset', size: 'small', disabled: !sel, title: 'Markierte Blöcke um 90° im Uhrzeigersinn drehen (Strg+R, dagegen: Strg+Umschalt+R)', run: () => this.editor.rotateSelected() }),
          withIcon({ id: 'flip', label: 'Spiegeln', icon: 'cycle', size: 'small', disabled: !sel, title: 'Markierte Blöcke spiegeln: Eingänge und Ausgänge tauschen die Seite (Strg+I)', run: () => this.editor.flipSelected() }),
        ] },
        { label: 'Signale', commands: [
          withIcon({ id: 'line-name', label: 'Signalname', icon: 'page', size: 'small', disabled: !line, title: 'Markierte Leitung benennen (auch Doppelklick auf die Leitung oder Rechtsklick)', run: () => line && void this.rename(line) }),
          withIcon({ id: 'line-halt', label: 'Haltepunkt', icon: 'breakpoint', size: 'small', disabled: !line, title: 'Haltepunkt-Bedingung an der markierten Leitung, z. B. > 0,5 (Simulation ▸ Schrittweise ▸ Bis Haltepunkt)', run: () => line && void this.askHalt(line) }),
          withIcon({ id: 'line-route', label: 'Automatisch verlegen', icon: 'refresh', size: 'small', disabled: !line?.route, title: 'Von Hand gelegten Verlauf der markierten Leitung verwerfen', run: () => line && this.editor.autoRoute(line) }),
        ] },
        { label: 'Modell', commands: [
          { id: 'export', label: 'Exportieren', icon: 'export', size: 'small', disabled: noDoc, title: 'Kopie als Datei außerhalb des Projekts speichern', run: () => void this.exportFile() },
          withIcon({ id: 'share', label: 'Link teilen', icon: 'network', size: 'small', disabled: noDoc, title: 'Link mit dem Modell in die Zwischenablage kopieren (ohne Server: der Inhalt steht im Link)', run: () => void guarded('Link teilen', () => copyShareLink(d!)) }),
        ] },
      ] },
      { id: 'model-format', label: 'Format', groups: [
        { label: 'Zoom', commands: [
          withIcon({ id: 'fit', label: 'Einpassen', icon: 'open', disabled: noDoc, title: 'Ganzes Modell zeigen (Strg+Mausrad zoomt, Mausrad scrollt, Ziehen mit mittlerer Taste oder Leertaste verschiebt)', run: () => this.editor.fit() }),
          withIcon({ id: 'zoom-in', label: 'Vergrößern', icon: 'add', size: 'small', disabled: noDoc, title: 'Vergrößern (Strg+Plus, Strg+Mausrad)', run: () => this.editor.zoom(1.25) }),
          withIcon({ id: 'zoom-out', label: 'Verkleinern', icon: 'collapse', size: 'small', disabled: noDoc, title: 'Verkleinern (Strg+Minus)', run: () => this.editor.zoom(0.8) }),
          withIcon({ id: 'actual', label: '100 %', icon: 'reset', size: 'small', disabled: noDoc, title: 'Originalgröße (Strg+0)', run: () => this.editor.actualSize() }),
        ] },
        { label: 'Anzeige', commands: [
          withIcon({ id: 'grid', label: 'Raster', icon: 'registers', size: 'small', active: this.grid, title: 'Raster anzeigen. Blöcke rasten immer ein', run: () => this.setGrid(!this.grid) }),
          withIcon({ id: 'rates', label: 'Abtastzeiten', icon: 'cycle', size: 'small', active: this.rates, disabled: noDoc, title: 'Blöcke und Leitungen nach Abtastzeit färben: schwarz kontinuierlich, rot/grün/blau diskret (schnellste zuerst), magenta konstant, gelb gemischt', run: () => this.setRates(!this.rates) }),
        ] },
      ] },
      // Teil des Reiters „Hardware“ (studio-app.ts setzt die Gruppe „Gerät“ mit Verbinden, Trennen, Monitor, Firmware dazu)
      { id: 'model-hw', label: HW_TAB, groups: [
        // Zielhardware, Endzeit unbestimmt, Speicher (renderBoard) und Zeit/Solver hängt firstUpdated hier ein
        { label: 'Zielhardware', commands: [] },
        { label: 'Ausführen', commands: [
          { id: 'live', label: 'Echtzeit', icon: 'delay', disabled: noDoc, active: this.realtime, title: 'Modell im Takt der Uhr rechnen. Hardware-Blöcke sprechen dabei mit dem verbundenen Gerät', run: () => (this.live ? this.stopLive() : void this.startLive()) },
          { id: 'device', label: 'Auf Gerät', icon: 'download-run', disabled: noDoc, active: this.live instanceof DeviceRun, title: 'Modell auf das verbundene Gerät laden und dort rechnen. Hier erscheinen live die Signale mit „To Workspace“', run: () => (this.live ? this.stopLive() : void this.startOnDevice()) },
          withIcon({ id: 'capture', label: 'Aufzeichnen', icon: 'import', disabled: noDoc || !!this.live || !!this.capturing, title: 'Analoge Eingänge schnell in den Speicher des Geräts messen, danach das Modell damit rechnen. Die Schrittweite bestimmt die Abtastrate. Mit Stoppzeit inf misst das Gerät im Ringpuffer weiter, bis Stopp: Es bleiben die neuesten Werte', run: () => void this.capture() }),
          { id: 'hw-stop', label: 'Stopp', icon: 'stop', disabled: this.at === undefined && !this.live && this.capturing !== true, title: 'Echtzeit, Aufzeichnen oder Lauf auf dem Gerät beenden (Umschalt+F5)', run: () => this.halt() },
        ] },
        { label: 'Zeit und Solver', commands: [] },
      ] },
    ]);
  }

  /** Berechnet alle Ausdrücke neu. Simuliert nur, wenn sich dadurch etwas ändert. */
  private evaluate() {
    const list = expressionsOf(this.flat()), id = ++this.asked;
    if (!list.length) return;
    scripts.evaluate(list, v => {
      if (id !== this.asked || JSON.stringify([...v]) === JSON.stringify([...this.values])) return;
      this.values = v;
      this.rev++;
      this.run();
      this.editor.render();
      this.reportTwin();
    });
  }

  /** Ende der Läufe mit Hardware: Infinity bei „Endzeit unbestimmt“ (Vorgabe), sonst die Stoppzeit */
  private hwStop() { return model.untilStop === false ? model.stopTime : Infinity; }
  /** Läuft gerade (oder rechnet) ohne Ende: Lauf mit Hardware bis Stopp oder Stoppzeit inf. Scopes rollen dann mit (Zeitfenster 10 s) */
  private endless() { return model.stopTime === Infinity || (!!this.live && this.hwStop() === Infinity); }
  /** Board, für das die Hardware-Blöcke gelten: das verbundene Gerät, sonst das im Modell eingestellte */
  private board(): Board { return connectedDevice()?.board ?? boardOf(this.boardId()); }
  /** Zielhardware des Modells; ohne Einstellung die Factory in a Box, wenn es deren Blöcke hat */
  boardId(): BoardId { return model.board ? boardOf(model.board).id : this.flat().blocks.some(b => isFiab(b.type)) ? 'fcu' : DEFAULT_BOARD; }
  /** Pins und PWM-Frequenzen, die nicht zum Gerät passen. Ohne Gerät gilt das Board des Modells. */
  private ioProblems() {
    const blocks = this.flat().blocks, board = this.board();
    // Factory in a Box: Register statt Pins; ihre Blöcke und die für Pins schließen sich aus
    if (board.id === 'fcu') return new Map(blocks.filter(b => isIo(b.type) || isSensor(b.type)).map(b => [b.id, 'Die Factory in a Box hat keine frei belegbaren Pins: Blöcke der Gruppe „Factory in a Box“ nehmen']));
    const problems = ioProblems(blocks.map(b => ({ ...b, params: numericParams(b, this.values) })), connectedDevice()?.io ?? board.caps, board.pinName);
    for (const b of blocks) if (isFiab(b.type)) problems.set(b.id, `Dieser Block braucht die Factory in a Box, ${connectedDevice() ? 'verbunden' : 'eingestellt'} ist ${board.name}`);
    return problems;
  }

  private starting = false;
  private async startLive() {
    if (this.starting) return;
    this.at = undefined;
    this.knobs.clear(); // der Lauf beginnt mit den Startwerten
    this.recording = undefined;
    // Mit Hardware-Blöcken und ohne Verbindung: gleich verbinden; abgebrochen läuft das Modell ohne Gerät mit den Testwerten
    const hasHw = this.flat().blocks.some(b => isIo(b.type) || isSensor(b.type) || isFiab(b.type)), hw = hasHw ? connectedDevice() ?? await this.connectFirst() : undefined;
    const where = !hasHw ? '' : hw ? `, verbunden mit ${hw.deviceName ?? 'Gerät'}` : ', ohne Gerät (Hardware ▸ Verbinden)';
    let live: Realtime;
    try {
      const m = structuredClone(this.runnable(true)), doc = this.doc, [problem] = this.ioProblems();
      if (hw) {
        if (problem) throw new Error(`${problem[0]}: ${problem[1]}`);
        this.starting = true;
        try { await hw.configure(ioPins(m.blocks, hw.io ?? this.board().caps), sensorList(m.blocks), fiabSetup(m.blocks)); } finally { this.starting = false; }
        if (doc !== this.doc || document.hidden) { hw.release(); return; }
      }
      live = new Realtime(m, hw, () => performance.now(), where, this.blocksSource(m));
    } catch (e) { hw?.release(); this.fail(e as Error); return; }
    log('Simulation', `Echtzeit gestartet${where}`);
    this.follow(live);
  }

  private async startOnDevice() {
    if (this.starting) return;
    const doc = this.doc, hw = connectedDevice() ?? await this.connectFirst();
    if (!hw) return;
    if (!this.board().models) { this.fail(new Error(`${this.board().name}: Modelle laufen nicht auf dem Gerät${this.board().id === 'mega2560' ? ' (8 KB RAM)' : ''}. Bitte „Echtzeit“ nehmen: Das Modell rechnet im Browser, das Board liefert die Ein- und Ausgänge`)); return; }
    let run: DeviceRun | undefined;
    this.at = undefined;
    this.knobs.clear();
    this.recording = undefined;
    try {
      if (!hw) throw new Error('Kein Gerät verbunden (Hardware ▸ Verbinden)');
      const m = structuredClone(this.runnable(true));
      this.starting = true;
      try {
        await validate(m, { csharp: this.blocksSource(m) }); // Parameter prüfen, bevor etwas aufs Gerät geht
        run = new DeviceRun(m, hw);
        this.result = { text: 'Modell wird auf das Gerät geladen …', kind: 'busy' };
        await run.start();
      } finally { this.starting = false; }
      if (doc !== this.doc) { run.stop(); return; }
      if (!run.tune(this.runnable(true))) throw new Error('Das Modell hat sich beim Laden geändert. Bitte noch einmal starten');
      log('Simulation', `Modell läuft auf ${hw.deviceName ?? 'dem Gerät'}`);
      if (run.hidden) log('Simulation', 'Scopes zeigen nur Signale, die auch in einen Block „To Workspace“ gehen', 'warn');
      this.follow(run);
    } catch (e) { run?.stop(); this.fail(e as Error); }
  }

  /** Zeigt ein laufendes Modell an. */
  private follow(live: LiveRun) {
    let drawn = 0;
    this.live = live;
    this.editor.render();
    // Takt aus einem Worker: läuft weiter, wenn MatPerfekt im Hintergrund liegt (ein Regler im Browser regelt weiter)
    this.stopTicker = startTicker(() => {
      try { live.tick(); } catch (e) { this.stopLive(); this.fail(e as Error); return; }
      this.sim = live.result;
      // Kennlinie: bei jedem Schritt Messwerte auswerten, Stellwert nachführen, Grenzen prüfen (auch im Hintergrund)
      for (const w of this.sweeps.values()) w.tick();
      if (!this.live) return;
      if (live.done) { this.stopLive(); return; }
      if (document.hidden || performance.now() - drawn < 100) return;
      drawn = performance.now();
      // Ausgesetzte Zeit (der Browser kam nicht zum Rechnen): gelb statt Abbruch
      this.result = { text: live.status, kind: live instanceof Realtime && live.lost > 0.05 ? 'warning' : 'busy' };
      this.draw();
    }, 10);
  }

  /** Beendet den Lauf in Echtzeit. Die Ausgänge des Geräts gehen aus. */
  private stopLive(reason = this.live instanceof DeviceRun ? 'Modell auf dem Gerät beendet' : 'Echtzeit beendet', kind: 'ok' | 'error' = 'ok') {
    if (!this.live) return;
    this.stopTicker();
    const run = this.live;
    run.stop();
    this.live = undefined;
    this.endlessRun = false;
    for (const w of this.sweeps.values()) w.tick(); // eine laufende Kennlinie endet mit dem sicheren Stellwert
    this.result = { text: reason, kind };
    log('Simulation', reason, kind === 'error' ? 'error' : 'info');
    if (run instanceof DeviceRun && run.usMax) log('Simulation', `Rechenzeit je Schritt auf dem Gerät: ${run.load}`);
    if (this.sim) try { scripts.store(this.sim.t, workspaceSignals(this.flat(), this.sim)); } catch (e) { this.fail(e as Error); }
    this.draw();
  }

  /** Lauf im Takt der Uhr (im Browser, nicht auf dem Gerät) */
  private get realtime() { return this.live instanceof Realtime; }

  /** Quelltext der C#-Blöcke für den C#-Kern, wenn das Modell welche benutzt */
  private blocksSource(m: Model) { return usesCSharp(m) ? csharp.compiled()?.text : undefined; }

  private simulate() {
    this.stopLive();
    this.recording = undefined;
    this.at = undefined;
    this.run();
  }

  /** Buffered: erst im Gerät messen, dann rechnen. Für Abtastraten, die live nicht gehen. */
  private async capture() {
    const doc = this.doc, hw = connectedDevice() ?? await this.connectFirst();
    if (!hw) return;
    try {
      if (!hw) throw new Error('Kein Gerät verbunden (Hardware ▸ Verbinden)');
      const pins = ioPins(this.runnable().blocks).filter(p => p.mode === 3).map(p => p.pin), [problem] = this.ioProblems();
      if (problem) throw new Error(`${problem[0]}: ${problem[1]}`);
      if (!pins.length) throw new Error('Das Modell hat keinen analogen Eingang');
      // Endzeit unbestimmt (oder Stoppzeit inf): Ringpuffer im Gerät, bis Stopp. Es bleiben die letzten Sekunden laut „Speicher“, soweit der Speicher des Geräts reicht.
      const rate = Math.round(1 / model.step), ring = this.hwStop() === Infinity, board = this.board(), fit = Math.floor(board.captureValues / pins.length);
      const badRate = board.captureRate(rate, pins.length);
      if (badRate) throw new Error(`${badRate}. Schrittweite anpassen (jetzt ${model.step} s, also ${rate} Hz)`);
      const samples = Math.min(fit, Math.round((ring ? model.buffer ?? BUFFER_S : model.stopTime) * rate) + 1);
      if (!ring && samples < Math.round(model.stopTime * rate) + 1) throw new Error(`Das Gerät fasst ${fit} Werte je Eingang, also ${((fit - 1) / rate).toFixed(1)} s bei ${rate} Hz: Stoppzeit verkleinern oder „Endzeit unbestimmt“ (Ringpuffer)`);
      this.capturing = true;
      const t0 = performance.now(), window = +((samples - 1) / rate).toPrecision(3);
      const tick = setInterval(() => {
        const s = (performance.now() - t0) / 1000;
        if (this.capturing === true) this.result = { text: ring ? `Aufzeichnen: ${s.toFixed(0)} s, behalten werden die letzten ${window} s (${rate} Hz). Ende mit Stopp` : `Das Gerät misst ${model.stopTime} s mit ${rate} Hz … (${Math.min(100, Math.round(s / model.stopTime * 100))} %)`, kind: 'busy' };
      }, 250);
      let rec;
      try {
        rec = await hw.capture(pins, rate, samples, f => { this.capturing = 'fetch'; this.result = { text: `Messwerte abholen: ${Math.round(f * 100)} %`, kind: 'busy' }; }, ring);
      } finally { clearInterval(tick); }
      if (doc !== this.doc) return;
      this.recording = rec;
      this.at = undefined;
      log('Simulation', `${rec.samples} Messwerte je Eingang mit ${rate} Hz aufgezeichnet${ring ? ' (die neuesten, Zeit 0 ist der älteste)' : ''}`);
      this.run();
    } catch (e) { this.fail(e as Error); } finally { this.capturing = false; }
  }

  /** Auf Gerät/Aufzeichnen ohne Verbindung: gleich verbinden (Auswahl des Browsers), danach geht es weiter */
  private async connectFirst() {
    this.result = { text: 'Gerät verbinden …', kind: 'busy' };
    const hw = await ensureDevice(boardOf(this.boardId()).transport);
    if (hw && hw.board && model.board !== undefined && hw.board.id !== boardOf(model.board).id)
      log('Hardware', `Das Modell ist für ${boardOf(model.board).name} eingestellt, verbunden ist ${hw.board.name}: Pins werden für ${hw.board.name} geprüft`, 'warn');
    this.result = hw ? { text: `Verbunden mit ${hw.deviceName ?? 'Gerät'}`, kind: 'ok' } : { text: 'Kein Gerät verbunden: Auswahl abgebrochen. Gerät per USB anschließen und noch einmal starten', kind: 'warning' };
    return hw;
  }

  private halt() {
    if (this.capturing) { connectedDevice()?.endCapture(); return; }
    if (this.live) { this.stopLive(); return; }
    this.at = undefined;
    this.run();
  }

  private fail(e: Error) {
    this.result = { text: e.message, kind: 'error' };
    log('Simulation', e.message, 'error');
  }

  private step(d: 1 | -1) {
    this.stopLive();
    const last = Math.round(model.stopTime / model.step);
    this.at = this.at === undefined ? 0 : Math.max(0, Math.min(last, this.at + d));
    this.run();
  }

  /** Haltepunkt-Bedingung am Signal setzen oder entfernen */
  private async askHalt(l: Line) {
    for (;;) {
      const text = await promptDialog({ title: 'Haltepunkt', label: 'Anhalten, sobald das Signal die Bedingung erfüllt, z. B. „> 0,5“ oder „≤ -1“ (>, >=, <, <=). Leer: kein Haltepunkt', value: l.halt ? haltText(l.halt) : '> 0', confirm: 'Übernehmen' });
      if (text === null) return;
      const h = parseHalt(text);
      if (h === undefined) { await messageDialog({ title: 'Haltepunkt', message: `„${text}“ verstehe ich nicht. Beispiele: > 0,5   >= 2   < -1` }); continue; }
      this.editor.setHalt(l, h);
      return;
    }
  }

  /** Rechnet bis zum nächsten Haltepunkt (nach dem aktuellen Schritt) und zeigt diesen Schritt */
  private async runToHalt() {
    this.stopLive();
    try {
      const { model: m, probes } = withHaltProbes(this.runnable());
      if (!probes.length) return;
      if (m.stopTime === Infinity) throw new Error('Haltepunkte brauchen eine endliche Stoppzeit');
      this.result = { text: 'Rechne bis zum Haltepunkt …', kind: 'busy' };
      const res = await simulate(m, { csharp: this.blocksSource(m) });
      const hit = firstHit(probes.map(p => res.recorded.get(p.key) as number[]), probes, this.at ?? 0);
      this.at = hit ? hit.step : res.t.length - 1;
      if (hit) log('Simulation', `Haltepunkt „${probes[hit.probe].label} ${haltText(probes[hit.probe].halt)}“ bei t = ${+res.t[hit.step].toPrecision(6)} s (Schritt ${hit.step})`);
      else log('Simulation', 'Kein Haltepunkt ausgelöst: Ende der Simulation', 'warn');
      this.run();
    } catch (e) { this.fail(e as Error); }
  }

  private async rename(l: Line) {
    const name = await promptDialog({ title: 'Signalname', label: 'Name des Signals (leer: keiner)', value: l.name ?? '', confirm: 'Übernehmen' });
    if (name !== null) this.editor.rename(l, name.trim());
  }

  private openWarned = '';
  /** Offene Eingänge als Warnung in die Meldungen, aber nur, wenn sich etwas geändert hat. Liefert die Anzahl. */
  private warnOpenInputs(): number {
    const open = openInputs(this.flat()), key = open.map(o => `${o.block}:${o.port}`).join();
    if (key !== this.openWarned) {
      this.openWarned = key;
      for (const o of open.slice(0, 5)) log('Simulation', openInputText(o), 'warn');
      if (open.length > 5) log('Simulation', `… und ${open.length - 5} weitere offene Eingänge`, 'warn');
    }
    return open.length;
  }

  run(render = true) {
    if (expressionsOf(this.flat()).some(e => !this.values.has(e))) {
      this.result = { text: 'Blockparameter werden im Workspace berechnet …', kind: 'busy' };
      this.evaluate();
      return;
    }
    if (this.live) {
      // Einstellbare Parameter wirken sofort, alles andere beendet den Lauf
      try { if (this.live.tune(this.runnable(true))) { if (render) this.editor.render(); return; } } catch { /* Fehler meldet der Lauf unten */ }
      this.stopLive(this.live instanceof DeviceRun ? 'Modell auf dem Gerät beendet: Diese Änderung braucht einen neuen Start' : 'Echtzeit beendet: Modell geändert');
    }
    this.lastRun = this.runCore(++this.runs, render);
  }

  /** Zähler der Läufe: Ergebnisse älterer Läufe aus dem Worker werden verworfen */
  private runs = 0;
  /** Fertig, wenn der letzte Lauf fertig ist (für die Browser-Tests) */
  lastRun: Promise<void> = Promise.resolve();

  /** Rechnet im Simulationskern (C# im Web Worker, engine/sim-core.ts). Ältere Läufe, die später fertig werden, zählen nicht. */
  private async runCore(id: number, render: boolean) {
    try {
      let m = this.runnable();
      const t0 = performance.now();
      // Aufzeichnung: gerechnet wird über die Zeit, die gemessen wurde (im Ringpuffer: die im Speicher blieb)
      if (this.recording) m = { ...m, stopTime: this.recording.duration };
      if (m.stopTime === Infinity && !m.blocks.some(b => STOPPERS.has(b.type))) {
        // Ohne Ende lässt sich nicht vorab rechnen: Der Lauf braucht Echtzeit, das Gerät oder die Aufzeichnung, und endet mit Stopp
        this.result = { text: 'Stoppzeit inf: mit Echtzeit, Auf Gerät oder Aufzeichnen starten, der Lauf endet mit Stopp', kind: 'idle' };
        return;
      }
      // Anfangszustand aus dem Workspace (SimState, etwa der Endzustand eines früheren Laufs): weiter ab seiner Zeit
      if (m.initialStateVar) m = { ...m, initialState: await scripts.stateOf(m.initialStateVar) };
      if (id !== this.runs) return;
      const res = await simulate(m, { probe: this.at, recording: this.recording, csharp: this.blocksSource(m) });
      if (id !== this.runs) return;
      this.finish(res, performance.now() - t0, render);
    } catch (e) { if (id === this.runs) this.failed(e as Error, render); }
  }

  private finish(res: SimResult, ms: number, render: boolean) {
    const hardware = this.recording ? ', mit der Aufzeichnung vom Gerät' : this.flat().blocks.some(b => isIo(b.type) || isFiab(b.type)) ? ', Hardware-Blöcke mit Testwerten (für das Gerät: Echtzeit)' : '';
    const open = this.warnOpenInputs(), note = open ? `, ${open} ${open === 1 ? 'Eingang' : 'Eingänge'} offen` : '';
    // Trigger Start: nur der Vorlauf vor der Flanke (beim schrittweisen Simulieren bleibt alles, die Schritte zählen ab 0)
    const tr = this.at === undefined ? applyTriggers(this.runnable(), res) : { armed: false } as TriggerState;
    const trig = tr.armed ? ', Trigger Start hat nicht ausgelöst (nur der Vorlauf am Ende)' : `${tr.started !== undefined ? `, Trigger Start bei ${+tr.started.toFixed(4)} s` : ''}${tr.stopped !== undefined ? `, Trigger Stop bei ${+tr.stopped.toFixed(4)} s` : ''}`;
    const time = `${ms.toFixed(1)} ms`, st = res.steps;
    const steps = st ? ` (ode45: ${st.accepted} Rechenschritte${st.rejected ? `, ${st.rejected} verworfen` : ''}, kleinster ${+st.minStep.toPrecision(2)} s${st.zeroCrossings ? `, ${st.zeroCrossings} Nulldurchgänge` : ''})` : '';
    this.result = { text: this.at === undefined ? `Bereit: ${res.t.length} Schritte${steps} in ${time}${trig}${hardware}${note}` : `Schritt ${this.at}: t = ${+res.t[this.at].toPrecision(6)} s`, kind: 'ok' };
    this.sim = res;
    const final = model.finalStateVar && res.finalState ? { name: model.finalStateVar, json: res.finalState } : undefined;
    if (final && this.at === undefined) this.result.text += `, Endzustand bei t = ${+res.t[res.t.length - 1].toPrecision(6)} s in ${final.name}`;
    if (model.initialStateVar && this.at === undefined) this.result.text += `, ab dem Zustand ${model.initialStateVar} (t = ${+res.t[0].toPrecision(6)} s)`;
    scripts.store(res.t, workspaceSignals(this.flat(), res), final);
    if (this.at === undefined && !this.recording) this.archive(res);
    this.draw();
    if (render) this.editor.render();
  }

  /** Lauf für den Daten-Inspektor ablegen: alle Scope-Kanäle und die Signale für den Workspace, dazu die Blockparameter */
  private archive(res: SimResult) {
    const flat = this.flat(), signals: RunSignal[] = [];
    for (const id of res.scopes.keys()) {
      const d = this.scopeData(id);
      d.s.forEach((y, k) => signals.push({ name: `${id}: ${d.n[k]}`, t: d.t, y }));
    }
    for (const [name, y] of Object.entries(workspaceSignals(flat, res))) if (y.length === res.t.length) signals.push({ name, t: res.t, y });
    if (!signals.length) return;
    const params: Record<string, number> = {};
    for (const b of flat.blocks) for (const [k, v] of Object.entries(numericParams(b, this.values))) if (typeof v === 'number') params[`${b.id}.${k}`] = v;
    runs.add(this.doc?.name.replace(/\.mpm\.json$/, '') ?? 'Modell', signals, params, 1000);
  }

  private failed(e: Error, render: boolean) {
    if (this.sim) this.sim.probe = undefined;
    this.draw();
    if (render) this.editor.render();
    this.fail(e);
  }

  /** Wert am Ausgang port eines Blocks im Probe-Schritt; bei einem Vektor alle Elemente */
  private portValue(key: string, port: number): number | number[] | undefined {
    const y = this.sim?.probe?.get(key), w = this.sim?.vectors?.get(key)?.out;
    if (!y || !w) return y?.[port];
    const from = w.slice(0, port).reduce((a, b) => a + b, 0);
    return w[port] === 1 ? y[from] : y.slice(from, from + w[port]);
  }

  /** Signale eines Scopes mit den Namen der Leitungen; beim schrittweisen Simulieren bis zum aktuellen Schritt. Vektoren: je Element ein Kanal "name[k]". */
  private scopeData(id: string): ScopeData {
    const until = this.at === undefined ? undefined : this.at + 1, out: ScopeData = { t: this.sim?.t.slice(0, until) ?? [], s: [], n: [] };
    const block = allBlocks(model).find(p => p.key === id)?.block, stacked = block && Number(numericParams(block, this.values).Achsen) === 1;
    if (stacked) out.group = [];
    const channels = this.sim?.scopes.get(id), widths = this.sim?.vectors?.get(id)?.in;
    for (let port = 0, ch = 0; channels && ch < channels.length; port++) {
      const w = widths?.[port] ?? 1, l = this.flat().lines.find(l => l.to.block === id && l.to.port === port);
      for (let k = 0; k < w && ch < channels.length; k++, ch++)
        if (l) { out.s.push(channels[ch].slice(0, until)); out.n.push(`${l.name ?? l.from.block}${w > 1 ? `[${k + 1}]` : ''}`); out.group?.push(port); }
    }
    return out;
  }

  /** Für die Browser-Tests: das markierte, sonst das erste Scope. Ohne Scope die aufgezeichneten Signale. */
  get scope(): ScopeData {
    const r = this.sim, sel = this.editor?.selected?.kind === 'block' ? keyOf(this.path, this.editor.selected.id as string) : '', id = r?.scopes.has(sel) ? sel : [...r?.scopes.keys() ?? []][0];
    return id ? this.scopeData(id) : { t: r?.t ?? [], s: [...r?.recorded.values() ?? []], n: [...r?.recorded.keys() ?? []] };
  }

  /** Parameter einer Anzeige, fehlende mit ihrem Vorgabewert */
  private displayParams(b: BlockInstance): Record<string, unknown> {
    return { ...Object.fromEntries((byType.get(b.type)?.params ?? []).map(d => [d.name, d.default])), ...numericParams(b, this.values) };
  }

  /** Wert einer Anzeige: am Ende, beim schrittweisen Simulieren im aktuellen Schritt, in Echtzeit der letzte */
  private displayValue(b: BlockInstance): number | undefined {
    const y = this.sim?.recorded.get(this.key(b));
    return y?.length ? y[this.at !== undefined && !this.live ? Math.min(this.at, y.length - 1) : y.length - 1] : undefined;
  }

  /** Anzeigen im sichtbaren Diagramm auf den neuen Wert setzen, ohne alles neu zu zeichnen */
  private refreshDisplays() {
    for (const b of this.editor?.model.blocks ?? []) if (DISPLAYS.has(b.type)) {
      const g = this.querySelector(`#diagram [data-block="${CSS.escape(b.id)}"]`);
      if (g) displayWidget(g, b.type, this.displayParams(b), this.displayValue(b));
    }
  }

  /** XY-Graph: Eingang y über Eingang x; Achsen nach den Leitungen benannt */
  private xyData(id: string, b: BlockInstance, w: ScopeWindow): ScopeData {
    const until = this.at === undefined ? undefined : this.at + 1, ch = this.sim?.scopes.get(id);
    const name = (port: number) => { const l = this.flat().lines.find(l => l.to.block === id && l.to.port === port); return l ? l.name ?? l.from.block : port ? 'y' : 'x'; };
    w.xy = { xlabel: name(0), ylabel: name(1), equal: Number(this.displayParams(b).Gleich_skaliert) > 0 };
    return ch?.length === 2 ? { t: ch[0].slice(0, until), s: [ch[1].slice(0, until)], n: [`${name(1)} über ${name(0)}`] } : { t: [], s: [], n: [] };
  }

  /** Spektrum der FFT-Senke über das bis jetzt aufgezeichnete Signal */
  private spectrumData(id: string, b: BlockInstance): ScopeData {
    const y = this.sim?.recorded.get(id), until = this.at === undefined || this.live ? undefined : this.at + 1;
    if (!y?.length || !this.sim) return { t: [], s: [], n: [] };
    const p = this.displayParams(b), { f, a } = spectrum(this.sim.t.slice(0, until), y.slice(0, until), Number(p.Start), Number(p.Fenster), Number(p.Skala));
    const l = this.flat().lines.find(l => l.to.block === id);
    return { t: f, s: [a], n: [`${l?.name ?? l?.from.block ?? id}${Number(p.Skala) === 1 ? ' in dB' : ''}`] };
  }

  private draw() {
    this.refreshDisplays();
    for (const [id, w] of this.windows) {
      const placed = allBlocks(model).find(p => p.key === id);
      if (!placed) { w.close(); this.windows.delete(id); continue; }
      if (w instanceof MechanicsWindow) {
        Object.assign(w, { data: this.mechanicsData(id), stepping: this.at !== undefined || !!this.live, status: this.result.text });
        continue;
      }
      const fft = placed.block.type === 'Spectrum', xy = placed.block.type === 'XYGraph';
      const data = fft ? this.spectrumData(id, placed.block) : xy ? this.xyData(id, placed.block, w) : this.scopeData(id);
      w.xUnit = fft ? ' Hz' : xy ? '' : ' s';
      if (!fft && !xy) { const span = Number(this.displayParams(placed.block).Zeitfenster ?? placed.block.params.Zeitfenster ?? 0); w.defaultSpan = span > 0 ? span : this.endless() ? 10 : 0; }
      Object.assign(w, { data, stepping: this.at !== undefined || !!this.live, status: `${this.result.text}${this.at === undefined && !this.endless() ? `, T = ${model.stopTime} s` : ''}` });
    }
  }

  /** 3D-Ansicht der Welt id: verborgener Scope des Mehrkörperblocks, Formen und Farben aus den Körpern (Reihenfolge wie im Kern) */
  private mechanicsData(id: string): MbData {
    const until = this.at === undefined || this.live ? undefined : this.at + 1, view = this.sim?.scopes.get(`~mehrkoerper:ansicht:${id}`) ?? [];
    const shapes = this.flat().blocks.filter(b => b.type === 'MbSolid').map(b => {
      const p = this.displayParams(b), dim = Array.isArray(p.Abmessungen) ? (p.Abmessungen as number[]).map(Number) : [0.1, 0.1, 0.1];
      return { form: Number(p.Form) || 0, dim, color: MB_COLORS[Number(p.Farbe) || 0]?.[1] ?? MB_COLORS[0][1] };
    });
    return { t: (this.sim?.t ?? []).slice(0, until), view: view.map(c => c.slice(0, until)), shapes };
  }

  /** Was ein Doppelklick auf b tut; 'window': ein eigenes Fenster ging auf (Scope, Spektrum, XY-Graph, 3D-Welt) */
  private openBlock(b: BlockInstance): 'window' | 'inline' {
    if (b.type === 'Submodel') this.enter([...this.path, b.id]);
    else if (b.type === 'ManualSwitch') this.setParam(b, 'Stellung', Number(b.params.Stellung ?? 0) === 1 ? 0 : 1);
    else if (WINDOWED.has(b.type) || b.type === 'MbWorld') { this.openScope(this.key(b)); return 'window'; }
    else if (b.type === 'CharacteristicSweep') { this.openCharacteristic(b.id); return 'window'; }
    else void this.updateComplete.then(() => this.querySelector<HTMLInputElement>('.ma-param')?.select());
    return 'inline';
  }

  openScope(id: string) {
    const b = allBlocks(model).find(p => p.key === id)?.block, n = this.windows.size, old = this.windows.get(id);
    if (!b) return;
    if (old) { old.front(); return; }
    const w = b.type === 'MbWorld' ? new MechanicsWindow() : new ScopeWindow();
    w.name = b.type === 'MbWorld' ? `${id}: 3D-Ansicht` : id;
    const remember = (s: BlockInstance['window']) => {
      const block = allBlocks(model).find(p => p.key === id)?.block;
      if (!block || !this.doc) return;
      block.window = s;
      this.doc.history.amend(modelText(model));
      project.changed();
    };
    w.pos = { x: 30 + n * 30, y: 30 + n * 30, w: 560, h: 380, ...b.window, open: true };
    if (!b.window?.open) remember(w.pos);
    w.onClose = () => { w.close(); this.windows.delete(id); remember({ ...w.pos, open: undefined }); };
    w.onCommand = c => { if (c === 'forward' || c === 'back') this.step(c === 'forward' ? 1 : -1); else if (c === 'stop') this.halt(); else this.simulate(); };
    w.onState = remember;
    this.windows.set(id, w);
    this.center.append(w);
    w.front();
    this.draw();
  }
  private closeWindows() {
    for (const w of this.windows.values()) w.close();
    this.windows.clear();
    for (const w of this.sweeps.values()) w.close();
    this.sweeps.clear();
  }

  /** Fenster „Kennlinie erstellen“ zum Block „Kennlinie messen“ id der angezeigten Ebene (Doppelklick, Ribbon Apps) */
  openCharacteristic(id: string) {
    const key = keyOf(this.path, id), old = this.sweeps.get(key), block = () => this.editor.model.blocks.find(p => p.id === id);
    const b = block();
    if (!b) return;
    if (old) { old.front(); return; }
    const w = new CharacteristicWindow(), n = this.windows.size + this.sweeps.size;
    w.name = `${id}: Kennlinie erstellen`;
    w.key = key;
    const remember = (s: BlockInstance['window']) => { const bb = block(); if (!bb || !this.doc) return; bb.window = s; this.doc.history.amend(modelText(model)); project.changed(); };
    w.pos = { x: 30 + n * 30, y: 30 + n * 30, w: 880, h: 580, ...b.window, open: true };
    w.host = {
      params: () => { const bb = block(); return bb ? numericParams(bb, this.values) : {}; },
      raw: () => { const bt = byType.get('CharacteristicSweep')!; return { ...Object.fromEntries(bt.params.map(p => [p.name, p.default])), ...block()?.params }; },
      setParam: (name, v) => { const bb = block(); if (bb) this.setParam(bb, name, v); },
      start: async () => {
        if (this.live && !(this.live instanceof Realtime)) this.stopLive();
        if (!this.live) { this.endlessRun = true; await this.startLive(); }
        if (!(this.live instanceof Realtime)) { this.endlessRun = false; return undefined; }
        const hw = connectedDevice();
        return hw ? `, verbunden mit ${hw.deviceName ?? 'Gerät'}` : ', ohne Gerät: Hardware-Blöcke liefern ihre Testwerte';
      },
      running: () => this.live instanceof Realtime && !this.live.done,
      samples: () => { const r = this.live?.result, y = r?.recorded.get(key); return r && y ? { t: r.t, y } : undefined; },
      set: u => {
        this.knobs.set(key, u);
        if (this.live) try { if (!this.live.tune(this.runnable(true))) this.stopLive('Echtzeit beendet: Modell geändert'); } catch (e) { this.stopLive(); this.fail(e as Error); }
      },
      finish: reason => {
        this.knobs.delete(key);
        if (this.live) this.stopLive(reason, /abgebrochen|überschritten|verloren/.test(reason) ? 'error' : 'ok');
        log('Kennlinie', reason, /überschritten|verloren/.test(reason) ? 'error' : 'info');
      },
      exportBlock: (name, x, y) => {
        const bb = block();
        this.editor.addBlock('Lookup', (bb?.x ?? 100), (bb?.y ?? 100) + 100);
        const nb = this.editor.model.blocks.at(-1)!;
        nb.params.X = x; nb.params.Y = y;
        this.propsHidden = true; // das Fenster bleibt vorn, Eigenschaften des neuen Blocks per Klick
        this.editor.render(); this.commit();
        log('Kennlinie', `${name} als Block „${nb.id}“ eingefügt (${x.length} Stützpunkte)`);
      },
      toWorkspace: code => void scripts.command(code.trim()),
      saveFile: async (name, text) => { await project.write(name, text); return name; },
    };
    w.onClose = () => { w.close(); this.sweeps.delete(key); remember({ ...w.pos, open: undefined }); };
    w.onState = remember;
    if (!b.window?.open) remember(w.pos);
    this.sweeps.set(key, w);
    this.center.append(w);
    w.front();
  }


  private setParam(b: BlockInstance, name: string, v: ParamValue) {
    if (name === 'Startwert') this.knobs.delete(this.key(b));
    const before = this.ownInputs(b);
    b.params[name] = v;
    shiftPorts(this.editor.model, b, before, this.ownInputs(b));
    this.editor.render(); this.commit();
  }
  /** Eigene Eingänge des Blocks ohne herausgeführte Parameter (0, solange die Parameter ungültig sind) */
  private ownInputs(b: BlockInstance) {
    const bt = byType.get(b.type);
    try { return bt ? ownInputsOf(bt, resolve(bt, numericParams(b, this.values))) : 0; } catch { return 0; }
  }
  /** Parameter als Eingang herausführen (Konstante mit dem Wert davor) oder zurücknehmen */
  private togglePort(b: BlockInstance, bt: BlockType, name: string) {
    const d = this.editor.model, numeric = numericParams(b, this.values);
    if (b.ports?.includes(name)) unexposeParam(d, bt, b, name, numeric);
    else {
      const g = look(bt, b.params, numeric, undefined, [...(b.ports ?? []), name]);
      exposeParam(d, bt, b, name, { x: Math.round((b.x - 90) / 10) * 10, y: Math.round((b.y + portY(g.ni, g.ni - 1, g.h) - 20) / 10) * 10 }, numeric);
    }
    this.editor.render(); this.commit(); this.requestUpdate();
  }
  /** Feld eines einstellbaren Parameters mit dem Schalter „als Eingang“; herausgeführt ist das Feld gesperrt */
  private tunableInput(b: BlockInstance, bt: BlockType, p: ParamDef) {
    if (!portable(bt, p.name)) return this.paramInput(b, p);
    const on = !!b.ports?.includes(p.name);
    const button = html`<button class="ma-port ${on ? 'on' : ''}" aria-pressed=${on} data-port=${p.name} ?disabled=${!!this.live}
      title=${on ? 'Eingang zurücknehmen: der Wert kommt wieder aus diesem Feld' : 'Als Eingang herausführen: der Wert kommt dann von einem Signal (vorerst eine Konstante mit diesem Wert)'}
      @click=${(e: Event) => { e.preventDefault(); this.togglePort(b, bt, p.name); }}>⇥</button>`;
    return on ? html`<input type="text" class="ma-param" disabled .value=${'Eingang'} title="Kommt als Signal über den Eingang ${p.name}">${button}` : html`${this.paramInput(b, p)}${button}`;
  }

  /** Feldinhalt. Neuzeichnen (Echtzeit, eintreffende Ergebnisse) darf angefangene Eingaben nicht überschreiben: editable() lässt das fokussierte Feld in Ruhe. */
  private field(v: string) { return editable(v); }

  private paramInput(b: BlockInstance, d: ParamDef) {
    const cur = b.params[d.name] ?? d.default, vector = Array.isArray(d.default), isText = typeof d.default === 'string';
    if (d.check) return html`<input type="checkbox" class="ma-check" .checked=${live(Number(cur) > 0)} @change=${(e: Event) => this.setParam(b, d.name, +(e.target as HTMLInputElement).checked)}>`;
    if (d.options) return html`<select class="ma-param" .value=${String(cur)} @change=${(e: Event) => this.setParam(b, d.name, +(e.target as HTMLSelectElement).value)}>
      ${d.options.map((o, i) => html`<option value=${i} ?selected=${i === cur}>${o}</option>`)}</select>`;
    if (d.key) return html`<input type="text" readonly class="ma-param" placeholder="Anklicken, dann Taste drücken" .value=${keyName(String(cur))} title="Entf löscht die Taste"
      @keydown=${(e: KeyboardEvent) => {
        if (['Tab', 'Shift', 'Control', 'Alt', 'Meta', 'AltGraph'].includes(e.key)) return;
        e.preventDefault();
        this.setParam(b, d.name, ['Delete', 'Backspace', 'Escape'].includes(e.key) ? '' : e.key);
        this.requestUpdate();
      }}>`;
    // Code (C#-Funktion): mehrzeilig, Tab rückt ein, übernommen beim Verlassen
    if (d.code) return html`<textarea class="ma-param ma-code" spellcheck="false" rows=${Math.min(14, Math.max(4, String(cur).split('\n').length + 1))} title=${d.help ?? ''} .value=${this.field(String(cur))}
      @keydown=${(e: KeyboardEvent) => {
        if (e.key !== 'Tab' || e.shiftKey) return;
        e.preventDefault();
        const t = e.target as HTMLTextAreaElement, a = t.selectionStart;
        t.setRangeText('    ', a, t.selectionEnd, 'end');
      }}
      @change=${(e: Event) => { this.setParam(b, d.name, (e.target as HTMLTextAreaElement).value || d.default); this.requestUpdate(); }}></textarea>`;
    if ((isIo(b.type) || b.type === 'Ds18b20') && /^Pin[AB]?$/.test(d.name) && typeof cur === 'number') return this.pinSelect(b, d, cur);
    const error = typeof cur === 'string' && !isText ? this.values.get(cur)?.error : undefined;
    const value = typeof cur === 'string' ? cur : formatVector(Array.isArray(cur) ? cur : [cur]);
    return html`<input type="text" spellcheck="false" class="ma-param ${error ? 'bad' : ''}" .value=${this.field(value)} title=${d.help ?? (vector ? 'Zahlen mit Leerzeichen getrennt oder Ausdruck' : 'Zahl oder Ausdruck mit Variablen aus dem Workspace')}
      @change=${(e: Event) => {
        const s = (e.target as HTMLInputElement).value.trim(), n = Number(s.replace(/^([-+]?\d+),(\d+)$/, '$1.$2'));
        // Zahl, Zahlenvektor, sonst ein Ausdruck, den der Workspace berechnet
        this.setParam(b, d.name, !s ? d.default : isText ? s : vector ? parseVector(s) ?? s : Number.isFinite(n) ? n : s);
        this.requestUpdate();
      }}>${error ? html`<small class="ma-error">${error}</small>` : ''}`;
  }

  /** Pin eines Hardware-Blocks: nur Pins, die das können, gruppiert (PWM nach Timer); Name auf der Platine, Port, Funktion */
  private pinSelect(b: BlockInstance, d: ParamDef, cur: number) {
    const board = this.board(), groups = pinChoices(board, b.type === 'Ds18b20' ? Cap.DO : ioCap(b.type), connectedDevice()?.io ?? board.caps);
    const known = groups.some(g => g.pins.some(p => p.pin === cur));
    return html`<select class="ma-param ma-pin" .value=${live(String(cur))} title=${d.help ?? `Pins von ${board.name}`} @change=${(e: Event) => { this.setParam(b, d.name, +(e.target as HTMLSelectElement).value); this.requestUpdate(); }}>
      ${known ? nothing : html`<option value=${cur} selected>${board.pinLabel(cur)} (geht hier nicht)</option>`}
      ${groups.map(g => html`<optgroup label=${g.group}>${g.pins.map(p => html`<option value=${p.pin} ?selected=${p.pin === cur}>${p.label}</option>`)}</optgroup>`)}</select>`;
  }

  /** Eine Zeile im Panel: Beschriftung, Eingabe, Markierung für Tune. Hinweise stehen im Tooltip. */
  private row(label: string, control: unknown, help?: string, tunable = false, unit = '') {
    return html`<label class="ma-row" title=${help ?? label}><span class="ma-key">${label}</span>${control}${unit ? html`<span class="ma-unit">${unit}</span>` : nothing}${tunable
      ? html`<span class="ma-tune" title="Im Betrieb einstellbar (Monitor & Tune)">${TUNE}</span>` : nothing}</label>`;
  }

  /** Abschnitt im Eigenschaftenfenster */
  private section(title: string, body: unknown, note?: unknown) {
    return html`<section class="ma-sec"><h4>${title}${note ?? nothing}</h4>${body}</section>`;
  }

  /** Kopf: Symbol des Blocks, Name zum Bearbeiten, Blocktyp, Schließen */
  private renderHead(icon: unknown, title: unknown, type: string) {
    return html`<header class="ma-head">${icon}<div class="ma-title">${title}<span class="ma-type">${type}</span></div>
      <button class="ma-close" title="Schließen (Esc)" aria-label="Eigenschaften schließen" @click=${() => this.editor.select(null)}>×</button></header>`;
  }

  /** Trenner links am Panel: Breite ziehen, Doppelklick stellt sie zurück. */
  private resize(e: MouseEvent) {
    if (e.button) return;
    e.preventDefault();
    const x0 = e.clientX, w0 = this.propsWidth, set = (w: number) => { this.propsWidth = Math.round(Math.min(Math.max(180, w), Math.min(700, innerWidth * 0.6))); };
    const move = (m: MouseEvent) => set(w0 + x0 - m.clientX);
    const up = () => { removeEventListener('mousemove', move); removeEventListener('mouseup', up); localStorage.setItem('matperfekt.propsWidth', String(this.propsWidth)); this.editor.render(); };
    addEventListener('mousemove', move); addEventListener('mouseup', up);
  }

  /** Mehrfachauswahl: was markiert ist und was sich damit tun lässt */
  private renderMulti() {
    const { blocks, lines, shapes } = this.editor.sel, n = (k: number, one: string, many: string) => (k ? [`${k} ${k === 1 ? one : many}`] : []);
    return html`${this.renderHead(nothing, html`<b class="ma-name-static">${this.multi} markiert</b>`, 'Auswahl')}
      <div class="ma-props-scroll">
        ${this.section('Auswahl', html`<p class="ma-multi">${[...n(blocks.size, 'Block', 'Blöcke'), ...n(lines.size, 'Leitung', 'Leitungen'), ...n(shapes.size, 'Grafik', 'Grafiken')].join(', ')}</p>
          <div class="ma-buttons"><button @click=${() => this.editor.deleteSelected()}>Löschen</button><button ?disabled=${!blocks.size && !shapes.size} @click=${() => this.editor.duplicate()}>Duplizieren</button></div>
          <small class="hint">Ziehen an einem markierten Block verschiebt alles, ebenso die Pfeiltasten (mit Umschalt weiter). Strg/Umschalt + Klick nimmt hinzu oder heraus, Strg+C/V kopiert, Strg+A markiert alles, Esc hebt auf.</small>`)}
      </div>`;
  }

  private renderProps() {
    if (this.multi) return this.renderMulti();
    const b = this.selected, s = this.shape;
    if (s) return html`${this.renderHead(html`<svg class="ma-icon" viewBox="0 0 60 40" aria-hidden="true">${unsafeSVG(SHAPES[s.type].icon)}</svg>`,
        html`<b class="ma-name-static">${SHAPES[s.type].label}</b>`, 'Grafik')}
      <div class="ma-props-scroll">
        ${this.section('Darstellung', shapeProps(s, done => { this.editor.render(); if (done) this.commit(); this.requestUpdate(); }))}
        ${this.section('Anordnung', html`<div class="ma-buttons"><button @click=${() => this.editor.arrange(true)}>Nach vorn</button><button @click=${() => this.editor.arrange(false)}>Nach hinten</button></div>
          <small class="hint">Grafik ändert die Simulation nicht. Rechtecke liegen unter den Blöcken, Texte darüber.</small>`)}
      </div>`;
    if (!b) return nothing;
    const bt = byType.get(b.type);
    const name = html`<input type="text" spellcheck="false" class="ma-name" aria-label="Name" title="Name: Beschriftung am Block; leer lassen für keine Beschriftung (intern heißt der Block weiter so wie bisher)" placeholder=${`ohne Namen (intern „${b.id}“)`} .value=${this.field(b.hideName ? '' : b.id)}
      @input=${(e: Event) => (e.target as HTMLInputElement).setCustomValidity('')}
      @change=${(e: Event) => {
        const inp = e.target as HTMLInputElement, error = this.editor.renameBlock(b, inp.value.trim());
        if (error) { inp.setCustomValidity(error); inp.reportValidity(); }
      }}>`;
    if (!bt) return html`${this.renderHead(nothing, name, b.type)}<div class="ma-props-scroll"><p class="hint">Blocktyp fehlt. C#-Code neu kompilieren.</p></div>`;
    const g = look(bt, b.params, numericParams(b, this.values), b.sub, b.ports, b.mask, this.editor.pinTag);
    const icon = html`<svg class="ma-icon blk ${b.type.startsWith(CS_PREFIX) ? 'cs' : ''}" viewBox="-1 -1 ${g.w + 2} ${g.h + 2}" aria-hidden="true">${unsafeSVG(g.svg)}</svg>`;
    const pin = isIo(b.type) || isSensor(b.type) || isFiab(b.type) ? this.ioProblems().get(this.key(b)) : undefined, note = isIo(b.type) && !pin ? this.board().pinNote(Number(numericParams(b, this.values).Pin ?? (b.type === 'RgbLed' ? 48 : b.type === 'Servo' ? SERVO_PIN : 1)), ioCap(b.type)) : undefined;
    const shown = bt.params.filter(p => !p.when || p.when(resolve(bt, numericParams(b, this.values)).p));
    const rows = (list: ParamDef[]) => list.map(p => this.row(p.name, p.tunable ? this.tunableInput(b, bt, p) : this.paramInput(b, p), p.help, p.tunable && !b.ports?.includes(p.name), unitOf(p)));
    const fixed = shown.filter(p => !p.tunable), tunable = shown.filter(p => p.tunable);
    const extra = b.type === 'Lookup' ? this.section('Kennlinie', this.renderCurve(b))
      : b.type === 'SignalEditor' ? this.section('Verlauf', this.renderCurve(b, SIGNAL_TABLE))
      : b.type === 'PTn' ? this.section('Ersatzmodell', this.renderPtn(b))
      : b.type === 'Submodel' ? html`${this.section('Submodell', html`<button class="ma-keep" @click=${() => this.enter([...this.path, b.id])}>Submodell öffnen</button><small class="hint">Oder Doppelklick auf den Block. Ein- und Ausgänge sind die Blöcke Submodelleingang und Submodellausgang darin.</small>`)}
        ${this.renderMask(b)}`
      : b.type === 'Toggle' && this.knobs.has(this.key(b)) ? this.section('Im Lauf', html`<button class="ma-keep" @click=${() => this.setParam(b, 'Startwert', this.switchOn(b) ? 1 : 0)}>„${this.switchOn(b) ? 'Ein' : 'Aus'}“ als Startwert übernehmen</button>`)
      : b.type === 'VariableValue' && this.knobs.has(this.key(b)) ? this.section('Im Lauf', html`<button class="ma-keep" @click=${() => this.setParam(b, 'Startwert', this.knobValue(b))}>${this.knobValue(b)} als Startwert übernehmen</button>`)
      : b.type === 'RgbLed' ? this.section('Gerät', html`<button class="ma-keep" ?disabled=${!connectedDevice() || !!this.live} title=${connectedDevice() ? 'Lässt die LED an diesem Pin 1 s weiß leuchten' : 'Erst ein Gerät verbinden'}
        @click=${() => void this.testLed(b)}>LED testen</button><small class="hint">Bleibt sie dunkel: anderen Pin wählen. Beim Einschalten blitzt die LED rot, wenn sie an GPIO 48 hängt, grün bei GPIO 38.</small>`)
      : nothing;
    return html`${this.renderHead(icon, name, bt.label ?? bt.type)}
      <div class="ma-props-scroll">
        ${pin ? html`<small class="ma-error ma-note">${pin}</small>` : nothing}${note && b.type !== 'RgbLed' ? html`<small class="hint ma-note">${note}</small>` : nothing}
        ${bt.range ? html`<small class="hint ma-note ma-range" title="Wertebereich am Gerät">Signal: ${rangeOf(bt, numericParams(b, this.values))}</small>` : nothing}
        ${!shown.length && b.type !== 'Submodel' ? html`<p class="hint">Keine Parameter</p>` : nothing}
        ${fixed.length ? this.section('Parameter', rows(fixed)) : nothing}
        ${tunable.length ? this.section('Im Betrieb einstellbar', rows(tunable), html`<span class="ma-tune" title="Lassen sich bei laufender Simulation und auf dem Gerät ändern (Monitor & Tune)">${TUNE}</span>`) : nothing}
        ${extra}
      </div>`;
  }
  /** Maske eines Submodells: Parameter mit Wert (innen als Variable benutzbar), Text auf dem Block */
  private renderMask(b: BlockInstance) {
    const mask = b.mask, done = () => { this.editor.render(); this.commit(); this.requestUpdate(); };
    if (!mask) return this.section('Maske', html`<button class="ma-keep ma-mask-new" @click=${() => { b.mask = { params: [], text: b.id }; done(); }}>Maske anlegen</button>
      <small class="hint">Eigene Parameter für das Submodell, wie der Mask Editor in Simulink: Die Blöcke darin benutzen sie in ihren Ausdrücken wie Variablen.</small>`);
    const value = (name: string) => { const v = b.params[name] ?? 0; return typeof v === 'string' ? v : formatVector(Array.isArray(v) ? v : [v]); };
    const set = (name: string, s: string) => {
      const n = Number(s.replace(/^([-+]?\d+),(\d+)$/, '$1.$2'));
      b.params[name] = !s ? 0 : Number.isFinite(n) ? n : parseVector(s) ?? s;
      done();
    };
    const add = (e: Event) => {
      e.preventDefault();
      const f = e.target as HTMLFormElement, inp = f.elements.namedItem('name') as HTMLInputElement, name = inp.value.trim();
      const error = !MASK_NAME.test(name) ? 'Ein Name wie eine Variable: Buchstaben, Ziffern, _' : mask.params.some(p => p.name === name) ? 'Den Parameter gibt es schon' : '';
      inp.setCustomValidity(error);
      if (error) { inp.reportValidity(); return; }
      const label = (f.elements.namedItem('label') as HTMLInputElement).value.trim();
      mask.params.push({ name, ...(label && { label }) });
      if (!(name in b.params)) b.params[name] = 1;
      f.reset(); done();
    };
    return this.section('Maske', html`
      ${mask.params.map(p => html`<label class="ma-row ma-mask-param" title=${`Innen als ${p.name} benutzbar`}><span class="ma-key">${p.label ?? p.name}</span>
        <input type="text" spellcheck="false" class="ma-param" data-mask=${p.name} .value=${this.field(value(p.name))} @change=${(e: Event) => set(p.name, (e.target as HTMLInputElement).value.trim())}>
        <button class="ma-port" title="Parameter ${p.name} entfernen" @click=${() => { mask.params = mask.params.filter(q => q !== p); delete b.params[p.name]; done(); }}>×</button></label>`)}
      <form class="ma-mask-add" @submit=${add}><input name="name" placeholder="Name" spellcheck="false" @input=${(e: Event) => (e.target as HTMLInputElement).setCustomValidity('')}>
        <input name="label" placeholder="Beschriftung"><button>Hinzufügen</button></form>
      <label class="ma-row" title="Steht auf dem Block statt der Portnamen. Mehrere Zeilen möglich, {K} zeigt den Wert von K"><span class="ma-key">Text</span>
        <textarea class="ma-param ma-mask-text" rows="2" .value=${this.field(mask.text ?? '')} @change=${(e: Event) => { mask.text = (e.target as HTMLTextAreaElement).value || undefined; done(); }}></textarea></label>
      <button class="ma-keep" @click=${() => { for (const p of mask.params) delete b.params[p.name]; b.mask = undefined; done(); }}>Maske entfernen</button>
      <small class="hint">Werte sind Zahlen, Vektoren oder Ausdrücke mit Variablen aus dem Workspace. Innen gilt die Maske vor dem Workspace, eine innere Maske vor der äußeren.</small>`);
  }

  private async testLed(b: BlockInstance) {
    const hw = connectedDevice();
    if (!hw) return;
    try { await hw.testLed(ioPins([{ ...b, params: numericParams(b, this.values) }])); }
    catch (e) { this.fail(e as Error); }
  }

  /** Was Strejc aus T_E und T_B macht, nur zum Lesen; auf Wunsch als n und T übernehmen */
  private renderPtn(b: BlockInstance) {
    const p = resolve(byType.get('PTn')!, numericParams(b, this.values)).p;
    let q: Ptn;
    try { q = ptnOf(p); } catch (e) { return html`<small class="ma-error">${(e as Error).message}</small>`; }
    const out = (v: string) => html`<output class="ma-out">${v}</output>`, num = (v: number) => +v.toPrecision(4);
    const strejcMode = p.Eingabe !== 1;
    return html`<div class="ma-ptn">
      ${strejcMode ? html`<small class="hint">Nach Strejc: ${q.n} gleiche PT1-Glieder, der Rest von T_E als Totzeit.</small>` : nothing}
      ${this.row('n', out(String(q.n)), 'Ordnung')}
      ${this.row('T', out(`${num(q.T)} s`), 'Zeitkonstante je PT1-Glied')}
      ${this.row('T_t', out(`${num(q.Tt)} s`), 'Totzeit')}
      ${strejcMode ? html`<button class="ma-keep" title="Eingabe auf n und T umstellen, mit diesen Werten" @click=${() => {
        Object.assign(b.params, { Eingabe: 1, n: q.n, T: num(q.T), Totzeit: num(q.Tt) });
        this.editor.render(); this.commit(); this.requestUpdate();
      }}>Als n und T übernehmen</button>` : nothing}
    </div>`;
  }

  /** Stützpunkte als Tabelle, mit Vorschau (Signalverlauf: zum Zeichnen), CSV und Einfügen aus der Zwischenablage */
  private renderCurve(b: BlockInstance, c: CurveTable = LOOKUP_TABLE) {
    const bt = byType.get(b.type)!, def = (n: string) => bt.params.find(p => p.name === n)!.default as number[];
    const X = b.params[c.x] ?? def(c.x), Y = b.params[c.y] ?? def(c.y), signal = b.type === 'SignalEditor';
    if (!Array.isArray(X) || !Array.isArray(Y)) return html`<p class="hint">Die Stützpunkte kommen aus Ausdrücken. Für die Tabelle Zahlen eintragen.</p>`;
    const store = (x: number[], y: number[]) => { b.params[c.x] = x; b.params[c.y] = y; this.editor.render(); this.requestUpdate(); };
    const set = (x: number[], y: number[]) => { store(x, y); this.commit(); };
    const stairs = b.params.Interpolation === 1, end = Number(b.params.Ende ?? 0);
    const n = Math.max(X.length, Y.length), problem = signal ? signalProblem(X, Y, end) : lookupProblem(X, Y), bad = (i: number) => i > 0 && !(signal ? X[i] >= X[i - 1] : X[i] > X[i - 1]);
    const cell = (i: number, col: 'x' | 'y') => html`<input type="text" inputmode="decimal" spellcheck="false" class=${col === 'x' && bad(i) ? 'bad' : ''} .value=${live(String((col === 'x' ? X : Y)[i] ?? ''))}
      @change=${(e: Event) => {
        const v = Number((e.target as HTMLInputElement).value.trim().replace(',', '.')), x = [...X], y = [...Y];
        if (!Number.isFinite(v)) { this.requestUpdate(); return; }
        (col === 'x' ? x : y)[i] = v;
        set(x, y);
      }}>`;
    const paste = (text: string) => { try { const r = parseCsv(text); set(r.x, r.y); } catch (e) { this.fail(e as Error); } };
    return html`<div class="ma-curve">
      ${signal ? signalDraw({ t: X, y: Y, stairs, end }, (x, y, done) => (done ? set : store)(x, y))
        : html`<svg viewBox="0 0 160 80" class="ma-preview" aria-label="Vorschau"><path class="axes" d="M1 79H159M1 1V79"/><path d=${curvePath(X, Y, 160, 80, stairs)}/></svg>`}
      ${problem ? html`<small class="ma-error">${problem}</small>` : nothing}
      <table class="ma-table" @paste=${(e: ClipboardEvent) => { const t = e.clipboardData?.getData('text') ?? ''; if (/[\n;\t]/.test(t.trim())) { e.preventDefault(); paste(t); } }}>
        <thead><tr><th>${c.hx}</th><th>${c.hy}</th><th></th></tr></thead>
        <tbody>${Array.from({ length: n }, (_, i) => html`<tr><td>${cell(i, 'x')}</td><td>${cell(i, 'y')}</td>
          <td><button title="Zeile löschen" ?disabled=${n < 2} @click=${() => set(X.filter((_, k) => k !== i), Y.filter((_, k) => k !== i))}>×</button></td></tr>`)}</tbody>
      </table>
      <div class="ma-buttons">
        <button title="Stützpunkt hinten anfügen" @click=${() => { const d = n > 1 ? X[n - 1] - X[n - 2] : 1; set([...X, (X[n - 1] ?? 0) + d], [...Y, Y[n - 1] ?? 0]); }}>+ Zeile</button>
        <button title="CSV-Datei mit zwei Spalten x und y (Trennzeichen ; oder , oder Tab, Dezimalkomma geht)" @click=${() => void this.importCsv(paste)}>CSV …</button>
        <button title="Als CSV speichern" @click=${() => void saveFile(`${b.id}.csv`, toCsv(X, Y)).catch(e => this.fail(e as Error))}>Export</button>
      </div>
      <small class="hint">${signal ? 'Zeichnen: Klick setzt einen Punkt, Ziehen verschiebt ihn (Umschalt: ohne Raster), Doppelklick löscht ihn. ' : ''}Zellen mit Tab/Enter wechseln. Tabelle aus Excel einfach hineinkopieren (Strg+V).</small>
    </div>`;
  }

  private async importCsv(take: (text: string) => void) {
    const f = await openFile('.csv,.txt,text/csv,text/plain');
    if (f) take(f.text);
  }

  /** Felder im Ribbon, wie "Stop Time" in Simulink. */
  /** hw: Kopie im Reiter „Hardware“, dort ist die Stoppzeit bei „Endzeit unbestimmt“ gesperrt */
  private renderSettings(hw = false) {
    const locked = hw && model.untilStop !== false;
    const number = (label: string, key: 'stopTime' | 'step' | 'buffer', title: string, value = model[key] ?? BUFFER_S) => html`<label title=${key === 'stopTime' && locked ? 'Endzeit unbestimmt: Läufe mit Hardware enden mit Stopp. Für eine feste Dauer das Häkchen unter „Zielhardware“ entfernen' : title}><span>${label}</span>
      <input .value=${this.field(key === 'stopTime' ? showStopTime(value) : String(value))} ?disabled=${!this.doc || (key === 'stopTime' && locked)} @change=${(e: Event) => {
        const inp = e.target as HTMLInputElement, v = key === 'stopTime' ? parseStopTime(inp.value) : Number(inp.value.replace(',', '.'));
        const ok = v > 0 && (Number.isFinite(v) || key === 'stopTime');
        inp.classList.toggle('bad', !ok);
        if (ok) { if (key === 'buffer') model.buffer = v === BUFFER_S ? undefined : v; else model[key] = v; this.commit(); }
      }}><span class="ma-unit">s</span></label>`;
    return html`
      ${number('Stoppzeit', 'stopTime', 'Ende der Simulation. Läufe mit Hardware enden bei „Endzeit unbestimmt“ erst mit Stopp. inf: auch hier erst mit Stopp')}
      ${number('Schrittweite', 'step', model.solver === 'ode45' ? 'Raster für Ausgaben, Scopes und diskrete Blöcke. Dazwischen wählt ode45 die Schrittweite selbst' : 'Feste Schrittweite des Solvers')}
      <label title="Verfahren, mit dem die Zustände integriert werden"><span>Solver</span><select ?disabled=${!this.doc} .value=${live(model.solver ?? 'rk4')} @change=${(e: Event) => { model.solver = (e.target as HTMLSelectElement).value as Solver; this.commit(); }}>
        ${Object.entries(SOLVERS).map(([k, v]) => html`<option value=${k}>${v.replace(', variabel', '')}</option>`)}</select></label>
      ${model.solver === 'ode45' ? html`<label title="Relative Toleranz des Fehlers je Schritt (RelTol). Kleiner: genauer, aber mehr Rechenschritte"><span>Toleranz</span>
        <input .value=${this.field(String(model.relTol ?? 1e-3))} ?disabled=${!this.doc} @change=${(e: Event) => {
          const inp = e.target as HTMLInputElement, v = Number(inp.value.replace(',', '.')), ok = v > 0 && v < 1;
          inp.classList.toggle('bad', !ok);
          if (ok) { model.relTol = v === 1e-3 ? undefined : v; this.commit(); }
        }}></label>
      <label title="Größte Schrittweite von ode45 (MaxStep), leer: die Schrittweite des Rasters. Kleiner verhindert, dass ode45 kurze Ereignisse überspringt"><span>Max. Schritt</span>
        <input .value=${this.field(model.maxStep === undefined ? '' : String(model.maxStep))} placeholder=${String(model.step)} ?disabled=${!this.doc} @change=${(e: Event) => {
          const inp = e.target as HTMLInputElement, text = inp.value.trim(), v = Number(text.replace(',', '.')), ok = !text || v > 0;
          inp.classList.toggle('bad', !ok);
          if (ok) { model.maxStep = text && v < model.step ? v : undefined; this.commit(); }
        }}><span class="ma-unit">s</span></label>
      <label title="Schaltzeitpunkte von Relais, Schalter, Sättigung und Dreipunktglied genau treffen: ode45 sucht den Nulldurchgang und beginnt dort einen neuen Schritt"><span>Nulldurchgänge</span>
        <input type="checkbox" class="ma-zc" .checked=${live(model.zeroCrossing !== false)} ?disabled=${!this.doc} @change=${(e: Event) => { model.zeroCrossing = (e.target as HTMLInputElement).checked ? undefined : false; this.commit(); }}></label>` : nothing}
      ${hw ? nothing : html`${this.stateField('Endzustand', 'finalStateVar', 'xFinal', 'Endzustand nach dem Lauf als Variable in den Workspace legen (Zeit, Zustände und Speicher aller Blöcke, wie „Final states“ in Simulink). Leer: nicht speichern')}
      ${this.stateField('Anfangszustand', 'initialStateVar', 'xInitial', 'Lauf beginnt mit dem Zustand aus dieser Workspace-Variable und rechnet von dessen Zeit bis zur Stoppzeit weiter. Schrittweite und Blöcke müssen gleich sein, Parameter dürfen sich ändern. Leer: Anfangswerte der Blöcke')}`}
    `;
  }

  /** Name einer Workspace-Variable für den End- oder Anfangszustand */
  private stateField(label: string, key: 'finalStateVar' | 'initialStateVar', placeholder: string, title: string) {
    return html`<label title=${title}><span>${label}</span>
      <input class=${`ma-${key}`} spellcheck="false" .value=${this.field(model[key] ?? '')} placeholder=${placeholder} ?disabled=${!this.doc} @change=${(e: Event) => {
        const inp = e.target as HTMLInputElement, v = inp.value.trim(), ok = !v || /^[\p{L}_][\p{L}\p{N}_]*$/u.test(v);
        inp.classList.toggle('bad', !ok);
        if (ok) { model[key] = v || undefined; this.commit(); }
      }}></label>`;
  }
  /** Gruppe „Hardware“: Zielhardware (danach richten sich die Pins und der Weg der Verbindung), Ende der Läufe, Speicher */
  private renderBoard() {
    const endless = this.hwStop() === Infinity || model.stopTime === Infinity;
    return html`<label title="Board für die Hardware-Blöcke: Danach richten sich die erlaubten Pins und der Weg der Verbindung (ESP32-S3, STM32G431 und Factory in a Box: WebUSB, Arduino: Web Serial). Ein verbundenes Gerät meldet sein Board selbst"><span>Zielhardware</span>
      <select ?disabled=${!this.doc} .value=${live(this.boardId())} @change=${(e: Event) => { const v = (e.target as HTMLSelectElement).value as BoardId; model.board = v === DEFAULT_BOARD ? undefined : v; this.commit(); }}>
      ${Object.values(BOARDS).map(x => html`<option value=${x.id}>${x.name}</option>`)}</select></label>
      <label class="ma-check" title="Echtzeit, Auf Gerät und Aufzeichnen laufen, bis Stopp gedrückt wird oder ein Block „Trigger Stop“ bzw. „Simulation beenden“ auslöst. Aus: Sie enden nach der Stoppzeit. Die Simulation im Browser rechnet immer bis zur Stoppzeit">
        <input type="checkbox" ?disabled=${!this.doc} .checked=${live(model.untilStop !== false)} @change=${(e: Event) => { if ((e.target as HTMLInputElement).checked) delete model.untilStop; else model.untilStop = false; this.commit(); }}>Endzeit unbestimmt (bis Stopp)</label>
      ${endless ? html`<label title="Läufe bis Stopp behalten die letzten so vielen Sekunden (Ringpuffer), ältere Werte fallen heraus. Beim Aufzeichnen begrenzt zusätzlich der Speicher des Geräts"><span>Speicher</span>
        <input .value=${this.field(String(model.buffer ?? BUFFER_S))} ?disabled=${!this.doc} @change=${(e: Event) => {
          const inp = e.target as HTMLInputElement, v = Number(inp.value.replace(',', '.')), ok = v > 0 && Number.isFinite(v);
          inp.classList.toggle('bad', !ok);
          if (ok) { model.buffer = v === BUFFER_S ? undefined : v; this.commit(); }
        }}><span class="ma-unit">s</span></label>` : nothing}`;
  }
  protected updated() {
    this.classList.toggle('props-open', this.propsOpen); this.style.setProperty('--props-w', `${this.propsWidth}px`);
    render(this.renderSettings(), this.settings); render(this.renderSettings(true), this.settingsHw); render(this.renderBoard(), this.boardField); }
  /** Läuft das Modell gerade in Echtzeit oder auf dem Gerät? (Hardware ▸ Trennen ist dann gesperrt) */
  get running() { return !!this.live; }

  private renderMenu() {
    if (!this.menu) return nothing;
    const { line, x, y } = this.menu;
    const item = (label: string, run: () => void, disabled = false) => html`<button ?disabled=${disabled} @click=${() => { this.menu = undefined; run(); }}>${label}</button>`;
    return html`<div class="ma-menu" style="left:${x}px;top:${y}px">
      ${item('Signalname …', () => void this.rename(line))}
      ${item(line.halt ? `Haltepunkt (${haltText(line.halt)}) …` : 'Haltepunkt …', () => void this.askHalt(line))}
      ${item('Automatisch verlegen', () => this.editor.autoRoute(line), !line.route)}
      ${item('Löschen', () => this.editor.deleteSelected())}</div>`;
  }

  private renderLibrary() {
    const find = this.filter.trim().toLowerCase();
    const hits = library.filter(b => (this.path.length || (b.type !== 'SubIn' && b.type !== 'SubOut')) && `${b.label ?? ''} ${b.type} ${b.category}`.toLowerCase().includes(find));
    return [...new Set(hits.map(b => b.category))].map(c => html`<details open><summary>${c}</summary>${hits.filter(b => b.category === c).map(b => {
      const g = look(b, {}), cs = b.type.startsWith(CS_PREFIX);
      return html`<div class="ma-item ${cs ? 'cs' : ''}" draggable="true" data-type=${b.type} title="${b.label ?? b.type}${cs ? ' (C#-Block)' : ''}: ins Modell ziehen oder doppelklicken"
        @dragstart=${(e: DragEvent) => e.dataTransfer!.setData('text/plain', b.type)} @dblclick=${() => { if (this.doc) this.editor.addBlockInView(b.type); }}>
        <svg class="blk ${cs ? 'cs' : ''}" viewBox="-1 -1 ${g.w + 2} ${g.h + 2}">${unsafeSVG(g.svg)}</svg><span>${b.label ?? b.type}</span></div>`;
    })}</details>`).concat(this.renderShapes(find));
  }

  /** Text, Linie und Rechteck: wie Blöcke hineinziehen oder doppelklicken */
  private renderShapes(find: string) {
    const hits = (Object.entries(SHAPES) as [ShapeType, typeof SHAPES[ShapeType]][]).filter(([, s]) => `${s.label} grafik`.toLowerCase().includes(find));
    return hits.length ? [html`<details open><summary>Grafik</summary>${hits.map(([type, s]) => html`<div class="ma-item" draggable="true" data-shape=${type} title="${s.label}: ins Modell ziehen oder doppelklicken"
      @dragstart=${(e: DragEvent) => e.dataTransfer!.setData('text/plain', 'shape:' + type)} @dblclick=${() => { if (this.doc) this.editor.addShape(type); }}>
      <svg class="ma-shape" viewBox="0 0 60 40">${unsafeSVG(s.icon)}</svg><span>${s.label}</span></div>`)}</details>`] : [];
  }

  render() {
    void this.libVersion;
    this.classList.toggle('no-palette', !this.palette);
    return html`
      ${this.palette ? nothing : html`<button class="ma-palette-strip" title="Blockbibliothek einblenden (Strg+Umschalt+X)" @click=${() => this.togglePalette()}>▸ Bibliothek</button>`}
      <aside class="ma-palette">
        <div class="ma-palette-head"><b>Bibliothek</b><button title="Blockbibliothek ausblenden (Strg+Umschalt+X)" @click=${() => this.togglePalette()}>◂</button></div>
        <input type="search" placeholder="Block suchen" .value=${live(this.filter)} @input=${(e: Event) => (this.filter = (e.target as HTMLInputElement).value)}>
        ${this.renderLibrary()}
      </aside>
      <section class="ma-center">
        ${this.path.length ? html`<nav class="ma-path" aria-label="Submodell"><button title="Eine Ebene nach außen" @click=${() => this.enter(this.path.slice(0, -1))}>▲ Nach außen</button>
          ${['Modell', ...this.path].map((name, i) => i === this.path.length ? html`<b>${name}</b>` : html`<a href="#" @click=${(e: Event) => { e.preventDefault(); this.enter(this.path.slice(0, i)); }}>${name}</a> ›`)}</nav>` : nothing}
        <svg id="diagram" class=${this.rates ? 'rates' : ''}></svg>
        ${this.rates && this.doc ? html`<ul class="ma-rates" aria-label="Abtastzeiten">${this.rateInfo().legend.map(x => html`<li class=${x.cls}><i></i>${x.text}</li>`)}</ul>` : nothing}
      </section>
      <aside class="ma-props ${this.propsOpen ? 'open' : ''}" style="width:${this.propsWidth}px" aria-label="Eigenschaften" ?inert=${!this.propsOpen}>
        <div class="ma-split" title="Breite ziehen, Doppelklick: Standard" @mousedown=${(e: MouseEvent) => this.resize(e)}
          @dblclick=${() => { this.propsWidth = 260; localStorage.removeItem('matperfekt.propsWidth'); }}></div>
        <div class="ma-props-body">${this.renderProps()}</div>
      </aside>${this.renderMenu()}`;
  }
}
