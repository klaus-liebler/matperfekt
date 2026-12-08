// Ein laufender Versuch eines Tutorials: C#-Skript im eigenen Skript-Worker. Zustand und Austausch mit Ui.cs stehen in
// experiment/session.ts (gemeinsam mit dem Skript-Editor), die Darstellung in experiment/area.ts.
import type { FromWorker, ToWorker } from '../script/worker';
import type { CompiledScript, LoadState } from '../csharp/dotnet';
import { ExperimentSession } from '../experiment/session';

export type { ControlState, StripState, Readout, Item } from '../experiment/session';

export class Experiment extends ExperimentSession {
  status = '';
  loading: LoadState = null;
  /** Das Skript läuft gerade an (vor Interact/Live); Bedienung wartet bis danach */
  running = false;
  private worker?: Worker;
  private ids = 0;
  /** Anfrage des vorigen Versuchs, die beim Wechsel noch unterwegs war: ihre Meldungen gehören nicht zum neuen Versuch */
  private stale = 0;
  private generation = 0;

  constructor() {
    super(json => {
      if (this.running || !this.worker) return false;
      this.worker.postMessage({ type: 'dispatch', id: ++this.ids, json } satisfies ToWorker);
      return true;
    });
  }

  private getWorker() {
    if (!this.worker) {
      this.worker = new Worker(new URL('../script/worker.ts', import.meta.url), { type: 'module', name: 'MatPerfekt-Tutorial' });
      this.worker.addEventListener('message', (e: MessageEvent<FromWorker>) => this.receive(e.data));
    }
    return this.worker;
  }

  /** Beginnt einen Versuch: alles Bisherige vergessen, Skript übersetzen und ausführen */
  start(source: string, compiled?: CompiledScript) {
    const gen = ++this.generation;
    // Der Worker arbeitet der Reihe nach: erst die laufende Anfrage (Takt des alten Versuchs), dann der neue Lauf
    this.stale = this.inFlight ? this.ids : 0;
    this.running = true;
    this.status = 'Versuch wird vorbereitet …';
    this.reset();
    this.getWorker().postMessage({ type: 'run', mode: 'script', source, base: document.baseURI, current: { stopTime: 10, step: 0.01, blocks: [], lines: [] }, csharp: '', figures: [], compiled } satisfies ToWorker);
    return gen;
  }

  private receive(m: FromWorker) {
    if (this.stale) {
      if (m.type === 'dispatched' && m.id === this.stale) this.stale = 0;
      if (m.type === 'dispatched' || m.type === 'ui' || m.type === 'show' || m.type === 'print' || m.type === 'figures') return;
    }
    switch (m.type) {
      case 'loading': this.loading = m.state; this.changed(); break;
      case 'progress': this.status = m.text; this.changed(); break;
      case 'print': if (m.kind === 'error') { this.error = m.text; this.changed(); } else console.info(m.text); break;
      case 'ui': this.apply(m.updates); break;
      case 'figures': this.setFigures(m.figures); this.changed(); break;
      case 'show': this.showModel(m.model); break;
      case 'done': {
        this.running = false;
        this.status = '';
        if (!m.result.success) {
          const d = m.result.diagnostics.find(x => x.severity === 'error');
          this.error = m.result.error ?? (d ? `Zeile ${d.line}: ${d.message}` : 'Das Skript des Versuchs ließ sich nicht ausführen');
        }
        this.setFigures(m.figures);
        this.changed();
        this.flush();
        break;
      }
      case 'failed': this.running = false; this.error = m.message; this.changed(); break;
      case 'dispatched': this.answered(m.error, m.figures); break;
    }
  }

  /** Variablen des laufenden Versuchs als JSON (Workspace übergeben, tutorial/handover.ts) */
  conserve(): Promise<string> {
    const worker = this.worker;
    if (!worker || this.running) return Promise.reject(new Error(this.running ? 'Der Versuch startet noch' : 'Es läuft kein Versuch'));
    const id = ++this.ids;
    return new Promise((resolve, reject) => {
      const answer = (e: MessageEvent<FromWorker>) => {
        const m = e.data;
        if (m.type !== 'conserved' || m.id !== id) return;
        worker.removeEventListener('message', answer);
        if (m.json !== undefined) resolve(m.json); else reject(new Error(m.error ?? 'Keine Antwort'));
      };
      worker.addEventListener('message', answer);
      worker.postMessage({ type: 'conserve', id } satisfies ToWorker);
    });
  }

  /** Bricht alles ab (Worker beenden), z. B. bei einem hängenden Skript */
  terminate() { this.worker?.terminate(); this.worker = undefined; this.running = false; this.inFlight = false; this.stale = 0; }
}
