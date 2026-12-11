// Ansicht „CANopen“ in der App CAN-Analyse (docs/canopen.md): Knotenliste, NMT, SYNC, Objektverzeichnis mit SDO
// lesen/schreiben, PDO-Werte, EMCY-Protokoll. Logik in can/canopen/*; hier nur Zeichnen, Nachfragen und Protokoll.
import { LitElement, html, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { confirmDialog, promptDialog } from '@klaus-liebler/ui-shell/shell/dialogs.ts';
import { log } from '../log';
import { project } from '../project/project';
import type { CanSession } from '../can/session';
import { NMT_LABEL, errorRegisterText, type NmtCommand } from '../can/canopen/protocol';
import { abortText, objText, SdoError, type SdoMode } from '../can/canopen/sdo';
import { valueText, writeDcf, type OdObject, type OdVar } from '../can/canopen/eds';
import type { PdoConfig } from '../can/canopen/pdo';

const hex = (n: number, w: number) => n.toString(16).toUpperCase().padStart(w, '0');

@customElement('canopen-view')
export class CanopenView extends LitElement {
  @property({ attribute: false }) session!: CanSession;
  /** Messung ändern (Knoten anlegen usw.): schreibt das Dokument */
  @property({ attribute: false }) edit!: (change: (m: NonNullable<CanSession['m']>) => void) => Promise<void>;
  @state() private _selected = 0;
  /** Gewählter Knoten (Zeile in der Knotenliste); meldet die Änderung mit dem Ereignis co-select (Ribbon der App) */
  get selected() { return this._selected; }
  set selected(id: number) { if (id === this._selected) return; this._selected = id; this.dispatchEvent(new CustomEvent('co-select', { bubbles: true, composed: true })); }
  @state() private open = new Set<number>();
  @state() private mode: SdoMode = 'auto';
  @state() private tick = 0;
  private timer = 0;

  protected createRenderRoot() { return this; }
  connectedCallback() { super.connectedCallback(); this.timer = window.setInterval(() => this.tick++, 250); }
  disconnectedCallback() { super.disconnectedCallback(); clearInterval(this.timer); }

  private get net() { return this.session.canopen; }

  private sdoMessage(e: unknown) {
    return e instanceof SdoError ? `${objText(e.index, e.sub)}: ${abortText(e.code)} (${hex(e.code >>> 0, 8)}h${e.fromServer ? '' : ', vom Client'})` : (e as Error).message;
  }

  async nmt(cmd: NmtCommand, node = 0) {
    const m = this.net.master;
    if (!m) return;
    const target = node ? `Knoten ${node}` : 'alle Knoten';
    if (!(await confirmDialog({ title: 'NMT senden?', message: `${NMT_LABEL[cmd]} an ${target} auf ${this.net.channel}.`, confirm: 'Senden', danger: cmd.startsWith('reset') || cmd === 'stop' }))) return;
    try { await m.nmt(cmd, node); log('CANopen', `NMT ${NMT_LABEL[cmd]} → ${target}`); }
    catch (e) { log('CANopen', (e as Error).message, 'error'); }
  }

  async toggleSync() {
    const m = this.net.master;
    if (!m) return;
    if (m.syncRunning) { m.stopSync(); log('CANopen', 'SYNC angehalten'); return; }
    const ms = this.session.m?.canopen?.syncMs || 100;
    if (!(await confirmDialog({ title: 'SYNC senden?', message: `Alle ${ms} ms eine SYNC (080h) auf ${this.net.channel}.`, confirm: 'Starten' }))) return;
    m.startSync(ms);
    log('CANopen', `SYNC alle ${ms} ms`);
  }

  async addNode(virtualFcu = false) {
    const m = this.session.m;
    if (!m) return;
    const used = new Set(m.canopen?.knoten.map(k => k.id));
    let id = virtualFcu ? 0x20 : 0;
    if (virtualFcu) { while (used.has(id) && id < 127) id++; }
    else {
      const text = await promptDialog({ title: 'CANopen-Knoten', label: 'Node-ID (1 … 127, hex mit 0x)', value: '', confirm: 'Hinzufügen',
        validate: v => { const n = Number(v); return !Number.isInteger(n) || n < 1 || n > 127 ? '1 … 127' : used.has(n) ? 'Gibt es schon' : null; } });
      if (!text) return;
      id = Number(text);
    }
    await this.edit(x => {
      x.canopen ??= { kanal: '', syncMs: 0, knoten: [] };
      x.canopen.knoten.push(virtualFcu ? { id, name: 'FCU', eds: 'FCU', virtuell: true, ueberwachungMs: 1500 } : { id, name: '', eds: '', virtuell: false, ueberwachungMs: 0 });
    });
    this.selected = id;
  }

  private async read(node: number, o: OdObject, v?: OdVar) {
    const m = this.net.master!;
    for (const e of v ? [v] : [...o.subs.values()]) {
      if (e.access === 'wo') continue;
      try { await m.readValue(node, o.index, e.sub, this.mode); }
      catch (err) { log('CANopen', `Knoten ${node} lesen: ${this.sdoMessage(err)}`, 'error'); if (v) return; }
    }
    this.tick++;
  }

  private async write(node: number, o: OdObject, v: OdVar) {
    const m = this.net.master!;
    const text = await promptDialog({ title: `${objText(o.index, v.sub)} schreiben`, message: `${o.name}${o.subs.size > 1 ? ` / ${v.name}` : ''} (${v.type.name}) an Knoten ${node}`,
      label: 'Wert', value: valueText(v), confirm: 'Weiter' });
    if (text === null || text === undefined) return;
    if (!(await confirmDialog({ title: 'Per SDO schreiben?', message: `${objText(o.index, v.sub)} = ${text} an Knoten ${node} auf ${this.net.channel}.`, confirm: 'Schreiben' }))) return;
    try {
      const value = v.type.kind === 'string' || v.type.kind === 'octets' || v.type.kind === 'domain' ? text : v.type.bits > 48 ? BigInt(text) : Number(text);
      await m.write(node, o.index, v.sub, value, this.mode);
      log('CANopen', `Knoten ${node}: ${objText(o.index, v.sub)} = ${text} geschrieben`);
      if (o.index >= 0x1400 && o.index < 0x1c00) m.rebuildPdoMap();
    } catch (e) { log('CANopen', `Knoten ${node} schreiben: ${this.sdoMessage(e)}`, 'error'); }
    this.tick++;
  }

  async saveDcf(node: number) {
    const od = this.net.master?.nodes.get(node)?.od;
    if (!od) return;
    if (!project.ready) { log('CANopen', 'Erst einen Ordner öffnen', 'error'); return; }
    const name = await promptDialog({ title: 'DCF speichern', label: 'Dateiname', value: `knoten-${node}.dcf`, confirm: 'Speichern' });
    if (!name) return;
    await project.write(name, writeDcf(od, { nodeId: node, bitrate: (this.session.hub.channel(this.net.channel)?.bitrate ?? 0) / 1000 }));
    log('CANopen', `DCF gespeichert: ${name}`);
  }

  private nodeRow(id: number) {
    const m = this.net.master!, n = m.nodes.get(id)!, def = this.session.m?.canopen?.knoten.find(k => k.id === id);
    const st = n.timedOut ? 'ausgefallen' : n.state;
    const cls = n.timedOut ? 'co-bad' : n.state === 'Operational' ? 'co-ok' : n.state === 'unbekannt' ? 'co-off' : 'co-warn';
    return html`<tr class=${id === this.selected ? 'co-sel' : ''} @click=${() => { this.selected = id; }}>
      <td>${id} (${hex(id, 2)}h)</td><td>${def?.name || (n.od?.info.productName ?? '')}${this.net.virtualNodes.has(id) ? html` <span class="co-tag">virtuell</span>` : nothing}${this.net.skipped.has(id) ? html` <span class="co-tag co-warn" title=${`Eingetragen als virtuell, läuft aber nicht: ${this.net.skipped.get(id)}. Erwartet wird der echte Knoten am Bus.`}>virtuell aus</span>` : nothing}</td>
      <td class=${cls}>${st}</td><td>${n.periodMs ? `${n.periodMs.toFixed(0)} ms` : ''}</td><td>${n.watchMs ? `${n.watchMs} ms` : 'aus'}</td>
      <td>${n.emcy.length ? html`<span class="co-bad">${n.emcy.length}</span>` : 0}</td><td>${def?.eds === 'FCU' ? 'FCU (mitgeliefert)' : def?.eds ?? ''}</td>
      <td>${(['start', 'preOperational', 'stop', 'resetNode', 'resetCommunication'] as NmtCommand[]).map(c => html`<button class="ui-btn co-nmt" title=${NMT_LABEL[c]} @click=${(e: Event) => { e.stopPropagation(); void this.nmt(c, id); }}>${{ start: 'Op', preOperational: 'Pre', stop: 'Stop', resetNode: 'Reset', resetCommunication: 'Reset K.' }[c]}</button>`)}</td>
    </tr>`;
  }

  private odTree(id: number) {
    const n = this.net.master?.nodes.get(id);
    if (!n) return nothing;
    if (!n.od) return html`<div class="co-hint">Knoten ${id}: keine EDS zugeordnet. In der Messung unter canopen.knoten das Feld eds auf eine EDS/DCF im Projekt setzen (oder „FCU“).</div>`;
    const canSend = !this.session.hub.channel(this.net.channel)?.listenOnly;
    return html`<div class="co-od">
      <div class="can-bar"><b>Objektverzeichnis Knoten ${id}</b> <span>${n.od.info.productName}, ${n.od.objects.size} Objekte</span>
        <select title="SDO-Übertragungsart" @change=${(e: Event) => { this.mode = (e.target as HTMLSelectElement).value as SdoMode; }}>
          <option value="auto" ?selected=${this.mode === 'auto'}>SDO beschleunigt/segmentiert</option><option value="segmented" ?selected=${this.mode === 'segmented'}>immer segmentiert</option><option value="block" ?selected=${this.mode === 'block'}>Block</option></select>
        <button class="ui-btn" @click=${() => void this.saveDcf(id)}>DCF speichern</button>
        ${canSend ? nothing : html`<span class="ca-error">Kanal hört nur mit: SDO und NMT gesperrt</span>`}</div>
      <table class="log-table ca-table co-tree"><thead><tr><th>Index</th><th>Name</th><th>Typ</th><th>Zugriff</th><th>PDO</th><th>Standard</th><th>Wert</th><th></th></tr></thead><tbody>
      ${[...n.od.objects.values()].map(o => {
        const isOpen = this.open.has(o.index), single = o.objectType !== 8 && o.objectType !== 9;
        const head = html`<tr class="co-obj"><td class="can-data"><button class="co-twist" ?hidden=${single} @click=${() => { const s = new Set(this.open); if (isOpen) s.delete(o.index); else s.add(o.index); this.open = s; }}>${isOpen ? '▾' : '▸'}</button>${hex(o.index, 4)}h</td>
          <td><b>${o.name}</b></td>${single ? this.varCells(id, o, o.subs.get(0)!, canSend) : html`<td colspan="5"></td><td><button class="ui-btn" ?disabled=${!canSend} @click=${() => void this.read(id, o)}>alle lesen</button></td>`}</tr>`;
        if (single || !isOpen) return head;
        return html`${head}${[...o.subs.values()].map(v => html`<tr><td class="can-data co-sub">${hex(o.index, 4)}h:${hex(v.sub, 2)}h</td><td>${v.name}</td>${this.varCells(id, o, v, canSend)}</tr>`)}`;
      })}</tbody></table></div>`;
  }

  private varCells(id: number, o: OdObject, v: OdVar, canSend: boolean) {
    const ro = v.access === 'ro' || v.access === 'const';
    return html`<td>${v.type.name}</td><td>${v.access}</td><td>${v.pdo ? '✓' : ''}</td><td class="can-data">${v.defaultText}</td>
      <td class="can-data ${v.changed ? 'co-changed' : ''}">${valueText(v)}</td>
      <td><button class="ui-btn" ?disabled=${!canSend || v.access === 'wo'} @click=${() => void this.read(id, o, v)}>lesen</button>
        <button class="ui-btn" ?disabled=${!canSend || ro} @click=${() => void this.write(id, o, v)}>schreiben</button></td>`;
  }

  private pdoList(id: number) {
    const n = this.net.master?.nodes.get(id);
    if (!n?.pdo.size) return nothing;
    return html`<div class="co-pdo"><b>PDOs Knoten ${id}</b><table class="log-table ca-table"><thead><tr><th>PDO</th><th>Kennung</th><th>Werte</th><th></th></tr></thead><tbody>
      ${[...n.pdo.entries()].sort((a, b) => a[0] - b[0]).map(([cobId, p]) => html`<tr><td>${p.cfg.dir === 'tx' ? 'TPDO' : 'RPDO'}${p.cfg.num}</td><td class="can-data">${hex(cobId, 3)}</td>
        <td>${p.values.map(v => `${v.name} = ${v.text}`).join(', ')}</td>
        <td><button class="ui-btn" title="Abbildung für die Blöcke „CANopen PDO empfangen/senden“ in die Zwischenablage" @click=${() => void this.copyMap(p.cfg)}>Abbildung kopieren</button></td></tr>`)}</tbody></table></div>`;
  }

  /** Abbildung als Text für die Blöcke (Simulation/CanopenBlocks.cs): „Index:Subindex Datentyp Name“ je Zeile */
  private async copyMap(cfg: PdoConfig) {
    const text = cfg.map.filter(e => e.v).map(e => `${hex(e.index, 4)}:${hex(e.sub, 2)} ${e.v!.type.name} ${e.name.replace(/\s+/g, '_')}`).join('\n');
    try { await navigator.clipboard.writeText(text); log('CANopen', `Abbildung von ${cfg.dir === 'tx' ? 'TPDO' : 'RPDO'}${cfg.num} kopiert: im Block „CANopen PDO ${cfg.dir === 'tx' ? 'empfangen' : 'senden'}“ unter Abbildung einfügen`); }
    catch (e) { log('CANopen', `Zwischenablage: ${(e as Error).message}`, 'error'); }
  }

  private emcyList() {
    const log = this.net.master?.emcyLog ?? [];
    return html`<div class="co-emcy"><b>EMCY</b> ${log.length ? nothing : html`<span class="co-hint">keine</span>`}
      <table class="log-table ca-table" ?hidden=${!log.length}><thead><tr><th>Knoten</th><th>Code</th><th>Bedeutung</th><th>Fehlerregister</th><th>Herstellerdaten</th></tr></thead><tbody>
      ${log.slice(0, 100).map(e => html`<tr><td>${e.node}</td><td class="can-data">${hex(e.code, 4)}h</td><td>${e.text}</td><td>${errorRegisterText(e.register)}</td><td class="can-data">${[...e.vendor].map(b => hex(b, 2)).join(' ')}</td></tr>`)}</tbody></table></div>`;
  }

  render() {
    void this.tick;
    const m = this.net.master;
    if (!m) return html`<div class="ca-empty">Die Messung hat kein CANopen-Netz. Ribbon ▸ CANopen ▸ Knoten oder Virtuelle FCU fügt eines hinzu.</div>`;
    const nodes = m.list();
    if (!this.selected && nodes.length) this.selected = nodes[0].id;
    const kanaele = this.session.m?.kanaele ?? [];
    return html`<section class="co">
      <div class="co-bar">Kanal des Netzes
        <select title="Kanal, an dem der CANopen-Master hört und sendet (canopen.kanal der Messung)" @change=${(e: Event) => { const v = (e.target as HTMLSelectElement).value; void this.edit(x => { x.canopen!.kanal = v; }); }}>
          ${kanaele.map(c => html`<option value=${c.name} ?selected=${c.name === this.net.channel}>${c.name} (${c.adapter})</option>`)}
        </select></div>
      <div class="co-nodes"><table class="log-table ca-table"><thead><tr><th>Knoten</th><th>Name</th><th>Zustand</th><th>Heartbeat</th><th>Überwachung</th><th>EMCY</th><th>EDS</th><th>NMT</th></tr></thead>
        <tbody>${nodes.map(n => this.nodeRow(n.id))}</tbody></table>
        ${nodes.length ? nothing : html`<div class="co-hint">Noch kein Knoten: Boot-up oder Heartbeat auf ${this.net.channel} trägt ihn ein, sobald die Messung läuft.</div>`}</div>
      <div class="co-main">${this.selected ? this.odTree(this.selected) : nothing}
        <div class="co-side">${this.selected ? this.pdoList(this.selected) : nothing}${this.emcyList()}</div></div>
    </section>`;
  }
}
