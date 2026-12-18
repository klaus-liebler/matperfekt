// Ansicht für Schaltpläne (*.mpsch) wie in LTspice: links das Blatt, rechts die Diagramme. „Simulieren“ (F5) macht
// aus dem Plan eine Netzliste (schematic/netlist.ts) und rechnet sie wie eine .cir im Skript-Worker über Spice(...);
// danach liegt das Ergebnis als „schaltung“ im Workspace. Mit „Sonde“ zeichnet ein Klick auf ein Netz dessen Spannung,
// auf eine Quelle oder einen Widerstand dessen Strom. Symbole nach DIN EN 60617 (schematic/symbols.ts).
import { LitElement, html, nothing } from 'lit';
import { customElement, query, state } from 'lit/decorators.js';
import { live } from 'lit/directives/live.js';
import type { WorkspaceApp } from '@klaus-liebler/ui-shell/shell/workspace-app.ts';
import { setAppStatus } from '@klaus-liebler/ui-shell/shell/status-bar.ts';
import { setAppRibbon } from '@klaus-liebler/ui-shell/shell/ribbon.ts';
import { promptDialog } from '@klaus-liebler/ui-shell/shell/dialogs.ts';
import type { SchematicDoc } from '../project/documents';
import { documents, TextDoc } from '../project/documents';
import { scripts } from '../script/engine';
import { output } from './output-panel';
import { withIcon } from './ribbon-icons';
import './script-figures';
import { circuitScript, CIRCUIT_VAR } from '../circuit/script';
import { SchematicEditor, type Ref } from '../schematic/editor';
import { netlist } from '../schematic/netlist';
import { nameProblem, SYMBOLS, symbolOf } from '../schematic/symbols';
import { editPart, pickPart, type LibSource } from './schematic-dialogs';
import { addLibFolder, adoptModel, removeLibFolder, canAddFolder, folderAccess, libContext, libFolders, scanFolder, scanProject, type FoundModel, type LibFolder } from './schematic-libs';
import { includedFiles, relPath } from '../schematic/libfiles';
import { formatModel, planModels } from '../schematic/library';
import { opValues, partLines, probeScript } from '../schematic/run';
import type { PartKind } from '../schematic/model';
import { log } from '../log';
import './schematic-app.css';

@customElement('schematic-app')
export class SchematicApp extends LitElement implements WorkspaceApp {
  @query('.sch-canvas') private svg!: SVGSVGElement;
  @state() private doc?: SchematicDoc;
  @state() private shown = false;
  @state() private hover = '';
  @state() private tick = 0;
  /** Sonden je Dokument (Signale für Plot) */
  private probes = new WeakMap<SchematicDoc, string[]>();
  /** Ergebnis passt zum Stand des Plans (sonst rechnet „Sonde“ erst neu) */
  private simulated?: string;
  editor?: SchematicEditor;

  protected createRenderRoot() { return this; }
  connectedCallback() { super.connectedCallback(); scripts.subscribe(() => this.requestUpdate()); }

  onShow() { this.shown = true; void this.updateComplete.then(() => { this.ensureEditor(); this.editor?.render(); }); }
  onHide() { this.shown = false; }

  private ensureEditor() {
    if (this.editor || !this.svg) return;
    this.editor = new SchematicEditor(this.svg, this.doc?.schematic ?? { format: 'matperfekt-schematic', version: 1, parts: [], wires: [], flags: [], notes: [] }, {
      onChange: s => { this.doc?.update(s); this.tick++; },
      onSelect: () => this.tick++,
      onEdit: r => this.edit(r),
      onProbe: s => void this.probe(s),
      onHover: t => { this.hover = t; },
      onMode: () => this.tick++,
    });
    if (this.doc) this.load(this.doc, true);
  }

  showDoc(d: SchematicDoc | undefined) {
    if (this.doc && this.editor) this.doc.view = { ...this.editor.view };
    this.doc = d;
    if (d) this.load(d, !d.view);
  }

  /** Datei von außen geändert und neu geladen (project/watch.ts); Ansicht bleibt */
  reloaded(d: unknown) { if (d === this.doc && this.doc) this.load(this.doc, false); }

  private load(d: SchematicDoc, fit: boolean) {
    const e = this.editor;
    if (!e) return;
    e.sel = [];
    e.setMode({ m: 'select' });
    e.probes = this.probes.get(d) ?? [];
    e.opValues = undefined;
    e.load(d.schematic, true);
    if (fit) requestAnimationFrame(() => e.fit()); else { e.view = { ...d.view! }; e.render(); }
  }

  undo() { this.history(true); }
  redo() { this.history(false); }
  private history(back: boolean) {
    const d = this.doc;
    if (!d || !this.editor) return;
    const s = back ? d.history.undo() : d.history.redo();
    if (s === undefined) return;
    this.editor.load(d.schematic);
    this.tick++;
  }

  // ---------- Rechnen ----------
  private async build() {
    const d = this.doc!, entries = await scanProject().catch(() => []);
    return netlist(d.schematic, d.name, libContext(d.schematic, d.file ?? d.name, entries));
  }

  /** Bibliotheken für Auswahl und Eigenschaften: Dateien im Projekt und gemerkte Bibliotheksordner. ask: um Zugriff
   *  bitten (nur nach einem Klick). Ordner, deren Dateien schon im Projekt liegen, zählen dort. */
  private libSource(): LibSource {
    return {
      load: async (ask: boolean) => {
        const models: FoundModel[] = await scanProject().catch(() => []), locked: LibFolder[] = [], folders = await libFolders();
        for (const f of folders) {
          if (!(await folderAccess(f, ask))) { locked.push(f); continue; }
          models.push(...await scanFolder(f).catch(() => []));
        }
        return { models, locked, folders };
      },
      ...(canAddFolder() ? { addFolder: async () => !!(await addLibFolder()) } : {}),
      removeFolder: removeLibFolder,
    };
  }

  /** Modell aus einer Datei benutzen: ggf. ins Projekt kopieren und per .include einbinden (einmal je Datei) */
  private async includeLib(m: FoundModel) {
    const d = this.doc, e = this.editor;
    if (!d || !e) return;
    let path: string;
    try { path = await adoptModel(m); } catch (err) { log('Schaltplan', `${m.file} lässt sich nicht ins Projekt kopieren: ${(err as Error).message}`, 'error'); return; }
    const from = d.file ?? d.name, directives = e.s.notes.filter(n => !n.comment).flatMap(n => n.text.split(/\r?\n/)).map(l => l.trim());
    if (includedFiles(directives, from).some(f => f.toLowerCase() === path.toLowerCase())) return;
    const line = `.include ${relPath(from, path)}`;
    this.change(() => this.appendNote(line));
    if (m.folder) log('Schaltplan', `${m.file} aus dem Bibliotheksordner nach ${path} kopiert und eingebunden`, 'info');
  }

  async run(): Promise<boolean> {
    const d = this.doc, e = this.editor;
    if (!d || !e) return false;
    const n = await this.build();
    if (n.warnings.length) for (const w of n.warnings) output.print(`Schaltplan: ${w}`, 'error');
    const r = await scripts.run('script', circuitScript(n.text, d.file, 'LTspice') + (this.probesOf(d).length ? '' : ''));
    if (!r) return false;
    if (!r.success) {
      const bad = new Set(partLines(r.error ?? '', n.lineOf));
      e.sel = d.schematic.parts.flatMap((p, i) => (bad.has(p.name) ? [{ t: 'part' as const, i }] : []));
      e.render();
      output.show('out');
      return false;
    }
    this.simulated = d.text;
    e.opValues = opValues(output.lines.slice(-20).map(l => l.text).join('\n'));
    e.render();
    const probes = this.probesOf(d);
    if (probes.length) await this.plotProbes(probes);
    return true;
  }

  private probesOf(d: SchematicDoc) { return this.probes.get(d) ?? []; }

  /** Sonde setzen bzw. wieder entfernen (zweiter Klick) und nur diese Signale zeichnen */
  private async probe(signal: string) {
    const d = this.doc, e = this.editor;
    if (!d || !e || scripts.busy) return;
    const list = [...this.probesOf(d)], at = list.findIndex(s => s.toLowerCase() === signal.toLowerCase());
    if (at >= 0) list.splice(at, 1); else list.push(signal);
    this.probes.set(d, list);
    e.probes = list;
    e.render();
    if (this.simulated !== d.text) { await this.run(); return; }
    await this.plotProbes(list);
  }

  private async plotProbes(list: string[]) {
    scripts.clearFigures();
    if (!list.length) { await scripts.run('command', `Plot(${CIRCUIT_VAR});`); return; }
    const r = await scripts.run('command', probeScript(list));
    if (r && !r.success) output.show('out');
  }

  /** Netzliste als neue, ungespeicherte .cir öffnen (zum Ansehen oder Weiterbearbeiten) */
  private async showNetlist() {
    const d = this.doc;
    if (!d) return;
    const n = await this.build();
    documents.activate(new TextDoc('circuit', `${d.name} (Netzliste)`, n.text, false));
    if (n.warnings.length) log('Schaltplan', n.warnings.join('; '), 'warn');
  }

  // ---------- Bearbeiten ----------
  private async edit(r: Ref) {
    const e = this.editor!;
    if (r.t === 'part') { await this.editPart(r.i); return; }
    e.sel = [r];
    this.tick++;
    await this.updateComplete;
    this.querySelector<HTMLInputElement | HTMLTextAreaElement>('.sch-props input, .sch-props textarea')?.select();
  }

  /** Eigenschaften-Fenster (Doppelklick auf ein Bauteil); geänderte Modellparameter als .model in den Plan */
  async editPart(i: number) {
    const e = this.editor, p = e?.s.parts[i];
    if (!e || !p) return;
    e.sel = [{ t: 'part', i }];
    this.tick++;
    const { models } = await this.libSource().load(false).catch(() => ({ models: [] as FoundModel[] }));
    const r = await editPart(p, e.s, models);
    if (!r) return;
    this.change(() => {
      p.name = r.name;
      p.value = r.value;
      if (r.pins) p.pins = r.pins;
      if (r.model) this.upsertModel(formatModel(r.model.name, r.model.type, r.model.params));
    });
    if (r.lib) await this.includeLib(r.lib);
  }

  /** .model-Zeile im Plan ersetzen bzw. als neue SPICE-Anweisung unter die anderen setzen */
  private upsertModel(line: string) {
    const s = this.editor!.s, name = line.split(/\s+/)[1], hit = planModels(s.notes).find(m => m.name.toUpperCase() === name.toUpperCase());
    if (hit) {
      const lines = s.notes[hit.note].text.split(/\r?\n/);
      lines[hit.line] = line;
      s.notes[hit.note].text = lines.join('\n');
      return;
    }
    this.appendNote(line);
  }

  /** Neue SPICE-Anweisung links unter die anderen Texte bzw. unter die Bauteile */
  private appendNote(text: string) {
    const s = this.editor!.s, xs = s.notes.map(n => n.x), ys = [...s.notes.map(n => n.y + 16 * n.text.split('\n').length), ...s.parts.map(p => p.y + 96)];
    s.notes.push({ x: xs.length ? Math.min(...xs) : 96, y: Math.ceil((ys.length ? Math.max(...ys) : 96) / 16) * 16 + 16, text });
  }

  /** „Bauteil…“ (Taste A): Auswahlfenster, danach hängt das Bauteil an der Maus */
  private lastPick?: string;
  async pick() {
    const e = this.editor;
    if (!e || !this.doc) return;
    const r = await pickPart(e.s, this.lastPick, this.libSource());
    this.querySelector<HTMLElement>('.sch-main')?.focus();
    if (!r) return;
    this.lastPick = r.value;
    if (r.lib) await this.includeLib(r.lib);
    e.startPlace(r.kind, r.value, r.pins);
  }

  private change(f: () => void) { f(); this.editor!.render(); this.doc?.update(this.editor!.s); this.tick++; }

  private async addFlag() {
    const name = await promptDialog({ title: 'Netzname', label: 'Name des Netzes (gleiche Namen sind verbunden, 0 = Masse)', value: '', confirm: 'Setzen',
      validate: v => (/^[A-Za-z0-9_+-]+$/.test(v.trim()) ? null : 'Buchstaben, Ziffern, _ + -') });
    if (name) this.editor?.setMode({ m: 'flag', name: name.trim() });
  }

  private async addNote(comment: boolean) {
    const text = await promptDialog({ title: comment ? 'Kommentar' : 'SPICE-Anweisung', confirm: 'Setzen',
      label: comment ? 'Text auf dem Blatt' : 'z. B. .tran 10m, .ac dec 20 1 100k, .op, .dc V1 0 5 0.1, .model …, .param …',
      value: comment ? '' : '.tran 10m', validate: v => (!v.trim() ? 'Text fehlt' : !comment && !v.trim().startsWith('.') ? 'SPICE-Anweisungen beginnen mit einem Punkt' : null) });
    if (text) this.editor?.setMode({ m: 'note', text: text.trim(), comment });
  }

  private keydown = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement).closest('.sch-props')) return;
    const ctrl = e.ctrlKey || e.metaKey;
    if (e.key === 'F5') { e.preventDefault(); void this.run(); return; }
    if (ctrl && e.key.toLowerCase() === 'z') { e.preventDefault(); this.undo(); return; }
    if (ctrl && e.key.toLowerCase() === 'y') { e.preventDefault(); this.redo(); return; }
    if (!ctrl && !e.altKey && e.key.toLowerCase() === 'a' && this.doc) { e.preventDefault(); void this.pick(); return; }
    if (this.editor?.key(e)) e.preventDefault();
  };

  protected willUpdate() {
    const e = this.editor, d = this.doc, mode = e?.mode.m ?? 'select', busy = scripts.busy;
    const placing = e?.mode.m === 'place' ? e.mode.part.kind : undefined;
    setAppStatus(this, { text: scripts.status.text, kind: busy ? 'busy' : scripts.status.kind,
      extra: html`${this.hover ? html`<span>${this.hover}</span>` : nothing}<span>${{ select: 'Auswählen (Doppelklick auf Leitung: ganze Verbindung, Pfeiltasten verschieben)', wire: 'Leitung ziehen (Esc: fertig)', place: 'Platzieren (Strg+R drehen, Y/X spiegeln, Esc: fertig)', flag: 'Netzname setzen', note: 'Text setzen', probe: 'Sonde: Netz oder Quelle anklicken' }[mode]}</span>` });
    const part = (k: PartKind) => withIcon({ id: `sch-${k}`, label: SYMBOLS[k].label, icon: 'add', size: 'small', active: placing === k, disabled: !d,
      title: `${SYMBOLS[k].help}${SYMBOLS[k].hotkey ? ` (Taste ${SYMBOLS[k].hotkey.toUpperCase()})` : ''}`, run: () => e?.startPlace(k) });
    setAppRibbon(this, [
      // kein Kontextreiter: der Reiter des Dokuments steht wie bei allen Dateitypen gleich hinter „Start“ (Klaus, 17.12.2026)
      { id: 'schematic', label: 'Schaltplan', groups: [
        { label: 'Simulation', commands: [
          { id: 'sch-run', label: 'Simulieren', icon: 'run', disabled: busy || !d, title: 'Netzliste aus dem Plan rechnen (.op, .dc, .ac, .tran, .meas); Ergebnis als Diagramm und als Variable „schaltung“ (F5)', run: () => void this.run() },
          { id: 'sch-stop', label: 'Stopp', icon: 'stop', disabled: !scripts.stoppable, title: 'Laufende Simulation abbrechen', run: () => scripts.stop() },
          withIcon({ id: 'sch-probe', label: 'Sonde', icon: 'watch', active: mode === 'probe', disabled: !d, title: 'Klick auf ein Netz zeichnet seine Spannung, auf eine Quelle oder einen Widerstand den Strom; nochmal klicken entfernt die Sonde',
            run: () => e?.setMode(mode === 'probe' ? { m: 'select' } : { m: 'probe' }) }),
        ] },
        { label: 'Bauteile', commands: [
          withIcon({ id: 'sch-pick', label: 'Bauteil…', icon: 'add', disabled: !d, title: 'Bauteil oder Modell aus der Bibliothek suchen und platzieren (Taste A)', run: () => void this.pick() }),
          ...(['R', 'C', 'L', 'D', 'V', 'I'] as PartKind[]).map(part),
        ] },
        { label: 'Verbinden', commands: [
          withIcon({ id: 'sch-wire', label: 'Leitung', icon: 'add', active: mode === 'wire', disabled: !d, title: 'Leitungen rechtwinklig ziehen: Klick je Knick, endet auf Anschluss oder Leitung (Taste W)', run: () => e?.setMode({ m: 'wire' }) }),
          withIcon({ id: 'sch-gnd', label: 'Masse', icon: 'add', size: 'small', active: mode === 'flag' && e?.mode.m === 'flag' && e.mode.name === '0', disabled: !d, title: 'Massesymbol (Netz 0), Taste G', run: () => e?.setMode({ m: 'flag', name: '0' }) }),
          withIcon({ id: 'sch-flag', label: 'Netzname', icon: 'add', size: 'small', disabled: !d, title: 'Netz benennen (Netze mit gleichem Namen sind verbunden; Name erscheint in Diagrammen)', run: () => void this.addFlag() }),
          withIcon({ id: 'sch-note', label: 'SPICE-Anweisung', icon: 'add', size: 'small', disabled: !d, title: 'Analyse oder Anweisung aufs Blatt: .tran, .ac, .dc, .op, .model, .param, .meas …', run: () => void this.addNote(false) }),
          withIcon({ id: 'sch-comment', label: 'Kommentar', icon: 'add', size: 'small', disabled: !d, title: 'Text aufs Blatt (geht nicht in die Netzliste)', run: () => void this.addNote(true) }),
        ] },
        { label: 'Bearbeiten', commands: [
          withIcon({ id: 'sch-undo', label: 'Rückgängig', icon: 'reset', size: 'small', disabled: !d?.history.canUndo, title: 'Strg+Z', run: () => this.undo() }),
          withIcon({ id: 'sch-redo', label: 'Wiederholen', icon: 'reset', size: 'small', disabled: !d?.history.canRedo, title: 'Strg+Y', run: () => this.redo() }),
          withIcon({ id: 'sch-rot', label: 'Drehen', icon: 'refresh', size: 'small', disabled: !d, title: 'Um 90° im Uhrzeigersinn drehen (Strg+R)', run: () => e?.rotate() }),
          withIcon({ id: 'sch-mirror', label: 'Spiegeln ↔', icon: 'refresh', size: 'small', disabled: !d, title: 'Links/rechts spiegeln, an der senkrechten Achse (Taste Y oder Strg+E)', run: () => e?.mirror() }),
          withIcon({ id: 'sch-mirror-v', label: 'Spiegeln ↕', icon: 'refresh', size: 'small', disabled: !d, title: 'Oben/unten spiegeln, an der waagerechten Achse (Taste X)', run: () => e?.mirrorV() }),
          withIcon({ id: 'sch-conn', label: 'Verbindung', icon: 'add', size: 'small', disabled: !e?.sel.some(r => r.t === 'wire'), title: 'Ganze Verbindung der markierten Leitung markieren, bis zu den Bauteilen (Taste U oder Doppelklick auf eine Leitung)', run: () => e?.selectConnection() }),
          withIcon({ id: 'sch-dup', label: 'Duplizieren', icon: 'add', size: 'small', disabled: !e?.sel.length, title: 'Markiertes versetzt kopieren (Strg+D); Strg+C/Strg+X/Strg+V wie gewohnt, eingefügt wird an der Maus', run: () => e?.duplicate() }),
          withIcon({ id: 'sch-del', label: 'Löschen', icon: 'clear', size: 'small', disabled: !e?.sel.length, title: 'Markierte Elemente löschen (Entf)', run: () => e?.deleteSelected() }),
        ] },
        { label: 'Ansicht', commands: [
          withIcon({ id: 'sch-fit', label: 'Einpassen', icon: 'fullscreen', size: 'small', disabled: !d, title: 'Ganzen Plan zeigen', run: () => e?.fit() }),
          withIcon({ id: 'sch-netlist', label: 'Netzliste', icon: 'page', size: 'small', disabled: !d, title: 'Erzeugte SPICE-Netzliste in einem neuen Tab öffnen', run: () => void this.showNetlist() }),
          { id: 'sch-cmd', label: 'Command Window', icon: 'terminal', size: 'small', title: 'Command Window und Variablen: z. B. schaltung.Tran["out"]', run: () => output.show('out') },
          withIcon({ id: 'sch-clear', label: 'Leeren', icon: 'clear', size: 'small', title: 'Ausgabe und Diagramme leeren', run: () => { output.clear(); scripts.clearFigures(); } }),
        ] },
      ] },
    ]);
  }

  private props() {
    const e = this.editor;
    if (!e || e.sel.length !== 1 || e.mode.m !== 'select') return nothing;
    const [r] = e.sel;
    if (r.t === 'part') {
      const p = e.s.parts[r.i];
      if (!p) return nothing;
      const sym = symbolOf(p), problem = nameProblem(p.kind, p.name);
      return html`<div class="sch-props">
        <b>${sym.label}</b>
        <label>Name <input class="name" size="6" .value=${live(p.name)} @change=${(ev: Event) => {
          const v = (ev.target as HTMLInputElement).value.trim();
          if (!nameProblem(p.kind, v) && !e.s.parts.some(o => o !== p && o.name.toUpperCase() === v.toUpperCase())) this.change(() => { p.name = v; });
          else { (ev.target as HTMLInputElement).value = p.name; }
        }}></label>
        <label>Wert <input class="value" size="28" .value=${live(p.value)} @change=${(ev: Event) => this.change(() => { p.value = (ev.target as HTMLInputElement).value.trim(); })}></label>
        <span class="hint">${problem ?? sym.help}</span>
      </div>`;
    }
    if (r.t === 'flag') {
      const f = e.s.flags[r.i];
      if (!f) return nothing;
      return html`<div class="sch-props"><b>${f.name === '0' ? 'Masse' : 'Netzname'}</b>
        <label>Name <input size="10" .value=${live(f.name)} @change=${(ev: Event) => { const v = (ev.target as HTMLInputElement).value.trim(); if (v) this.change(() => { f.name = v; }); }}></label>
        <span class="hint">0 = Masse; Netze mit gleichem Namen sind verbunden</span></div>`;
    }
    if (r.t === 'note') {
      const n = e.s.notes[r.i];
      if (!n) return nothing;
      return html`<div class="sch-props"><b>${n.comment ? 'Kommentar' : 'SPICE-Anweisung'}</b>
        <textarea rows=${Math.min(6, n.text.split('\n').length + 1)} cols="48" .value=${live(n.text)} @change=${(ev: Event) => { const v = (ev.target as HTMLTextAreaElement).value.replace(/\s+$/, ''); if (v) this.change(() => { n.text = v; }); }}></textarea>
        <label><input type="checkbox" .checked=${live(!!n.comment)} @change=${(ev: Event) => this.change(() => { if ((ev.target as HTMLInputElement).checked) n.comment = true; else delete n.comment; })}> Kommentar</label></div>`;
    }
    return nothing;
  }

  render() {
    void this.tick;
    return html`<div class="sch-main" tabindex="0" @keydown=${this.keydown}>
        <svg class="sch-canvas"></svg>${this.props()}
        ${!this.doc ? html`<div class="sch-empty">Kein Schaltplan geöffnet</div>` : nothing}
      </div>${this.shown ? html`<script-figures class="sa-figs sa-side"></script-figures>` : nothing}`;
  }
}
