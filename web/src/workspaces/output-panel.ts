// Bereich unter den Dokumenten: Command Window mit Variablen, Diagramme, Meldungen von Compiler, Simulation und Hardware.
import { LitElement, html, nothing } from 'lit';
import { customElement, query, state } from 'lit/decorators.js';
import type { Assist } from '../csharp/dotnet';
import type { Variable } from '../script/host';
import { clearLog, logEntries, subscribeLog } from '../log';
import { scripts } from '../script/engine';
import './script-figures';
import './data-inspector';
import { runs } from '../engine/runs';
import { pickWorkspaceFile, saveWorkspaceFile } from '../script/workspace-dialogs';
import { insertIntoPaper, insKinds } from '../paper/ins-paper';

type Line = { text: string; kind: 'out' | 'error' | 'info' };
type Tab = 'out' | 'figs' | 'data' | 'time' | 'log';
const OPEN = 'matperfekt.outputOpen', HISTORY = 'matperfekt.history';

/** Was das Panel zeigt; Skripte schreiben hier hinein. */
export const output = {
  lines: [] as Line[],
  vars: [] as Variable[],
  changed: () => {},
  /** Klappt das Panel auf. */
  show: (_: Tab) => {},
  /** Beginnt die Ausgabe eines Laufs. */
  start(title: string) { output.print(title, 'info'); output.show('out'); },
  print(text: string, kind: Line['kind']) {
    output.lines.push({ text, kind });
    if (output.lines.length > 3000) output.lines.splice(0, 1000);
    output.changed();
  },
  setVars(vars: Variable[]) { output.vars = vars; output.changed(); },
  clear() { output.lines = []; output.changed(); },
  lastCommand: () => (JSON.parse(localStorage.getItem(HISTORY) ?? '[]') as string[]).at(-1) ?? '',
};

@customElement('output-panel')
export class OutputPanel extends LitElement {
  @state() private tab: Tab = 'out';
  @state() private open = localStorage.getItem(OPEN) === '1';
  /** Variable in der Detailansicht */
  @state() private detail?: Variable;
  /** Kontextmenü einer Workspace-Variablen (Rechtsklick, Menütaste, Umschalt+F10) */
  @state() private menu?: { v: Variable; x: number; y: number };
  @query('.sa-out') private outEl?: HTMLElement;
  @query('.op-cmd textarea') private input?: HTMLTextAreaElement;
  /** Vorschläge zum Wort vor der Schreibmarke */
  @state() private hints: string[] = [];
  @state() private pick = 0;
  @state() private help?: Assist;
  private timer = 0;
  private history: string[] = JSON.parse(localStorage.getItem(HISTORY) ?? '[]');
  /** Stelle im Verlauf; am Ende steht die neue Eingabe. */
  private at = this.history.length;

  protected createRenderRoot() { return this; }
  connectedCallback() {
    super.connectedCallback();
    output.changed = () => this.requestUpdate();
    output.show = tab => { this.tab = tab; this.setOpen(true); this.requestUpdate(); };
    subscribeLog(() => this.requestUpdate());
    scripts.subscribe(() => this.requestUpdate());
    runs.subscribe(() => this.requestUpdate());
  }

  private setOpen(on: boolean) { this.open = on; localStorage.setItem(OPEN, on ? '1' : '0'); }
  protected updated() {
    if (this.outEl) this.outEl.scrollTop = this.outEl.scrollHeight;
    this.querySelector('.op-hints [aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
  }

  private word() { const t = this.input!; return /[\p{L}_][\p{L}\p{N}_]*$/u.exec(t.value.slice(0, t.selectionStart))?.[0] ?? ''; }
  private insert(name: string) {
    const t = this.input!, at = t.selectionStart;
    t.setRangeText(name, at - this.word().length, at, 'end');
    this.hints = [];
  }
  /** Vervollständigt das Wort. Bei mehreren Möglichkeiten erscheint eine Liste. */
  private async complete() {
    const t = this.input!, text = t.value, at = t.selectionStart, word = this.word().toLowerCase();
    const r = await scripts.assist('complete', text, at, false);
    if (t !== this.input || t.value !== text || t.selectionStart !== at) return; // inzwischen weitergetippt
    const hits = (r?.items ?? []).filter(i => i.label.toLowerCase().startsWith(word)).sort((a, b) => a.order - b.order || a.label.localeCompare(b.label)).map(i => i.label);
    this.pick = 0;
    if (hits.length === 1) this.insert(hits[0]); else this.hints = hits.slice(0, 200);
  }
  private onInput() {
    const t = this.input!;
    t.rows = t.value.split('\n').length;
    if (this.hints.length) void this.complete();
    clearTimeout(this.timer);
    this.help = undefined;
    if (t.value.slice(0, t.selectionStart).includes('(')) this.timer = window.setTimeout(async () => {
      const text = t.value, r = await scripts.assist('signature', text, t.selectionStart, false);
      if (t.value === text && r?.signatures?.length) this.help = r;
    }, 150);
  }
  private renderHints() {
    const s = this.help?.signatures?.[this.help.active], p = s?.parameters[this.help!.parameter];
    return html`${this.hints.length ? html`<ul class="op-hints" role="listbox">${this.hints.map((h, i) => html`<li role="option" aria-selected=${i === this.pick}
      @mousedown=${(e: Event) => { e.preventDefault(); this.insert(h); }}>${h}</li>`)}</ul>` : nothing}
      ${s ? html`<div class="op-help">${p ? html`${s.label.slice(0, p[0])}<b>${s.label.slice(...p)}</b>${s.label.slice(p[1])}` : s.label}${s.doc ? html` <span class="hint">${s.doc}</span>` : nothing}</div>` : nothing}`;
  }

  private onKey(e: KeyboardEvent) {
    e.stopPropagation(); // sonst löscht die Rücktaste einen markierten Block
    const t = this.input!, set = (s: string) => { t.value = s; t.rows = s.split('\n').length; };
    if (this.hints.length && ['ArrowUp', 'ArrowDown', 'Enter', 'Tab', 'Escape'].includes(e.key)) {
      e.preventDefault();
      if (e.key === 'Escape') this.hints = [];
      else if (e.key.startsWith('Arrow')) this.pick = (this.pick + (e.key === 'ArrowDown' ? 1 : this.hints.length - 1)) % this.hints.length;
      else this.insert(this.hints[this.pick]);
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey) this.help = undefined;
    if (e.key === 'Tab' && !e.shiftKey && t.value.slice(0, t.selectionStart).trim()) { e.preventDefault(); void this.complete(); }
    else if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      const text = t.value.trim();
      if (!text || scripts.busy) return;
      set('');
      if (this.history.at(-1) !== text) this.history = [...this.history, text].slice(-200);
      this.at = this.history.length;
      localStorage.setItem(HISTORY, JSON.stringify(this.history));
      if (/^clc\s*;?$/.test(text)) output.clear(); else void scripts.command(text);
    } else if (e.key === 'ArrowUp' && !t.value.slice(0, t.selectionStart).includes('\n') || e.key === 'ArrowDown' && !t.value.slice(t.selectionEnd).includes('\n')) {
      e.preventDefault();
      this.at = Math.max(0, Math.min(this.history.length, this.at + (e.key === 'ArrowUp' ? -1 : 1)));
      set(this.history[this.at] ?? '');
    } else if (e.ctrlKey && e.key.toLowerCase() === 'l') { e.preventDefault(); output.clear(); }
    else if (e.ctrlKey && e.key.toLowerCase() === 'c' && scripts.busy && t.selectionStart === t.selectionEnd) scripts.stop();
  }

  private renderVars() {
    const open = (v: Variable) => {
      this.detail = v;
      void this.updateComplete.then(() => this.querySelector<HTMLDialogElement>('.ws-detail')?.showModal());
    };
    return html`<div class="ws"><div class="ws-files">
        <button class="ws-save" ?disabled=${!output.vars.length} title="Variablen in eine Workspace-Datei (.mpws) im Projekt speichern, wie Save(&quot;datei&quot;)" @click=${saveWorkspaceFile}>Speichern…</button>
        <button class="ws-load" title="Variablen aus einer Workspace-Datei (.mpws) oder MATLAB-Datei (.mat) laden, wie Load(&quot;datei&quot;)" @click=${pickWorkspaceFile}>Laden…</button></div><table><thead><tr><th>Name</th><th>Typ</th><th>Größe</th><th>Wert</th></tr></thead><tbody>
      ${output.vars.map(v => html`<tr tabindex="0" title="Doppelklick zeigt den ganzen Wert, Rechtsklick: Ins Paper …" data-var=${v.name} @dblclick=${() => open(v)}
        @contextmenu=${(e: MouseEvent) => { e.preventDefault(); this.menu = { v, x: e.clientX, y: e.clientY }; }}
        @keydown=${(e: KeyboardEvent) => {
          if (e.key === 'Enter') open(v);
          if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) { e.preventDefault(); const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); this.menu = { v, x: r.left + 20, y: r.bottom }; }
        }}>
        <td>${v.name}</td><td>${v.type}</td><td>${v.size}</td><td>${v.value}</td></tr>`)}
      </tbody></table>${output.vars.length ? nothing : html`<p class="hint">Hier stehen die Variablen aus Befehlen und Skripten.</p>`}${this.renderMenu(open)}</div>`;
  }

  private renderMenu(open: (v: Variable) => void) {
    const m = this.menu;
    if (!m) return nothing;
    const close = () => { this.menu = undefined; };
    const item = (label: string, title: string, run: () => void, disabled = false) => html`<button role="menuitem" title=${title} ?disabled=${disabled} @click=${() => { close(); run(); }}>${label}</button>`;
    void this.updateComplete.then(() => this.querySelector<HTMLElement>('.ws-menu button:not([disabled])')?.focus());
    return html`<div class="ws-menu-back" @click=${close} @contextmenu=${(e: Event) => { e.preventDefault(); close(); }}></div>
      <div class="ws-menu" role="menu" style="left:${m.x}px;top:${m.y}px" @keydown=${(e: KeyboardEvent) => { if (e.key === 'Escape') close(); }}>
        ${item('Ins Paper …', 'Als Wert (\\Name{}), Formel oder Tabelle ins offene LaTeX-Paper: läuft als Paper.Value/Paper.Table im Command Window', () => void insertIntoPaper(m.v), !insKinds(m.v).length)}
        ${item('Wert anzeigen', 'Den ganzen Wert zeigen (wie Doppelklick)', () => open(m.v))}
      </div>`;
  }

  private renderDetail() {
    const v = this.detail;
    if (!v) return nothing;
    return html`<dialog class="ws-detail" @close=${() => (this.detail = undefined)} @click=${(e: Event) => { if (e.target === e.currentTarget) (e.target as HTMLDialogElement).close(); }}>
      <div><header><b>${v.name}</b> <span class="hint">${v.type}, ${v.size}</span><button @click=${() => this.querySelector<HTMLDialogElement>('.ws-detail')!.close()}>Schließen</button></header>
      ${v.truncated ? html`<p class="hint">Sehr groß: nur der Anfang wird gezeigt.</p>` : nothing}
      <div class="ws-body">${v.cells ? html`<table><thead><tr><th></th>${(v.head ?? v.cells[0]?.map((_, j) => String(j)) ?? []).map(h => html`<th>${h}</th>`)}</tr></thead>
        <tbody>${v.cells.map((r, i) => html`<tr><th>${i}</th>${r.map(c => html`<td>${c}</td>`)}</tr>`)}</tbody></table>` : html`<pre>${v.text}</pre>`}</div></div></dialog>`;
  }

  private renderOut() {
    return html`<div class="op-body op-out"><div class="op-cmd" @click=${(e: Event) => { if (!getSelection()?.toString() && e.target !== this.input) this.input?.focus(); }}>
      <pre class="sa-out">${output.lines.length ? output.lines.map(l => html`<div class=${l.kind}>${l.text}</div>`) : html`<div class="info">Befehle in C#, zum Beispiel x = 3, v = [1, 2, 3] oder A = [[1, 2], [3, 4]]. Ohne Semikolon erscheint das Ergebnis.</div>`}</pre>
      <label><span>${scripts.busy ? '…' : '>>'}</span><textarea rows="1" spellcheck="false" autocomplete="off" aria-label="Befehl" title="Enter führt aus, Tab vervollständigt, Umschalt+Enter neue Zeile, ↑/↓ Verlauf, Strg+L leert"
        @keydown=${(e: KeyboardEvent) => this.onKey(e)} @input=${() => this.onInput()} @blur=${() => (this.hints = [])}></textarea></label>${this.renderHints()}</div>
      ${this.renderVars()}</div>`;
  }

  private renderProfile() {
    const total = scripts.profile.reduce((s, p) => s + p.ms, 0);
    return html`<div class="op-body"><table class="log-table op-time"><thead><tr><th>Zeile</th><th>Durchläufe</th><th>Zeit in ms</th><th>Anteil</th><th>Code</th></tr></thead><tbody>
      ${scripts.profile.map(p => html`<tr tabindex="0" title="Zur Zeile springen" @click=${() => scripts.goto(p.line)} @keydown=${(e: KeyboardEvent) => { if (e.key === 'Enter') scripts.goto(p.line); }}>
        <td>${p.line + 1}</td><td>${p.count}</td><td>${p.ms.toFixed(2)}</td><td><meter max="1" value=${total ? p.ms / total : 0}></meter> ${(total ? 100 * p.ms / total : 0).toFixed(0)} %</td><td><code>${p.code}</code></td></tr>`)}
    </tbody></table></div>`;
  }

  private renderLog() {
    return html`<div class="op-body"><table class="log-table"><thead><tr><th>Zeit</th><th>Quelle</th><th>Meldung <button ?disabled=${!logEntries().length} @click=${clearLog}>Leeren</button></th></tr></thead><tbody>
      ${[...logEntries()].reverse().map(e => html`<tr class=${e.level}><td>${e.time.toLocaleTimeString('de-DE')}</td><td>${e.source}</td><td>${e.text}</td></tr>`)}
    </tbody></table></div>`;
  }

  render() {
    this.classList.toggle('open', this.open);
    const problems = logEntries().filter(e => e.level !== 'info').length;
    const tab = (id: Tab, label: string) => html`<button role="tab" data-tab=${id} aria-selected=${this.open && this.tab === id}
      @click=${() => { this.setOpen(!(this.open && this.tab === id)); this.tab = id; }}>${label}</button>`;
    return html`<div class="op-bar" role="tablist">
        ${tab('out', 'Command Window')}${tab('figs', scripts.figures.length ? `Diagramme (${scripts.figures.length})` : 'Diagramme')}${tab('data', runs.list.length ? `Daten-Inspektor (${runs.list.length})` : 'Daten-Inspektor')}${scripts.profile.length ? tab('time', 'Zeitprofil') : nothing}${tab('log', problems ? `Meldungen (${problems})` : 'Meldungen')}
        <button class="op-toggle" title=${this.open ? 'Einklappen' : 'Aufklappen'} @click=${() => this.setOpen(!this.open)}>${this.open ? '▾' : '▴'}</button>
      </div>
      ${!this.open ? nothing : this.tab === 'out' ? this.renderOut() : this.tab === 'figs' ? html`<div class="op-body"><script-figures class="sa-figs"></script-figures></div>` : this.tab === 'data' ? html`<div class="op-body"><data-inspector></data-inspector></div>` : this.tab === 'time' ? this.renderProfile() : this.renderLog()}${this.renderDetail()}`;
  }
}
