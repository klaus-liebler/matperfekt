// Ansicht „OBD-2“ der CAN-Messung (docs/can-obd.md): Steuergeräte, Fehlerspeicher, Live-Daten, Fahrzeugscan, Einstellungen.
// Logik in can/obd.ts; hier nur Zeichnen, Nachfragen und Protokoll.
import { LitElement, html, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { confirmDialog } from '@klaus-liebler/ui-shell/shell/dialogs.ts';
import { log } from '../log';
import { project } from '../project/project';
import type { CanSession } from '../can/session';
import { NEW_OBD, type Measurement } from '../can/measurement';
import { hex, hexBytes, PIDS } from '../can/diag-services';
import { BUILTIN_VEHICLES, settingBlocked, type VehicleSetting } from '../can/diag-vehicle';

@customElement('obd-view')
export class ObdView extends LitElement {
  @property({ attribute: false }) session!: CanSession;
  @property({ attribute: false }) edit!: (change: (m: Measurement) => void) => Promise<void>;
  @state() private tick = 0;
  private timer = 0;

  protected createRenderRoot() { return this; }
  connectedCallback() { super.connectedCallback(); this.timer = window.setInterval(() => this.tick++, 250); }
  disconnectedCallback() { super.disconnectedCallback(); clearInterval(this.timer); }

  private get obd() { return this.session.obd; }
  private async job(f: () => unknown) { try { await f(); } catch (e) { log('OBD-2', (e as Error).message, 'error'); } this.tick++; }
  private set(change: (o: NonNullable<Measurement['obd']>) => void) { return this.edit(m => { m.obd ??= structuredClone(NEW_OBD); change(m.obd); }); }

  connect() {
    return this.job(async () => {
      // Vorauswahl der Live-Daten gehört ins Dokument, sonst gäbe es ohne Abschnitt obd keine
      if (!this.session.m?.obd) await this.set(() => {});
      await this.obd.connect();
    });
  }
  readDtcs() { return this.job(async () => log('OBD-2', `${await this.obd.readDtcs()} Fehler gelesen`)); }
  readFreeze() { return this.job(async () => { const n = await this.obd.readFreeze(); log('OBD-2', n ? `${n} Momentaufnahme(n) gelesen` : 'Keine Momentaufnahme gespeichert'); }); }
  readMonitors() { return this.job(async () => log('OBD-2', `${await this.obd.readMonitors()} Überwachungswerte gelesen`)); }
  async clearDtcs() {
    const list = this.obd.ecus.map(e => `${hex(e.rx, 3)}h`).join(', ');
    if (!(await confirmDialog({ title: 'Fehlerspeicher löschen?', message: `Dienst 04 an ${list} auf ${this.obd.channel}. Gespeicherte Fehler, Momentaufnahmen und Prüfbereitschaft gehen verloren. Nur bei stehendem Fahrzeug und ausgeschaltetem Motor.`, confirm: 'Löschen', danger: true }))) return;
    await this.job(() => this.obd.clearDtcs());
  }
  toggleLive() { return this.job(() => this.obd.liveOn ? this.obd.stopLive() : this.obd.startLive()); }
  async scan() {
    if (!(await confirmDialog({ title: 'Fahrzeugscan?', message: `Liest an ${this.obd.channel} Kennungen und Fehlerspeicher der Steuergeräte aus der Vorlage „${this.obd.vehicle?.name}“ und sucht weitere ab 700h. Es wird nur gelesen. Nur bei stehendem Fahrzeug.`, confirm: 'Scannen' }))) return;
    await this.job(async () => log('OBD-2', `Fahrzeugscan: ${await this.obd.scanVehicle()} Steuergeräte antworten`));
  }
  saveScan() {
    return this.job(async () => {
      if (!project.ready) throw new Error('Erst einen Ordner öffnen');
      const name = `fahrzeug-${this.stamp()}.scan.diag.json`;
      await project.write(name, this.obd.scanText());
      log('OBD-2', `Gespeichert: ${name} (enthält die Fahrgestellnummer)`);
    });
  }
  private stamp() { return new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-'); }

  private async change(s: VehicleSetting, wert: 0 | 1) {
    await this.job(async () => {
      if (!project.ready) throw new Error('Erst einen Ordner öffnen: Der alte Wert wird dort gesichert');
      const c = await this.obd.prepareSetting(s, wert);
      if (hexBytes(c.alt) === hexBytes(c.neu)) { log('OBD-2', `${s.name}: steht schon auf „${s.werte[wert]}“`); return; }
      if (!(await confirmDialog({ title: 'Einstellung schreiben?', message: `${s.name} → „${s.werte[wert]}“. Dienst 2E, Kennung ${hex(s.did!, 4)}, an ${hex(c.tx, 3)}h auf ${this.obd.channel}. Alt: ${hexBytes(c.alt)}, neu: ${hexBytes(c.neu)}. Der alte Wert wird vorher im Projekt gesichert.`, confirm: 'Schreiben', danger: true }))) return;
      const name = `sicherung-${hex(c.tx, 3)}-${hex(s.did!, 4)}-${this.stamp()}.json`;
      await project.write(name, JSON.stringify({ fahrzeug: this.obd.vehicle?.name, einstellung: s.name, anfrage: `0x${hex(c.tx, 3)}`, kennung: hex(s.did!, 4), alt: hexBytes(c.alt), neu: hexBytes(c.neu) }, null, 2) + '\n');
      log('OBD-2', `Alter Wert gesichert: ${name}`);
      await this.obd.writeSetting(c);
    });
  }

  private ecuTable() {
    const o = this.obd;
    if (!o.ecus.length) return html`<div class="co-hint">${this.session.running ? 'Reiter „OBD-2“ ▸ Steuergeräte suchen.' : 'Erst CAN ▸ Start, dann Reiter „OBD-2“ ▸ Steuergeräte suchen.'} Ohne Fahrzeug: Reiter „OBD-2“ ▸ Virtuelles Fahrzeug.</div>`;
    return html`<table class="log-table ob-ecus"><thead><tr><th>Steuergerät</th><th>Name</th><th>Fahrgestellnummer</th><th>Kalibrierung</th><th>Messwerte</th></tr></thead>
      <tbody>${o.ecus.map(e => html`<tr><td class="can-data">${hex(e.rx, 3)}h</td><td>${e.name || '–'}</td><td class="can-data">${e.vin || '–'}</td><td>${e.calibration.join(', ') || '–'}</td><td>${e.pids.length}</td></tr>`)}</tbody></table>`;
  }

  private dtcTable() {
    const rows = this.obd.ecus.flatMap(e => (e.dtcs ?? []).map(d => ({ e, d }))), read = this.obd.ecus.some(e => e.dtcs);
    return html`<h4>Fehlerspeicher</h4>${!read ? html`<div class="co-off">noch nicht gelesen</div>` : !rows.length ? html`<div class="co-ok">keine Fehler</div>` : html`<table class="log-table ob-dtcs"><thead><tr><th>Von</th><th>Code</th><th>Art</th><th>Bereich</th></tr></thead>
      <tbody>${rows.map(({ e, d }) => html`<tr><td class="can-data">${hex(e.rx, 3)}h</td><td><b>${d.code}</b></td><td>${d.art}</td><td>${d.text}</td></tr>`)}</tbody></table>`}`;
  }

  private freezeTable() {
    const n = (v: number) => v.toLocaleString('de-DE', { maximumFractionDigits: 2 }), read = this.obd.ecus.filter(e => e.freeze !== undefined);
    if (!read.length) return nothing;
    return html`<h4>Momentaufnahme</h4>${read.map(e => !e.freeze ? html`<div class="co-off">${hex(e.rx, 3)}h: keine gespeichert</div>` : html`<div>${hex(e.rx, 3)}h, zu <b>${e.freeze.code}</b> ${e.freeze.text}</div>
      <table class="log-table ob-freeze"><tbody>${e.freeze.values.map(v => html`<tr><td class="can-data">${hex(v.pid)}</td><td>${v.name}</td>
        ${v.value === undefined ? html`<td class="can-data" colspan="2" title="Formel nicht belegt: Rohbytes">${v.raw}</td>` : html`<td class="ob-value">${n(v.value)}</td><td>${v.unit}</td>`}</tr>`)}</tbody></table>`)}`;
  }

  private monitorTable() {
    const n = (v: number) => v.toLocaleString('de-DE', { maximumFractionDigits: 4 }), rows = this.obd.ecus.flatMap(e => (e.monitors ?? []).map(m => ({ e, m })));
    if (!this.obd.ecus.some(e => e.monitors)) return nothing;
    return html`<h4>Überwachung</h4>${!rows.length ? html`<div class="co-off">keine Werte</div>` : html`<table class="log-table ob-monitors"><thead><tr><th>Von</th><th>Überwachung</th><th>Prüfung</th><th>Wert</th><th>Min</th><th>Max</th><th></th><th></th></tr></thead>
      <tbody>${rows.map(({ e, m }) => html`<tr title=${`Antwort: ${m.raw}`}><td class="can-data">${hex(e.rx, 3)}h</td><td>${m.monitor}</td><td>${m.test}</td><td class="ob-value">${n(m.value)}</td><td>${n(m.min)}</td><td>${n(m.max)}</td>
        <td>${m.scaled ? m.unit : html`<span class="co-off" title="Skalierung ${hex(m.uas)}h nicht belegt: Rohwerte">roh</span>`}</td><td class=${m.ok ? 'co-ok' : 'co-warn'}>${m.ok ? 'in Ordnung' : 'außerhalb'}</td></tr>`)}</tbody></table>`}`;
  }

  private liveTable() {
    const o = this.obd, pids = o.available, sel = new Set(this.session.m?.obd?.pids);
    if (!pids.length) return nothing;
    const n = (v?: number) => v === undefined ? '' : v.toLocaleString('de-DE', { maximumFractionDigits: 2 });
    return html`<h4>Live-Daten</h4><table class="log-table ob-live"><thead><tr><th></th><th>PID</th><th>Messwert</th><th>Wert</th><th></th><th>Min</th><th>Max</th></tr></thead>
      <tbody>${pids.map(p => { const i = PIDS.get(p)!, v = o.live.get(p); return html`<tr>
        <td><input type="checkbox" title="Zyklisch lesen" .checked=${sel.has(p)} @change=${(e: Event) => { const on = (e.target as HTMLInputElement).checked; void this.set(x => { x.pids = on ? [...x.pids, p] : x.pids.filter(q => q !== p); }); }}></td>
        <td class="can-data">${hex(p)}</td><td>${i.name}</td><td class="ob-value">${n(v?.value)}</td><td>${i.einheit}</td><td>${n(v?.min)}</td><td>${n(v?.max)}</td></tr>`; })}</tbody></table>`;
  }

  private vehicleView() {
    const o = this.obd, cur = this.session.m?.obd?.vorlage ?? '', files = project.files.filter(f => f.toLowerCase().endsWith('.diag.json'));
    return html`<h4>Fahrzeug</h4>
      <select class="ob-vehicle" title="Fahrzeugvorlage: Steuergeräte, Kennungen, Einstellungen" @change=${(e: Event) => { const v = (e.target as HTMLSelectElement).value; void this.set(x => { x.vorlage = v; }); }}>
        <option value="" ?selected=${!cur}>ohne Vorlage</option>
        ${Object.entries(BUILTIN_VEHICLES).map(([k, b]) => html`<option value=${k} ?selected=${k === cur}>${b.label}</option>`)}
        ${files.map(f => html`<option value=${f} ?selected=${f === cur}>${f}</option>`)}</select>
      ${o.vehicle?.nurLesen ? html`<div class="co-warn">${o.vehicle.nurLesen}</div>` : nothing}
      ${o.scan.length ? html`<table class="log-table ob-scan"><thead><tr><th>Adr.</th><th>Steuergerät</th><th>Kennung</th><th>Zustand</th><th>Gelesen</th><th>Fehler</th></tr></thead>
        <tbody>${o.scan.map(s => html`<tr><td>${s.adresse || 'neu'}</td><td>${s.name}</td><td class="can-data">${hex(s.tx, 3)}/${hex(s.rx, 3)}</td><td class=${s.status === 'antwortet' ? 'co-ok' : 'co-off'}>${s.status}</td>
          <td>${s.werte.map(w => html`<div title=${w.name}>${hex(w.did, 4)}: ${w.text}</div>`)}</td><td>${s.dtcs?.map(d => html`<div title=${d.text}>${d.code} ${d.art}</div>`)}</td></tr>`)}</tbody></table>` : nothing}
      ${o.vehicle?.settings.length ? html`<h4>Einstellungen</h4><table class="log-table ob-settings"><tbody>${o.vehicle.settings.map(s => { const no = settingBlocked(o.vehicle!, s); return html`<tr><td>${s.steuergeraet}</td><td>${s.name}</td>
        <td>${no ? html`<span class="co-off">${no}</span>` : ([1, 0] as const).filter(w => s.werte[w]).map(w => html`<button class="ui-btn" ?disabled=${!this.session.running || !!o.busy} @click=${() => void this.change(s, w)}>${s.werte[w]}</button> `)}</td></tr>`; })}</tbody></table>` : nothing}`;
  }

  render() {
    void this.tick;
    const o = this.obd, m = this.session.m;
    if (!m) return nothing;
    return html`<div class="co-bar"><label>Kanal <select title="Kanal am Diagnosestecker" @change=${(e: Event) => { const v = (e.target as HTMLSelectElement).value; void this.set(x => { x.kanal = v; }); }}>
        ${m.kanaele.map(c => html`<option value=${c.name} ?selected=${c.name === o.channel}>${c.name}</option>`)}</select></label>
        <span class="ob-busy">${o.busy ? `${o.busy} …` : o.connected ? `${o.ecus.length} Steuergerät(e) verbunden` : 'nicht verbunden'}</span></div>
      ${this.ecuTable()}
      <div class="ob-main"><div>${this.dtcTable()}${this.freezeTable()}${this.monitorTable()}${this.liveTable()}</div><div>${this.vehicleView()}</div></div>`;
  }
}
