// Ansicht „ISOBUS“ der CAN-Messung (docs/can-isobus.md): Teilnehmer, Fehler, Geräte am Task Controller mit Soll- und Istwerten.
// Logik in can/isobus.ts; hier nur Zeichnen, Nachfragen und Protokoll.
import { LitElement, html, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { confirmDialog, promptDialog } from '@klaus-liebler/ui-shell/shell/dialogs.ts';
import { log } from '../log';
import type { CanSession } from '../can/session';
import { NEW_ISOBUS, type Measurement } from '../can/measurement';
import { hex } from '../can/diag-services';
import { DDIS, display, displayText, fmiText, nameText, type J1939Fault, type TcClient } from '../can/isobus';
import { DDI_AUTO, isSectionDdi, SECTION_STATES, type Boom } from '../can/isobus-sections';
import { confirmVt } from './vt-panel';
import { ELEMENT_TYPES } from '../hw/diag/ddop';

@customElement('isobus-view')
export class IsobusView extends LitElement {
  @property({ attribute: false }) session!: CanSession;
  @property({ attribute: false }) edit!: (change: (m: Measurement) => void) => Promise<void>;
  @state() private tick = 0;
  @state() private _selected = -1;
  private timer = 0;

  protected createRenderRoot() { return this; }
  connectedCallback() { super.connectedCallback(); this.timer = window.setInterval(() => this.tick++, 250); }
  disconnectedCallback() { super.disconnectedCallback(); clearInterval(this.timer); }

  private get net() { return this.session.isobus; }
  /** Adresse des gewählten Teilnehmers; meldet die Änderung mit dem Ereignis ib-select (Ribbon der App) */
  get selected() { return this.net.members.get(this._selected)?.self === false ? this._selected : -1; }
  private select(a: number) { this._selected = a; this.dispatchEvent(new CustomEvent('ib-select', { bubbles: true, composed: true })); }
  private async job(f: () => unknown) { try { await f(); } catch (e) { log('ISOBUS', (e as Error).message, 'error'); } this.tick++; }

  async toggleJoin() {
    if (this.net.node) return this.job(() => this.net.leave());
    const real = this.session.m?.kanaele.find(c => c.name === this.net.channel)?.adapter !== 'virtuell';
    if (real && !(await confirmDialog({ title: 'Am Bus teilnehmen?', message: `MatPerfekt beansprucht eine Adresse an ${this.net.channel} und sendet Anfragen. Nur bei stehender Maschine.`, confirm: 'Teilnehmen' }))) return;
    return this.job(() => this.net.join());
  }
  async toggleTc() {
    if (this.net.tcOn) return this.job(() => this.net.stopTc());
    if (!(await confirmDialog({ title: 'Task Controller starten?', message: `MatPerfekt meldet sich an ${this.net.channel} als Task Controller; Anbaugeräte laden ihre Beschreibung hoch. Es darf nur einen geben, deshalb horcht MatPerfekt vorher bis zu 5 s.`, confirm: 'Starten' }))) return;
    return this.job(() => this.net.startTc());
  }
  async toggleVt() {
    if (this.net.vt) return this.job(() => this.net.stopVt());
    if (await confirmVt(this.net.channel)) return this.job(() => this.net.startVt());
  }
  readFaults() { const a = this.selected; return this.job(() => this.net.readFaults(a)); }
  async clearFaults(which: 'aktive' | 'frühere') {
    const a = this.selected;
    if (a < 0 || !(await confirmDialog({ title: `${which === 'aktive' ? 'Aktive' : 'Frühere'} Fehler löschen?`, message: `Anfrage ${which === 'aktive' ? 'DM11' : 'DM3'} an ${hex(a)}h (${nameText(this.net.members.get(a)!.name)}) auf ${this.net.channel}.`, confirm: 'Löschen', danger: true }))) return;
    await this.job(() => this.net.clearFaults(a, which));
  }

  private async setValue(c: TcClient, element: number, ddi: number) {
    await this.job(async () => {
      const pool = c.ddop!, o = pool.values(pool.elements.find(e => e.element === element)!).find(v => v.ddi === ddi)!, raw = c.values.get(`${element}|${ddi}`);
      const now = raw === undefined ? undefined : display(pool, o, raw), unit = display(pool, o, 0).unit;
      const num = (s: string) => Number(s.trim().replace(',', '.'));
      const text = await promptDialog({ title: o.name || `DDI ${ddi}`, label: `Sollwert${unit ? ` in ${unit}` : ''}`, value: now ? now.value.toFixed(now.decimals).replace('.', ',') : '', confirm: 'Weiter', validate: s => s.trim() && Number.isFinite(num(s)) ? null : 'Zahl erwartet' });
      if (!text) return;
      const v = this.net.prepareValue(c.address, element, ddi, num(text));
      if (!(await confirmDialog({ title: 'Sollwert senden?', message: `${v.text} an „${pool.device!.name}“ (${hex(c.address)}h, Element ${element}, DDI ${ddi}) auf ${this.net.channel}. Das Gerät kann sich bewegen oder Stoffe ausbringen.`, confirm: 'Senden', danger: true }))) return;
      await this.net.writeValue(v);
    });
  }

  private async setAuto(c: TcClient, b: Boom) {
    await this.job(async () => {
      const v = this.net.prepareValue(c.address, b.element, DDI_AUTO, b.auto ? 0 : 1);
      if (!(await confirmDialog({ title: b.auto ? 'Abschnitte auf Hand?' : 'Abschnitte auf Automatik?', message: `${v.text} an „${c.ddop!.device!.name}“ (${hex(c.address)}h, „${b.name}“) auf ${this.net.channel}. ${b.auto ? 'Das Gerät wird wieder an seiner eigenen Bedienung geschaltet.' : 'Das Gerät folgt dann MatPerfekt; seine Abschnitte können sich öffnen und Stoffe ausbringen.'}`, confirm: b.auto ? 'Hand' : 'Automatik', danger: !b.auto }))) return;
      await this.net.writeValue(v);
    });
  }
  private async setSections(c: TcClient, b: Boom, nrs: number[], on: boolean) {
    await this.job(async () => {
      const v = this.net.prepareSections(c.address, b.element, nrs, on);
      if (!(await confirmDialog({ title: `${nrs.length === 1 ? b.sections[nrs[0] - 1].name : 'Alle Abschnitte'} ${on ? 'ein' : 'aus'}schalten?`, message: `${v.text} an „${c.ddop!.device!.name}“ (${hex(c.address)}h, „${b.name}“) auf ${this.net.channel}.${on ? ' Das Gerät kann Stoffe ausbringen.' : ''}`, confirm: on ? 'Einschalten' : 'Ausschalten', danger: on }))) return;
      await this.net.writeSections(v);
    });
  }
  /** Gestänge von oben gesehen, links ist Abschnitt 1; ein Klick schaltet um */
  private boom(c: TcClient, b: Boom) {
    const ready = c.state === 'aktiv' && b.switchable && b.auto !== false;
    const why = !b.switchable ? 'Das Gerät lässt seine Abschnitte nicht vom Task Controller schalten' : b.auto === false ? 'Erst die Automatik einschalten' : '';
    return html`<div class="ib-boom"><div class="ib-boom-bar"><b>${b.name}</b> <span class="ib-auto">${b.auto === undefined ? '' : b.auto ? 'Automatik' : 'Hand'}</span>
        ${b.autoSettable ? html`<button class="ui-btn" ?disabled=${c.state !== 'aktiv' || b.auto === undefined} @click=${() => void this.setAuto(c, b)}>${b.auto ? 'Auf Hand' : 'Auf Automatik'}</button>` : nothing}
        <button class="ui-btn" title=${why} ?disabled=${!ready} @click=${() => void this.setSections(c, b, [], true)}>Alle an</button>
        <button class="ui-btn" title=${why} ?disabled=${!ready} @click=${() => void this.setSections(c, b, [], false)}>Alle aus</button></div>
      <div class="ib-sections">${b.sections.map(s => html`<button class="ib-section ib-s${s.state ?? 'x'}" style="flex-grow:${s.width && s.width > 0 ? s.width : 1000}" ?disabled=${!ready || s.state === undefined || s.state === 3}
        title="${s.name}: ${s.state === undefined ? 'noch nicht gelesen' : SECTION_STATES[s.state]}${why ? `. ${why}` : ''}" @click=${() => void this.setSections(c, b, [s.nr], s.state !== 1)}>
        <b>${s.nr}</b><span>${s.state === undefined ? '–' : SECTION_STATES[s.state]}</span><small>${s.width ? `${(s.width / 1000).toLocaleString('de-DE')} m` : ''}</small></button>`)}</div></div>`;
  }

  private faults(title: string, list?: J1939Fault[]) {
    return html`<h4>${title}</h4>${!list ? html`<div class="co-off">noch nicht gelesen</div>` : !list.length ? html`<div class="co-ok">keine</div>` : html`<table class="log-table"><thead><tr><th>SPN</th><th>FMI</th><th>Art</th><th>Anzahl</th></tr></thead>
      <tbody>${list.map(f => html`<tr><td>${f.spn}</td><td>${f.fmi}</td><td>${fmiText(f.fmi)}</td><td>${f.count === 127 ? '–' : f.count}</td></tr>`)}</tbody></table>`}`;
  }

  private client(c: TcClient) {
    const p = c.ddop;
    return html`<h4>${p?.device?.name ?? `Gerät ${hex(c.address)}h`} <span class=${c.state === 'aktiv' ? 'co-ok' : 'co-off'}>${c.state}</span></h4>
      ${this.net.booms(c.address).map(b => this.boom(c, b))}
      ${p ? html`<table class="log-table ib-values"><thead><tr><th>Element</th><th>Größe</th><th>DDI</th><th>Wert</th><th></th></tr></thead>
        <tbody>${p.elements.flatMap(e => p.values(e).filter(v => !isSectionDdi(v.ddi)).map((v, i) => {
          const raw = v.kind === 'DPT' ? v.value : c.values.get(`${e.element}|${v.ddi}`);
          return html`<tr><td>${i ? '' : `${e.name || ELEMENT_TYPES[e.type] || 'Element'} (${e.element})`}</td><td title=${DDIS.get(v.ddi)?.name ?? ''}>${v.name || DDIS.get(v.ddi)?.name || '–'}</td><td>${v.ddi}</td>
            <td class="ob-value">${raw === undefined ? '–' : displayText(p, v, raw)}</td>
            <td>${v.kind === 'DPD' && v.properties & 2 ? html`<button class="ui-btn" ?disabled=${c.state !== 'aktiv'} @click=${() => void this.setValue(c, e.element, v.ddi)}>Einstellen</button>` : nothing}</td></tr>`;
        }))}</tbody></table>` : nothing}`;
  }

  render() {
    void this.tick;
    const n = this.net, m = this.session.m;
    if (!m) return nothing;
    const list = [...n.members.values()].sort((a, b) => a.address - b.address), sel = n.members.get(this.selected), k = n.machine;
    const speeds = ([['Rad', k.rad], ['Boden', k.boden], ['gewählt', k.gewaehlt]] as const).filter(([, v]) => v !== undefined);
    return html`<div class="co-bar"><label>Kanal <select title="Kanal am ISOBUS (250 kbit/s)" @change=${(e: Event) => { const v = (e.target as HTMLSelectElement).value; void this.edit(x => { x.isobus = { ...NEW_ISOBUS, ...x.isobus, kanal: v }; }); }}>
        ${m.kanaele.map(c => html`<option value=${c.name} ?selected=${c.name === n.channel}>${c.name}</option>`)}</select></label>
        <span class="ib-state">${!n.node ? 'nimmt nicht teil' : `${n.node.state}${n.node.state === 'aktiv' ? `, Adresse ${hex(n.node.address)}h` : ''}${n.tcOn ? ', Task Controller läuft' : ''}${n.vt ? ', Virtual Terminal läuft' : ''}`}</span>
        ${speeds.length ? html`<span>Geschwindigkeit: ${speeds.map(([t, v]) => `${t} ${v!.toLocaleString('de-DE', { maximumFractionDigits: 1 })} km/h`).join(', ')}</span>` : nothing}</div>
      ${list.length ? html`<div class="co-nodes"><table class="log-table ib-members"><thead><tr><th>Adresse</th><th>Gerät</th><th>Hersteller</th><th>Nr.</th><th>Software</th><th>Produkt</th><th>Aktive Fehler</th></tr></thead>
        <tbody>${list.map(x => html`<tr class=${x.address === this.selected ? 'co-sel' : ''} @click=${() => this.select(x.address)}><td class="can-data">${hex(x.address)}h</td><td>${nameText(x.name)}${x.self ? ' (MatPerfekt)' : ''}</td><td>${x.name.manufacturer || '–'}</td><td>${x.name.identity}</td><td>${x.software || '–'}</td><td>${x.product || '–'}</td>
          <td class=${x.active?.length ? 'co-bad' : ''}>${x.self ? '' : x.active?.length ?? '–'}</td></tr>`)}</tbody></table></div>`
        : html`<div class="co-hint">${this.session.running ? 'Reiter „ISOBUS“ ▸ Teilnehmen.' : 'Erst CAN ▸ Start, dann Reiter „ISOBUS“ ▸ Teilnehmen.'} Ohne Maschine: Reiter „ISOBUS“ ▸ Virtuelle Feldspritze.</div>`}
      <div class="ob-main">${n.vt ? html`<div class="ib-vt"><vt-panel .vt=${n.vt} .label=${(a: number) => { const x = n.members.get(a); return x ? `${nameText(x.name)} (${hex(a)}h)` : `${hex(a)}h`; }} .tick=${this.tick}></vt-panel></div>` : nothing}<div class="ib-tc">${n.clients.size ? [...n.clients.values()].map(c => this.client(c)) : html`<div class="co-hint">${n.tcOn ? 'Wartet auf Anbaugeräte …' : 'Task Controller starten, um Werte von Anbaugeräten zu lesen und einzustellen.'}</div>`}</div>
        <div class="ib-faults">${sel ? html`<b>${nameText(sel.name)} (${hex(sel.address)}h)</b>${this.faults('Aktive Fehler', sel.active)}${this.faults('Frühere Fehler', sel.former)}` : html`<div class="co-hint">Teilnehmer anklicken, um seine Fehler zu sehen.</div>`}</div></div>`;
  }
}
