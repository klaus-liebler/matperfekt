// Lernpanel rechts neben dem Dokument: Kursübersicht, Lektionen, Text, Aufgaben mit Prüfen / Hinweis / Lösung.
import { LitElement, html, nothing } from 'lit';
import { customElement } from 'lit/decorators.js';
import { unsafeHTML } from 'lit/directives/unsafe-html.js';
import { guarded } from '../project/editors';
import type { Course, Solution, Task } from './course';
import { learn } from './learn';
import { inline, markdown } from './markdown';
import { progress } from './progress';
import { highlightCs, prepareCs } from '../editor/highlight';
import './learn.css';

const bar = (share: number, label: string) => html`<span class="lp-bar" role="progressbar" aria-label=${label} aria-valuenow=${Math.round(100 * share)}><span style="width: ${100 * share}%"></span></span>`;

const esc = (s: string) => s.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);

/** C#-Codeblöcke wie im Editor eingefärbt; lädt Monaco dafür einmal nach und zeichnet dann neu */
let colorWanted = false;
function csCode(panel: LitElement) {
  return (src: string, lang = 'cs') => {
    if (!/^(cs|csharp|c#)$/i.test(lang)) return undefined;
    if (!colorWanted) { colorWanted = true; void prepareCs().then(() => panel.requestUpdate(), () => {}); }
    return highlightCs(src);
  };
}

/** Lösung als HTML; das Skript eingefärbt */
function solutionHtml(s: Solution, code: (src: string) => string | undefined) {
  const parts: string[] = [];
  if (s.command) parts.push(esc(s.command.split('\n').map(l => `>> ${l}`).join('\n')));
  if (s.script) parts.push(code(s.script) ?? esc(s.script));
  if (s.model) parts.push(esc(s.model.blocks.map(b => `${b.id}: ${b.type}${Object.keys(b.params ?? {}).length ? ` (${Object.entries(b.params).map(([k, v]) => `${k} = ${JSON.stringify(v)}`).join(', ')})` : ''}`).join('\n')
    + '\n' + s.model.lines.map(l => `${l.from.block} → ${l.to.block}${l.to.port ? ` (Eingang ${l.to.port + 1})` : ''}`).join('\n')));
  return parts.join('\n\n');
}

@customElement('learn-panel')
export class LearnPanel extends LitElement {
  protected createRenderRoot() { return this; }
  connectedCallback() {
    super.connectedCallback();
    learn.subscribe(() => this.requestUpdate());
    progress.subscribe(() => this.requestUpdate());
  }

  private renderOverview() {
    return html`<h3>Kurse</h3>
      <p class="hint">Lernen am echten Werkzeug: Die Aufgaben löst du im Editor, im Command Window und im Modelleditor. „Prüfen“ sieht nach, ob es stimmt.</p>
      ${learn.courses.map(c => html`<section class="lp-course" data-course=${c.id}>
        <header><b>${c.title}</b>${c.source !== 'app' ? html` <span class="hint">(${c.source})</span>` : nothing}</header>
        <p>${c.description}</p>
        <div class="lp-row">${bar(progress.share(c), `Fortschritt ${c.title}`)}<span class="hint">${Math.round(100 * progress.share(c))} %</span>
          <button @click=${() => learn.pick(c)}>${progress.share(c) ? 'Fortsetzen' : 'Ansehen'}</button></div>
      </section>`)}
      ${learn.errors.map(e => html`<p class="lp-error">${e}</p>`)}
      <p class="hint">Eigene Kurse: Ordner <code>kurse/&lt;name&gt;/kurs.json</code> im Projekt, Aufbau siehe Dokumentation.</p>`;
  }

  private renderCourse(c: Course) {
    return html`<nav class="lp-nav"><button class="lp-link" @click=${() => learn.overview()}>Alle Kurse</button></nav>
      <h3>${c.title}</h3><p>${c.description}</p>
      <ol class="lp-lessons">${c.lessons.map(l => html`<li class=${progress.lessonDone(c, l) ? 'done' : ''}>
        <button class="lp-link" data-lesson=${l.id} @click=${() => void guarded('Lektion beginnen', () => learn.begin(c, l))}>${l.title}</button>
        ${progress.lessonDone(c, l) ? html`<span aria-label="erledigt">✓</span>` : nothing}</li>`)}</ol>
      <button class="lp-main" @click=${() => void guarded('Lektion beginnen', () => learn.begin(c))}>${progress.share(c) ? 'Weiter, wo ich war' : 'Kurs beginnen'}</button>
      ${progress.share(c) ? html`<button @click=${() => progress.reset(c.id)}>Fortschritt zurücksetzen</button>` : nothing}`;
  }

  private renderTask(t: Task, i: number) {
    const c = learn.course!, l = learn.lesson!, s = learn.task(t), solved = progress.solved(c.id, l.id, t.id);
    return html`<section class="lp-task ${solved ? 'solved' : ''}" data-task=${t.id}>
      <header><b>Aufgabe ${i + 1}</b>${t.optional ? html` <span class="hint">(freiwillig)</span>` : nothing}${solved ? html` <span class="lp-ok">✓ gelöst</span>` : nothing}</header>
      <div class="lp-md">${unsafeHTML(markdown(t.text, csCode(this)))}</div>
      <div class="lp-row">
        <button class="lp-check" ?disabled=${s.busy} @click=${() => void learn.check(t)}>${s.busy ? 'Prüfe …' : 'Prüfen'}</button>
        ${t.hint ? html`<button aria-pressed=${!!s.hint} @click=${() => learn.toggle(t, 'hint')}>Hinweis</button>` : nothing}
        ${t.solution ? html`<button aria-pressed=${!!s.solution} @click=${() => learn.toggle(t, 'solution')}>Lösung zeigen</button>` : nothing}
      </div>
      ${s.results ? html`<ul class="lp-results">${s.results.map(r => html`<li class=${r.ok ? 'ok' : 'fail'}>${r.ok ? '✓' : '✗'} ${r.text}</li>`)}</ul>` : nothing}
      ${s.hint && t.hint ? html`<div class="lp-hint lp-md">${unsafeHTML(markdown(t.hint, csCode(this)))}</div>` : nothing}
      ${s.solution && t.solution ? html`<div class="lp-solution"><pre>${unsafeHTML(solutionHtml(t.solution, csCode(this)))}</pre>
        <button @click=${() => void guarded('Lösung übernehmen', () => learn.apply(t))}>Lösung übernehmen und ausführen</button></div>` : nothing}
    </section>`;
  }

  private renderLesson() {
    const c = learn.course!, l = learn.lesson!, i = c.lessons.indexOf(l), req = learn.required(l);
    const share = req.length ? req.filter(t => progress.solved(c.id, l.id, t.id)).length / req.length : 1;
    return html`<nav class="lp-nav"><button class="lp-link" @click=${() => learn.overview()}>Alle Kurse</button> › <button class="lp-link" @click=${() => learn.pick(c)}>${c.title}</button></nav>
      <h3>${i + 1}. ${l.title}</h3>
      <div class="lp-row">${bar(share, 'Fortschritt der Lektion')}<span class="hint">Lektion ${i + 1} von ${c.lessons.length}</span></div>
      ${l.start ? html`<p class="hint">Arbeitsdatei: <button class="lp-link" @click=${() => void guarded('Datei öffnen', () => learn.openStart())}>${learn.startPath()}</button></p>` : nothing}
      <div class="lp-md">${unsafeHTML(markdown(l.text, csCode(this)))}</div>
      ${l.tasks.map((t, k) => this.renderTask(t, k))}
      ${learn.lessonDone ? html`<div class="lp-done"><b>Geschafft!</b> ${unsafeHTML(inline(i + 1 < c.lessons.length ? `Weiter mit „${c.lessons[i + 1].title}“.` : 'Das war die letzte Lektion des Kurses.'))}
        <button class="lp-main" @click=${() => void guarded('Lektion beginnen', async () => learn.next())}>${i + 1 < c.lessons.length ? 'Nächste Lektion' : 'Zur Kursübersicht'}</button></div>` : nothing}`;
  }

  render() {
    this.hidden = !learn.open;
    return html`<div class="lp-head"><b>Lernen</b><button title="Lernpanel schließen" aria-label="Lernpanel schließen" @click=${() => learn.show(false)}>✕</button></div>
      <div class="lp-body">${learn.lesson ? this.renderLesson() : learn.course ? this.renderCourse(learn.course) : this.renderOverview()}</div>`;
  }
}
