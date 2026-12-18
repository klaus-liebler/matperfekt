// Führt Skripte, Abschnitte und Befehle in einem Web Worker aus. Alle teilen sich dort einen Workspace.
import type { Values } from '../engine/expressions';
import type { Model } from '../engine/model';
import type { StatusKind } from '@klaus-liebler/ui-shell/shell/status-bar.ts';
import type { Assist, AssistKind, CompileResult, Diagnostic } from '../csharp/dotnet';
import type { BlockType } from '../engine/block';
import { loadingRelay } from '../ui/loading';
import { log } from '../log';
import { csharp, model } from '../model-store';
import { documents, ModelDoc } from '../project/documents';
import { project } from '../project/project';
import { kindOf } from '../project/files';
import { parse } from '../model-io';
import { output } from '../workspaces/output-panel';
import type { Figure, PaperOp } from './host';
import type { ScriptLink, ScriptLinkHost, ScriptOp } from '../can/script-link';
import { confirmDialog } from '@klaus-liebler/ui-shell/shell/dialogs.ts';
import type { LivePrint } from './live';
import type { FromWorker, Run, ToWorker } from './worker';
import { ExperimentSession } from '../experiment/session';
import { DATA_EXT, DATA_LIMIT, MAT_EXT, UNREADABLE, readsFiles } from './data-files';
import { workspaceText } from './workspace-file';
import { STYLE_EXT } from '../ui/plot-style';

/** Modelle des Projekts für Sim("…"), Linearize("…"), Linmod("…") und Findop("…"): offene in ihrem aktuellen Stand, die anderen aus der Datei */
export async function projectModels(source: string): Promise<Record<string, Model> | undefined> {
  if (!/\b(Sim|Linearize|Linmod|Findop)\s*\(/.test(source)) return undefined;
  const models: Record<string, Model> = {};
  for (const path of project.ready ? project.files.filter(f => kindOf(f) === 'model') : []) {
    try { models[path] = parse(await project.read(path)).model; } catch { /* unlesbar: fehlt in der Liste */ }
  }
  for (const d of documents.files) if (d instanceof ModelDoc) models[d.file ?? d.name] = d.model;
  return models;
}

/** Textdateien des Projekts für Readmatrix, Readtable, Readlines (bis DATA_LIMIT Zeichen insgesamt) */
export async function projectFiles(source: string): Promise<Record<string, string> | undefined> {
  if (!readsFiles(source) || !project.ready) return undefined;
  const files: Record<string, string> = {};
  let total = 0;
  // Plot-Stile (Plotstyle) kommen wie Datendateien mit
  // .mat-Dateien kommen als Workspace-Text (für Load), übersetzt hier im Haupt-Thread (DecompressionStream)
  for (const path of project.files.filter(f => DATA_EXT.test(f) || MAT_EXT.test(f) || f.toLowerCase().endsWith(STYLE_EXT))) {
    try {
      const text = MAT_EXT.test(path) ? await workspaceText(path, () => project.readFile(path)).catch(e => UNREADABLE + (e as Error).message) : await project.read(path);
      if ((total += text.length) > DATA_LIMIT) { output.print(`Hinweis: Dateien über ${DATA_LIMIT / 1024 / 1024} MB insgesamt werden nicht mitgegeben (ab ${path})`, 'info'); break; }
      files[path] = text;
    } catch { /* unlesbar: fehlt in der Liste */ }
  }
  return files;
}

export interface Outcome { success: boolean; diagnostics: Diagnostic[]; error?: string; errorLine: number }
const FAILED: Outcome = { success: false, diagnostics: [], errorLine: -1 };

class ScriptEngine {
  busy = false;
  status: { text: string; kind: StatusKind } = { text: 'F5 führt das Skript aus. Der erste Lauf lädt die .NET-Laufzeit.', kind: 'idle' };
  figures: Figure[] = [];
  /** Ergebnis von "Run and Time" */
  profile: { line: number; count: number; ms: number; code: string }[] = [];
  /** Ausgaben des laufenden Live-Skripts mit Zeile (0-basiert, -1 unbekannt) */
  livePrints?: LivePrint[];
  /** Ergebnis des letzten Live-Laufs: Ausgaben, Diagramme (mit Zeile) und Fehler je Zeile */
  live?: { source: string; prints: LivePrint[]; figures: Figure[]; error?: string; errorLine: number; diagnostics: Diagnostic[] };
  /** Springt im Skript zu einer Zeile (ab 0). */
  goto: (line: number) => void = () => {};
  /** Übergibt ein Modell an die Modellansicht (in app.ts verdrahtet). */
  showModel: (m: Model, update: boolean) => void = () => {};
  /** Nach jedem Lauf: Variablen können sich geändert haben. */
  onWorkspace: () => void = () => {};
  /** Versuchsbereich eines Skripts mit Interact oder Live: Bedienelemente, Messwerte, Linienschreiber, Flächen */
  readonly ui = new ExperimentSession(json => this.dispatchUi(json));
  /** Verbindung zur CAN-Messung, gesetzt von der Ansicht (workspaces/can-app.ts) */
  connectCan?: (host: ScriptLinkHost) => ScriptLink;
  private link?: ScriptLink;
  /** Letzter Zustand von link.active: Das Ende eines Skripts an der Messung wird einmal gemeldet */
  private canActive = false;
  private listeners = new Set<() => void>();
  private worker?: Worker;
  private checks = 0;
  private requests = 0;
  private stopRun?: () => void;
  /** Anfrage des vorigen Versuchs (Takt), die beim neuen Lauf noch unterwegs war: Ihre Meldungen gehören nicht mehr dazu */
  private stale = 0;
  private lastDispatch = 0;
  /** Befehle, die auf das Ende des laufenden Laufs warten (true: ausführen, false: verworfen nach Abbruch) */
  private waiting: ((go: boolean) => void)[] = [];

  constructor() { this.ui.subscribe(() => this.changed()); }

  subscribe(cb: () => void) { this.listeners.add(cb); return () => { this.listeners.delete(cb); }; }
  private changed() { for (const l of this.listeners) l(); }
  private setStatus(text: string, kind: StatusKind) { this.status = { text, kind }; this.changed(); }
  clearFigures() { this.figures = []; this.changed(); }
  /** Ziel von Paper.… (paper/paper-link.ts, von der App „LaTeX“ eingetragen) */
  /** source: Text, der lief (Wertliste: „veraltet“, wenn sich das Skript danach ändert) */
  paper?: { available(): boolean; apply(ops: PaperOp[], script?: string, source?: string): Promise<void> };

  /** Läuft ein Lauf oder ein Versuch mit Live? Dann gibt es etwas anzuhalten. */
  get stoppable() { return this.busy || this.ui.live || this.canActive; }

  // ---- Skripte an der CAN-Messung (can/script-link.ts): laufen nach run() in Bündeln weiter ----

  private canLink() {
    return this.connectCan?.({
      post: json => {
        if (this.busy || !this.worker) return false;
        this.worker.postMessage({ type: 'can', json } satisfies ToWorker);
        return true;
      },
      confirm: confirmDialog,
      read: p => project.read(p),
      write: async (p, text) => {
        if (!project.ready) throw new Error('Erst einen Ordner öffnen');
        await project.write(p, text);
        output.print(`${p} geschrieben`, 'info');
      },
      onLog: (t, level = 'info') => { log('Skript', t, level); if (level !== 'info') output.print(t, level === 'error' ? 'error' : 'info'); },
      onChange: () => { if (!this.busy) this.canChanged(); },
    });
  }
  /** Beginn oder Ende des Skripts an der Messung anzeigen */
  private canChanged() {
    const active = !!this.link?.active;
    if (active === this.canActive) return;
    this.canActive = active;
    if (active) this.setStatus('Skript läuft an der CAN-Messung', 'busy');
    else {
      this.worker?.postMessage({ type: 'can' } satisfies ToWorker); // letzte Werte der Variablen
      this.setStatus('Skript an der CAN-Messung beendet', 'ok');
    }
  }
  private canAnswered(r: { error: string | null; line: number; stopped: boolean }) {
    if (!this.link) return;
    if (!r.error) { this.link.answered(); return; }
    this.endCan();
    if (r.stopped) { output.print(`${r.error}, Skript beendet`, 'info'); this.setStatus('Messung gestoppt, Skript beendet', 'idle'); return; }
    output.print(`${r.line >= 0 ? `Zeile ${r.line + 1}: ` : ''}${r.error}`, 'error');
    log('Skript', `An der CAN-Messung: ${r.error}`, 'error');
    this.setStatus('Laufzeitfehler im Skript', 'error');
  }
  /** Abos, Takte und offene Aufträge beenden */
  private endCan() {
    if (!this.link) return;
    this.link.close();
    this.link = undefined;
    this.canActive = false;
    this.worker?.postMessage({ type: 'can' } satisfies ToWorker);
  }

  /**
   * Bricht den Lauf ab (die Laufzeit im Worker wird verworfen, und mit ihr der Workspace). Ohne Lauf hält sie einen
   * laufenden Versuch (Live) an: keine Takte mehr, Workspace und Anzeige bleiben.
   */
  stop() {
    if (!this.busy && this.ui.live) {
      this.ui.halt();
      output.print('Live angehalten. Erneut ausführen startet den Versuch von vorn.', 'info');
      this.setStatus('Live angehalten', 'idle');
      return;
    }
    if (!this.busy && this.canActive) {
      this.endCan();
      output.print('Skript an der CAN-Messung angehalten. Die Messung läuft weiter.', 'info');
      this.setStatus('Skript angehalten', 'idle');
      return;
    }
    if (!this.busy || !this.stopRun) return;
    const queued = this.waiting.splice(0);
    if (queued.length) output.print(`${queued.length === 1 ? 'Wartender Befehl' : `${queued.length} wartende Befehle`} nicht ausgeführt (abgebrochen)`, 'error');
    for (const w of queued) w(false);
    this.worker?.terminate();
    this.worker = undefined;
    this.endCan();
    this.awaited = 0; // Antworten der alten Laufzeit kommen nicht mehr
    this.stale = 0;
    this.ui.reset();
    this.relay(null);
    this.stopRun();
  }

  /** Ladeanzeige für .NET/Roslyn im Worker */
  private relay = loadingRelay(() => this.busy || this.awaited > 0);
  /** Anfragen, auf die die Oberfläche wartet (Übersetzen, Blockparameter) */
  private awaited = 0;
  private await<T>(p: Promise<T>): Promise<T> {
    this.awaited++;
    this.relay.refresh();
    return p.finally(() => { this.awaited--; this.relay.refresh(); });
  }

  private getWorker() {
    if (!this.worker) {
      this.worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'MatPerfekt-Skript' });
      // Kommt auch außerhalb eines Laufs (Signale aus der Simulation)
      this.worker.addEventListener('message', (e: MessageEvent<FromWorker>) => {
        if (e.data.type === 'loading') this.relay(e.data.state);
        else if (e.data.type === 'vars') output.setVars(e.data.vars);
        else if (e.data.type === 'print') {
          output.print(e.data.text, e.data.kind ?? 'out');
          if (this.livePrints) this.livePrints.push({ line: e.data.line ?? -1, text: e.data.text, kind: e.data.kind ?? 'out' });
        }
        else if (e.data.type === 'ui') { if (!this.stale) this.ui.apply(e.data.updates); }
        else if (e.data.type === 'write') {
          const { path, text } = e.data;
          (typeof text === 'string' ? project.write(path, text) : project.writeMany([[path, text]])).then(() => output.print(`${path} geschrieben`, 'info'), err => output.print(`${path}: ${(err as Error).message}`, 'error'));
        }
        else if (e.data.type === 'dispatched') {
          if (this.stale) { if (e.data.id >= this.stale) this.stale = 0; return; }
          if (e.data.error) output.print(e.data.error, 'error');
          if (e.data.figures) this.figures = e.data.figures;
          this.ui.answered(e.data.error);
        } else if (e.data.type === 'can') this.link?.handle(JSON.parse(e.data.ops) as ScriptOp[]);
        else if (e.data.type === 'can-answered') {
          if (e.data.figures) { this.figures = e.data.figures; this.changed(); }
          this.canAnswered(e.data.result);
        } else if (e.data.type === 'show' && !this.busy) { this.showModel(e.data.model, e.data.update); output.print('Modell im Diagramm geändert (Rückgängig geht)', 'info'); }
      });
    }
    return this.worker;
  }

  /** Bedienelement verstellt (Interact): Neuberechnung im Worker, nicht während eines Laufs */
  private dispatchUi(json: string): boolean {
    if (this.busy || !this.worker) return false;
    this.worker.postMessage({ type: 'dispatch', id: this.lastDispatch = ++this.requests, json } satisfies ToWorker);
    return true;
  }

  /** Übersetzt C#-Blöcke im Skript-Worker (dort sind sie dann auch für Skripte bekannt). */
  compile(source: string, onProgress?: (text: string) => void): Promise<{ result: CompileResult; types: BlockType[] }> {
    const id = ++this.requests, worker = this.getWorker();
    return this.await(new Promise((resolve, reject) => {
      const answer = (e: MessageEvent<FromWorker>) => {
        const m = e.data;
        if (m.type === 'progress' && !this.busy) onProgress?.(m.text);
        else if (m.type === 'compiled' && m.id === id) { worker.removeEventListener('message', answer); resolve(m); }
        else if (m.type === 'failed' && !this.busy) { worker.removeEventListener('message', answer); reject(new Error(m.message)); }
      };
      worker.addEventListener('message', answer);
      worker.postMessage({ type: 'compile', id, source, base: document.baseURI } satisfies ToWorker);
    }));
  }

  /** Code-Analyse; nur die neueste Anfrage wird beantwortet. Während eines Laufs kommt die Antwort danach. */
  check(source: string, done: (d: Diagnostic[]) => void) {
    const id = ++this.checks, worker = this.getWorker();
    const answer = (e: MessageEvent<FromWorker>) => {
      if (e.data.type !== 'checked' || e.data.id !== id) return;
      worker.removeEventListener('message', answer);
      if (id === this.checks) done(e.data.result.diagnostics);
    };
    worker.addEventListener('message', answer);
    worker.postMessage({ type: 'check', id, source, base: document.baseURI } satisfies ToWorker);
  }

  /** IntelliSense. Während eines Laufs gibt es keine Antwort; onCancel meldet an, dass niemand mehr wartet. */
  assist(kind: AssistKind, source: string, position: number, blocks: boolean, onCancel?: (cancel: () => void) => void): Promise<Assist | undefined> {
    if (this.busy) return Promise.resolve(undefined);
    const id = ++this.requests, worker = this.getWorker();
    return new Promise(resolve => {
      const end = (r?: Assist | null) => { worker.removeEventListener('message', answer); resolve(r ?? undefined); };
      const answer = (e: MessageEvent<FromWorker>) => { if (e.data.type === 'assisted' && e.data.id === id) end(e.data.result); };
      worker.addEventListener('message', answer);
      onCancel?.(() => end());
      worker.postMessage({ type: 'assist', id, kind, source, position, blocks, base: document.baseURI } satisfies ToWorker);
    });
  }

  /** Berechnet Blockparameter. Während eines Laufs kommt die Antwort danach, nach einem Abbruch keine. */
  evaluate(expressions: string[], done: (v: Values) => void) {
    const id = ++this.requests, worker = this.getWorker();
    let answered = () => {};
    void this.await(new Promise<void>(r => (answered = r)));
    const answer = (e: MessageEvent<FromWorker>) => {
      if (e.data.type !== 'evaluated' || e.data.id !== id) return;
      worker.removeEventListener('message', answer);
      answered();
      done(e.data.values);
    };
    worker.addEventListener('message', answer);
    worker.postMessage({ type: 'evaluate', id, expressions, base: document.baseURI } satisfies ToWorker);
  }

  /** Legt Variablen aus einer Übergabe (Tutorial → MatPerfekt, tutorial/handover.ts) in den Workspace. Antwort: ihre Namen. */
  restore(json: string): Promise<string[]> {
    const id = ++this.requests, worker = this.getWorker();
    return this.await(new Promise((resolve, reject) => {
      const answer = (e: MessageEvent<FromWorker>) => {
        const m = e.data;
        if (m.type !== 'restored' || m.id !== id) return;
        worker.removeEventListener('message', answer);
        if (m.error) reject(new Error(m.error)); else resolve(m.names);
      };
      worker.addEventListener('message', answer);
      worker.postMessage({ type: 'restore', id, json, base: document.baseURI } satisfies ToWorker);
    }));
  }

  /** Speichert Signale einer Simulation als Variablen, dazu den Endzustand (SimState), wenn das Modell ihn will. */
  store(t: number[], series: Record<string, number[]>, state?: { name: string; json: string }) {
    // Nur Modelle mit To-Workspace-Blöcken oder Endzustand liefern etwas; erst dann startet der Skript-Worker
    if (Object.keys(series).length || state) this.getWorker().postMessage({ type: 'store', t, series, base: document.baseURI, ...(state && { state }) } satisfies ToWorker);
  }

  /** JSON des Simulationszustands in der Workspace-Variablen name (Anfangszustand eines Modells) */
  stateOf(name: string): Promise<string> {
    const id = ++this.requests, worker = this.getWorker();
    return new Promise((resolve, reject) => {
      const answer = (e: MessageEvent<FromWorker>) => {
        const m = e.data;
        if (m.type !== 'state' || m.id !== id) return;
        worker.removeEventListener('message', answer);
        if (m.error !== undefined) reject(new Error(m.error)); else resolve(m.json!);
      };
      worker.addEventListener('message', answer);
      worker.postMessage({ type: 'state-of', id, name, base: document.baseURI } satisfies ToWorker);
    });
  }

  /** undefined: es läuft schon etwas. */
  /** file: Skriptdatei (Verknüpfung im Paper: „Aktualisieren“ lässt sie noch einmal laufen) */
  async run(mode: Run['mode'], source: string, fresh = false, file?: string): Promise<Outcome | undefined> {
    if (this.busy) return undefined;
    this.busy = true;
    if (mode !== 'command' || fresh) {
      if (this.ui.waiting) this.stale = this.lastDispatch;
      this.ui.reset();
      this.endCan();
    }
    this.link ??= this.canLink();
    this.relay.refresh();
    this.changed();
    if (mode !== 'command') output.start(`── ${mode === 'section' ? 'Abschnitt' : mode === 'live' ? 'Live-Skript' : 'Lauf'} ${new Date().toLocaleTimeString()} ──`);
    this.livePrints = mode === 'live' ? [] : undefined;
    const say = output.print, t0 = performance.now();
    const worker = this.getWorker();
    try {
      const models = await projectModels(source), files = await projectFiles(source), paperOps: PaperOp[] = [];
      const outcome = await new Promise<FromWorker | { type: 'stopped' }>(resolve => {
        this.stopRun = () => resolve({ type: 'stopped' });
        worker.onerror = e => resolve({ type: 'failed', message: e.message || 'Skript-Worker ließ sich nicht starten' });
        worker.onmessage = (e: MessageEvent<FromWorker>) => {
          const m = e.data;
          switch (m.type) {
            case 'progress': this.setStatus(m.text, 'busy'); break;
            case 'print': case 'vars': case 'checked': case 'evaluated': case 'assisted': case 'compiled': case 'loading': case 'ui': case 'dispatched': case 'can': case 'can-answered': case 'write': case 'conserved': case 'restored': break; // siehe getWorker, check, evaluate, assist, compile, restore
            case 'paper': paperOps.push(m.op); break;
            case 'profile': {
              const code = source.split('\n');
              this.profile = m.lines.map(([line, count, ms]) => ({ line, count, ms, code: code[line]?.trim() ?? '' })).sort((a, b) => b.ms - a.ms);
              break;
            }
            case 'show': this.showModel(m.model, m.update); say(`Modell mit ${m.model.blocks.length} Blöcken im Diagramm geöffnet`, 'info'); break;
            case 'figures': this.figures = m.figures; this.changed(); break;
            default: resolve(m);
          }
        };
        const msg: ToWorker = { type: 'run', mode, source, base: document.baseURI, current: JSON.parse(JSON.stringify(model)), figures: mode === 'script' || mode === 'profile' || mode === 'live' || fresh ? [] : this.figures,
          csharp: (csharp.compiled() ?? documents.active('blocks'))?.text ?? '', models, files, canWrite: project.ready, fresh, can: this.link?.state(true), paper: !!this.paper?.available() };
        worker.postMessage(msg);
      });

      if (outcome.type === 'stopped') {
        say(`Abgebrochen nach ${((performance.now() - t0) / 1000).toFixed(1)} s. Der Workspace ist jetzt leer.`, 'error');
        output.setVars([]);
        this.setStatus('Skript abgebrochen', 'error');
        log('Skript', 'Skript abgebrochen', 'warn');
        return FAILED;
      }
      if (outcome.type === 'failed') throw Object.assign(new Error(outcome.message), { stack: outcome.stack ?? outcome.message });
      if (outcome.type !== 'done') return FAILED;
      const r = outcome.result, errors = r.diagnostics.filter(d => d.severity === 'error');
      if (!errors.length) this.figures = outcome.figures;
      // Paper.…: nach dem Lauf ins Paper schreiben (auch nach einem Laufzeitfehler das, was bis dahin kam)
      if (paperOps.length && this.paper) await this.paper.apply(paperOps, file, source).catch(e => say(`Paper: ${(e as Error).message}`, 'error'));
      if (this.livePrints) this.live = { source, prints: this.livePrints, figures: outcome.figures, error: r.error ?? undefined, errorLine: r.errorLine, diagnostics: r.diagnostics };
      const at = (line: number) => (mode === 'command' || line < 0 ? '' : `Zeile ${line + 1}: `);
      for (const d of errors) say(at(d.line) + d.message, 'error');
      if (r.error) say(at(r.errorLine) + r.error, 'error');
      this.setStatus(r.success ? `Fertig: übersetzt in ${r.compileMs.toFixed(0)} ms, ausgeführt in ${r.runMs.toFixed(0)} ms`
        : errors.length ? `${errors.length} Fehler beim Übersetzen` : 'Laufzeitfehler im Skript', r.success ? 'ok' : 'error');
      if (mode !== 'command') log('Skript', this.status.text, r.success ? 'info' : 'error');
      if (r.detail) log('Skript', r.detail, 'error');
      return { success: r.success, diagnostics: r.diagnostics, error: r.error ?? undefined, errorLine: r.errorLine };
    } catch (e) {
      say((e as Error).message, 'error');
      this.setStatus((e as Error).message, 'error');
      log('Skript', (e as Error).stack ?? (e as Error).message, 'error');
      return FAILED;
    } finally {
      this.stopRun = undefined;
      this.busy = false;
      this.canChanged();
      this.waiting.shift()?.(true); // nächster Befehl aus dem Command Window: setzt busy sofort wieder
      this.ui.flush();
      this.relay.refresh();
      this.changed();
      this.onWorkspace();
    }
  }

  /** Befehl aus dem Command Window. fresh: startet eine App (Ribbon „Apps“), vorher Bedienelemente und Diagramme vergessen. */
  async command(text: string, fresh = false) {
    const before = this.figures;
    output.print(`>> ${text}`, 'info');
    if (/^close(\s+all)?\s*;?$/.test(text.trim())) return this.clearFigures();
    // Läuft noch etwas (Skript, App, voriger Befehl), wartet der Befehl in einer Warteschlange statt verloren zu gehen
    if (this.busy) output.print('wartet, bis der laufende Befehl fertig ist …', 'info');
    while (this.busy) if (!await new Promise<boolean>(go => this.waiting.push(go))) return;
    await this.run('command', text, fresh);
    // Neben einem Skript stehen die Diagramme schon im Blick
    if (this.figures.length && JSON.stringify(this.figures) !== JSON.stringify(before) && documents.front?.kind !== 'script') output.show('figs');
  }
}
export const scripts = new ScriptEngine();
