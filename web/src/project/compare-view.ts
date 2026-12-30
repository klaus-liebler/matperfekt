// Vergleich bei Änderungen von außen (watch.ts, external-bar.ts) im ganzen Arbeitsbereich (Klaus, 30.12.2026): links die
// Datei, rechts die eigene Fassung, die zugleich das Ergebnis ist. Hervorhebung und angeglichene Zeilen macht Monaco.
// Zwischen den Hälften stehen je Unterschied drei Knöpfe:
//   →  von links übernehmen   ←  von rechts übernehmen   ⇄  beides übernehmen (erst links, dann rechts) und rechts anpassen
// Übernommenes ist auf beiden Seiten gleich und damit kein Unterschied mehr. Die linke Seite ist nur eine Arbeitskopie: Auf
// der Platte ändert sich erst beim Speichern etwas. „Ergebnis übernehmen“ legt die rechte Seite in den Tab.
// Der Vergleich gehört zum Tab: anderer Tab, und er wartet mit seinem Stand.
import { LitElement, html, nothing } from 'lit';
import { customElement, query, state } from 'lit/decorators.js';
import type { WorkspaceApp } from '@klaus-liebler/ui-shell/shell/workspace-app.ts';
import { setAppStatus } from '@klaus-liebler/ui-shell/shell/status-bar.ts';
import { setAppRibbon } from '@klaus-liebler/ui-shell/shell/ribbon.ts';
import { loadMonaco, type Monaco } from '../editor/monaco';
import { takeChange, type Take } from './compare-text';
import { documents, replaceModelText, type Doc } from './documents';
import { guarded } from './editors';
import { fileName } from './files';
import { project } from './project';
import { watcher, type Conflict } from './watch';

const LANG: Record<string, string> = { model: 'json', schematic: 'json', plotstyle: 'json', can: 'json', script: 'csharp', blocks: 'csharp', circuit: 'spice', paper: 'latex' };
const TAKE: { take: Take; sign: string; label: string; title: string }[] = [
  { take: 'left', sign: '→', label: 'Von links übernehmen', title: 'Von links übernehmen: die Fassung aus der Datei' },
  { take: 'right', sign: '←', label: 'Von rechts übernehmen', title: 'Von rechts übernehmen: deine Fassung bleibt' },
  { take: 'both', sign: '⇄', label: 'Beides übernehmen und anpassen', title: 'Beides übernehmen (erst links, dann rechts) und rechts anpassen' },
];
/** Platz für die drei Knöpfe links neben den Zeilennummern der rechten Seite, in Ziffernbreiten */
const GUTTER_CHARS = 15;

type TextModel = Monaco.editor.ITextModel;
/** Schritt für „Rückgängig“: eine Übernahme (betroffene Seiten) oder Tippen rechts bis zurück zur Version before */
type Step = { models: TextModel[] } | { before: number };
interface Session { path: string; doc: Doc; left: TextModel; right: TextModel; disk: string; steps: Step[]; view: Monaco.editor.IDiffEditorViewState | null; note?: string; started?: boolean }

@customElement('compare-view')
export class CompareView extends LitElement implements WorkspaceApp {
  @query('.cv-host') private host!: HTMLElement;
  @state() private tick = 0;
  @state() private changes: Monaco.editor.ILineChange[] = [];
  /** Gewählter Unterschied */
  @state() private at = 0;
  /** Monaco hat für den gezeigten Stand gerechnet */
  @state() private ready = false;
  private sessions = new Map<string, Session>();
  private shown?: Session;
  private monaco?: typeof Monaco;
  private diff?: Monaco.editor.IStandaloneDiffEditor;
  /** Eigene Änderung an den Texten: kein Tippen */
  private own = false;
  private frame = 0;

  protected createRenderRoot() { return this; }

  connectedCallback() {
    super.connectedCallback();
    setAppRibbon(this, []); // keine eigenen Reiter; ohne Eintrag liefert appRibbonOf jedes Mal eine neue Liste, und studio-app zeichnet endlos
    watcher.on(e => {
      if (e.type === 'conflict') this.diskChanged();
      if (e.type === 'resolved') this.drop();
    });
    project.subscribe(() => this.drop());
  }
  onShow() { this.showSession(); }
  onHide() { this.keepView(); }

  /** Läuft im vorderen Tab ein Vergleich? */
  get active() { return !!this.current; }
  comparing(path: string) { return this.current?.path === path; }
  private get current(): Session | undefined {
    for (const s of this.sessions.values()) if (s.doc === documents.front) return s;
    return undefined;
  }

  /** Vergleich öffnen (Knopf „Vergleichen“ der Leiste) oder den laufenden wieder zeigen */
  async open(c: Conflict) {
    this.monaco = await loadMonaco();
    if (watcher.conflicts.get(c.path)?.doc !== c.doc) return; // inzwischen gelöst
    if (!this.sessions.has(c.path)) {
      for (const s of [...this.sessions.values()]) if (s.doc === c.doc) this.end(s); // Paper: Text oder Literatur, eines zur Zeit
      const lang = c.side ? 'bibtex' : LANG[c.doc.kind] ?? 'plaintext', make = (t: string) => this.monaco!.editor.createModel(t, lang);
      const s: Session = { path: c.path, doc: c.doc, left: make(c.disk), right: make(c.mine()), disk: c.disk, steps: [], view: null };
      let version = s.right.getAlternativeVersionId();
      s.right.onDidChangeContent(() => {
        const last = s.steps.at(-1);
        if (!this.own && !(last && 'before' in last)) s.steps.push({ before: version });
        version = s.right.getAlternativeVersionId();
        this.tick++;
      });
      this.sessions.set(c.path, s);
    }
    documents.activate(c.doc);
    project.changed();
  }

  private showSession() {
    const s = this.current, monaco = this.monaco;
    if (!s || !monaco || !this.host) return;
    if (!this.diff) this.create(monaco);
    if (this.shown === s) return;
    this.keepView();
    this.shown = s;
    this.changes = [];
    this.at = 0;
    this.ready = false;
    this.diff!.setModel({ original: s.left, modified: s.right });
    if (s.view) this.diff!.restoreViewState(s.view);
    this.tick++;
  }

  private keepView() { if (this.shown && this.diff) this.shown.view = this.diff.saveViewState(); }

  private create(monaco: typeof Monaco) {
    const d = this.diff = monaco.editor.createDiffEditor(this.host, {
      originalEditable: false, automaticLayout: true, renderSideBySide: true, useInlineViewWhenSpaceIsLimited: false,
      ignoreTrimWhitespace: false, renderMarginRevertIcon: false, renderGutterMenu: false, minimap: { enabled: false }, fontSize: 13, scrollBeyondLastLine: false,
    });
    const right = d.getModifiedEditor(), left = d.getOriginalEditor();
    right.updateOptions({ lineNumbersMinChars: GUTTER_CHARS });
    d.onDidUpdateDiff(() => {
      this.changes = d.getLineChanges() ?? [];
      this.ready = true;
      this.at = Math.max(0, Math.min(this.at, this.changes.length - 1));
      const s = this.shown;
      if (s && !s.started) { s.started = true; if (this.changes.length) this.goto(0); }
    });
    for (const e of [left, right]) {
      e.onDidScrollChange(() => this.place());
      e.onDidLayoutChange(() => this.place());
      e.onDidChangeHiddenAreas(() => this.place());
      e.onMouseDown(ev => {
        const line = ev.target.position?.lineNumber;
        if (line) { const i = this.changeAt(line, e === left); if (i >= 0) this.at = i; }
      });
    }
    // Strg+Z nimmt auch Übernahmen zurück, die nur die linke Seite geändert haben
    this.host.addEventListener('keydown', e => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'z') return;
      e.preventDefault();
      e.stopPropagation();
      this.undo();
    }, true);
  }

  private changeAt(line: number, left: boolean) {
    return this.changes.findIndex(c => (left ? line >= c.originalStartLineNumber && line <= c.originalEndLineNumber : line >= c.modifiedStartLineNumber && line <= c.modifiedEndLineNumber));
  }

  /** Oberkante des Unterschieds im sichtbaren Bereich; gemessen auf einer Seite, die dort Zeilen hat (die Seiten sind angeglichen) */
  private topOf(c: Monaco.editor.ILineChange) {
    const right = c.modifiedEndLineNumber > 0, e = right ? this.diff!.getModifiedEditor() : this.diff!.getOriginalEditor();
    return e.getTopForLineNumber(right ? c.modifiedStartLineNumber : c.originalStartLineNumber) - e.getScrollTop();
  }

  /** Knöpfe neben ihre Unterschiede setzen (Bildlauf, Größe, neue Rechnung) */
  private place() {
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => {
      const layer = this.querySelector<HTMLElement>('.cv-arrows');
      if (!layer || !this.diff || this.hidden) return;
      const e = this.diff.getModifiedEditor();
      layer.style.left = `${e.getContainerDomNode().getBoundingClientRect().left - this.host.getBoundingClientRect().left}px`;
      for (const el of layer.querySelectorAll<HTMLElement>('.cv-take')) {
        const c = this.changes[Number(el.dataset.i)];
        if (c) el.style.top = `${this.topOf(c)}px`;
      }
    });
  }
  protected updated() { this.place(); }

  goto(i: number) {
    const c = this.changes[i];
    if (!c || !this.diff) return;
    this.at = i;
    const e = this.diff.getModifiedEditor();
    e.revealLineInCenterIfOutsideViewport(Math.max(1, c.modifiedStartLineNumber));
    e.setPosition({ lineNumber: Math.max(1, c.modifiedStartLineNumber), column: 1 });
  }

  /** Neue Texte setzen; liefert die Modelle, die sich dabei geändert haben */
  private write(pairs: [TextModel, string[]][]): TextModel[] {
    const before = pairs.map(([m]) => m.getVersionId());
    this.own = true;
    try { for (const [m, lines] of pairs) replaceModelText(m, lines.join(m.getEOL())); } finally { this.own = false; }
    return pairs.map(([m]) => m).filter((m, i) => m.getVersionId() !== before[i]);
  }

  take(i: number, take: Take) {
    const s = this.shown, c = this.changes[i];
    if (!s || !c || !this.ready) return;
    const r = takeChange(s.left.getLinesContent(), s.right.getLinesContent(), c, take);
    const models = this.write([[s.left, r.left], [s.right, r.right]]);
    if (!models.length) return;
    this.ready = false; // Zeilennummern gelten erst nach der neuen Rechnung wieder
    s.steps.push({ models });
    this.at = i; // der nächste rückt nach
    const e = this.diff!.getModifiedEditor();
    if (take === 'both') {
      // zum Anpassen: Übernommenes markieren, Schreibmarke rechts
      e.setSelection({ startLineNumber: r.at + 1, startColumn: 1, endLineNumber: Math.max(r.at + 1, r.at + r.n), endColumn: s.right.getLineMaxColumn(Math.max(r.at + 1, r.at + r.n)) });
      e.revealLineInCenterIfOutsideViewport(r.at + 1);
      e.focus();
    }
    this.tick++;
  }

  undo() {
    const s = this.shown, step = s?.steps.at(-1);
    if (!s || !step) return;
    this.own = true;
    try {
      if ('models' in step) { for (const m of step.models) void m.undo(); s.steps.pop(); }
      else { void s.right.undo(); if (s.right.getAlternativeVersionId() <= step.before) s.steps.pop(); }
    } finally { this.own = false; }
    this.tick++;
  }

  /** Rechte Seite in den Tab übernehmen; false: ging nicht (z. B. Modell mit kaputtem JSON), der Vergleich bleibt offen */
  async apply(): Promise<boolean> {
    const s = this.current;
    if (!s) return true;
    let ok = false;
    await guarded('Ergebnis übernehmen', async () => { watcher.merge(s.path, s.right.getValue()); ok = true; });
    return ok;
  }

  private close() { const s = this.current; if (s) { this.end(s); project.changed(); } }

  private end(s: Session) {
    this.sessions.delete(s.path);
    if (this.shown === s) { this.shown = undefined; this.diff?.setModel(null); this.changes = []; }
    s.left.dispose();
    s.right.dispose();
    this.tick++;
  }
  /** Gelöste Konflikte und geschlossene Tabs */
  private drop() {
    for (const s of [...this.sessions.values()]) if (watcher.conflicts.get(s.path)?.doc !== s.doc || !documents.list.includes(s.doc)) this.end(s);
  }

  /** Datei während des Vergleichs erneut geändert: links der neue Stand, die rechte Seite bleibt */
  private diskChanged() {
    for (const s of this.sessions.values()) {
      const c = watcher.conflicts.get(s.path);
      if (!c || c.disk === s.disk) continue;
      s.disk = c.disk;
      s.steps = [];
      s.note = 'Die Datei wurde erneut geändert: Links steht der neue Stand, deine rechte Seite ist unverändert.';
      if (this.write([[s.left, c.disk.split(/\r\n|\r|\n/)]]).length && s === this.shown) this.ready = false;
      this.tick++;
    }
  }

  render() {
    void this.tick;
    const s = this.current, n = this.changes.length, i = this.at;
    setAppStatus(this, { text: 'Vergleich: Die rechte Seite ist das Ergebnis', kind: 'idle' });
    return html`<div class="cv-bar" role="toolbar" aria-label="Vergleich">
        <b>${s ? fileName(s.path) : ''}</b>
        <span class="cv-count" role="status">${!this.ready ? 'wird verglichen …' : n ? `Unterschied ${i + 1} von ${n}` : 'Keine Unterschiede mehr'}</span>
        <button title="Voriger Unterschied" aria-label="Voriger Unterschied" ?disabled=${i <= 0} @click=${() => this.goto(i - 1)}>↑</button>
        <button title="Nächster Unterschied" aria-label="Nächster Unterschied" ?disabled=${i >= n - 1} @click=${() => this.goto(i + 1)}>↓</button>
        ${TAKE.map(t => html`<button data-take=${t.take} title=${t.title} ?disabled=${!n || !this.ready} @click=${() => this.take(i, t.take)}>${t.sign} ${t.label}</button>`)}
        <button data-a="undo" title="Letzte Übernahme oder Eingabe zurücknehmen (Strg+Z)" ?disabled=${!s?.steps.length} @click=${() => this.undo()}>Rückgängig</button>
        <span class="cv-gap"></span>
        <button data-a="close" title="Vergleich verlassen, nichts übernehmen; die Leiste unten rechts bleibt" @click=${() => this.close()}>Abbrechen</button>
        <button data-a="apply" class="cv-primary" title="Die rechte Seite in den Tab übernehmen; gespeichert wird mit Strg+S" @click=${() => void this.apply()}>Ergebnis übernehmen</button>
      </div>
      ${s?.note ? html`<div class="cv-note" role="status">${s.note}</div>` : nothing}
      <div class="cv-heads"><span>Links: Datei, außerhalb geändert</span><span>Rechts: deine Fassung und Ergebnis, hier kannst du auch tippen</span></div>
      <div class="cv-main"><div class="cv-host"></div>
        <div class="cv-arrows">${this.changes.map((_, k) => html`<div class="cv-take ${k === i ? 'on' : ''}" data-i=${k}>
          ${TAKE.map(t => html`<button data-take=${t.take} title=${t.title} aria-label=${`${t.label} (Unterschied ${k + 1})`} ?disabled=${!this.ready} @click=${() => this.take(k, t.take)}>${t.sign}</button>`)}</div>`)}</div>
      </div>`;
  }
}
