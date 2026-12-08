// Tutorial-Ansicht wie das Regelungstechnik-Labor: links die Kapitel und Versuche, daneben die Erklärspalte,
// rechts der Experimentierbereich (Flächen, Diagramme, Linienschreiber, Messwerte, Bedienelemente).
// Ohne Ribbon und Projekt: läuft allein, z. B. mit ?openAndShow=tutorials/regelungstechnik.json (main.ts).
import './tutorial.css';
import { ExperimentArea, indices } from '../experiment/area';
import { Experiment } from './experiment';
import { allExperiments, pageHtml, type Tutorial, type TutorialExperiment } from './tutorial';
import { appUrl, storeHandover, type Conserved } from './handover';

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
export { indices };
const neu = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', html = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (html) e.innerHTML = html; return e; };

export class TutorialApp {
  readonly el = neu('div', 'tut');
  private nav = neu('nav', 'tut-nav');
  private page = neu('main', 'tut-page');
  private text = neu('section', 'tut-text');
  private stage = neu('section', 'tut-stage');
  private message = neu('div', 'tut-message');
  private exp = new Experiment();
  private area = new ExperimentArea(this.exp, { figures: true });
  private current?: TutorialExperiment;

  constructor(readonly tutorial: Tutorial) {
    const list = allExperiments(tutorial);
    this.nav.innerHTML = `<header><button type="button" class="tut-menu" aria-expanded="false">Inhalt</button><strong>${esc(tutorial.title)}</strong></header>
      <ol class="tut-toc">${tutorial.chapters.map(c => `<li><details name="kapitel"><summary>${esc(c.title)}</summary><ul>${
        c.experiments.map(x => `<li><a href="#${x.id}">${esc(x.title)}</a></li>`).join('')}</ul></details></li>`).join('')}</ol>
      <footer><button type="button" data-go="-1">Zurück</button><button type="button" data-go="1">Weiter</button>
      <button type="button" class="tut-only" aria-pressed="false">Nur Versuch</button>
      <button type="button" class="tut-handover" title="Versuch anhalten, seine Variablen und sein Skript in MatPerfekt öffnen">Workspace konservieren und zurück zu MatPerfekt</button></footer>`;
    const menu = this.nav.querySelector('.tut-menu')!;
    menu.addEventListener('click', () => this.fold(!this.nav.classList.contains('open')));
    this.nav.querySelectorAll<HTMLButtonElement>('[data-go]').forEach(b => b.addEventListener('click', () => {
      const i = list.findIndex(x => x.id === this.current?.id) + Number(b.dataset.go);
      if (list[i]) location.hash = list[i].id;
    }));
    const only = this.nav.querySelector('.tut-only')!;
    only.addEventListener('click', () => only.setAttribute('aria-pressed', String(this.el.classList.toggle('tut-no-text'))));
    const handover = this.nav.querySelector<HTMLButtonElement>('.tut-handover')!;
    handover.addEventListener('click', () => { handover.disabled = true; void this.handOver().finally(() => { handover.disabled = false; }); });
    this.stage.append(this.message, this.area.el);
    this.page.append(this.text, this.stage);
    this.el.append(this.nav, this.page);
    this.exp.subscribe(() => this.sync());
    this.exp.onOpen = id => { if (allExperiments(this.tutorial).some(x => x.id === id)) location.hash = id; };
    window.addEventListener('hashchange', () => this.show());
    document.addEventListener('visibilitychange', () => (document.hidden ? this.stop() : this.loop()));
  }

  private fold(open: boolean) { this.nav.classList.toggle('open', open); this.nav.querySelector('.tut-menu')!.setAttribute('aria-expanded', String(open)); }

  /** Zeigt den Versuch aus dem Hash (#boot), sonst den ersten */
  show() {
    const list = allExperiments(this.tutorial), x = list.find(e => e.id === decodeURIComponent(location.hash.slice(1))) ?? list[0];
    if (x === this.current) return;
    this.current = x;
    document.title = `${x.title} – ${this.tutorial.title}`;
    this.text.innerHTML = `<h1>${esc(x.title)}</h1>${pageHtml(x)}`;
    for (const a of this.nav.querySelectorAll('a')) {
      const here = a.hash === `#${x.id}`;
      if (here) { a.setAttribute('aria-current', 'page'); a.closest('details')!.open = true; a.scrollIntoView({ block: 'nearest' }); }
      else a.removeAttribute('aria-current');
    }
    const i = list.indexOf(x);
    this.nav.querySelectorAll<HTMLButtonElement>('[data-go]').forEach(b => { b.disabled = !list[i + Number(b.dataset.go)]; });
    this.fold(false);
    this.area.clear();
    this.exp.start(x.script, this.tutorial.api && x.compiled ? { api: this.tutorial.api, image: x.compiled } : undefined);
    this.loop();
  }

  /**
   * Workspace konservieren und zurück zu MatPerfekt: Live anhalten, Variablen über sessionStorage an die App im selben Tab
   * geben (handover.ts). Läuft der Versuch nicht (Fehler, startet noch), geht wenigstens das Skript mit.
   */
  async handOver() {
    const x = this.current;
    if (!x) return;
    this.exp.halt();
    let workspace: Conserved = { vars: [], skipped: [] };
    try { workspace = JSON.parse(await this.exp.conserve()) as Conserved; } catch (e) { console.info('Workspace nicht übertragbar:', (e as Error).message); }
    storeHandover({ id: x.id, title: x.title, script: x.script, workspace });
    location.href = appUrl();
  }

  /** Meldung über dem Versuchsbereich (Laden, Fehler); den Bereich selbst hält ExperimentArea aktuell */
  private sync() {
    const e = this.exp;
    const msg = e.error ? `<strong>Fehler im Versuch:</strong> ${esc(e.error)}` : e.loading ? `${esc(e.loading.label)}${e.loading.progress ? ` (${esc(e.loading.progress)})` : ''}` : e.running ? esc(e.status || 'Versuch wird vorbereitet …') : '';
    this.message.innerHTML = msg;
    this.message.className = `tut-message${e.error ? ' error' : ''}`;
    this.message.hidden = !msg;
  }

  private loop() { if (!document.hidden) this.area.loop(); }

  private stop() { this.area.stop(); }

  /** Für Tests: Zustand des laufenden Versuchs */
  get experiment() { return this.exp; }
}
