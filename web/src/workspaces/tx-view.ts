// Ansicht „Senden“ der CAN-Messung (docs/can-signale.md): Sendeliste mit Bytes oder DBC-Signalen. Logik in can/txlist.ts.
import { LitElement, html, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { live } from 'lit/directives/live.js';
import { log } from '../log';
import type { CanSession } from '../can/session';
import type { Measurement, TxRow } from '../can/measurement';
import { activeSignals, signalRange, txPreview } from '../can/txlist';
import type { ViewSignal } from '../hw/dbc-view';

const MANUAL = '123#DEADBEEF';
const num = (s: string) => Number(s.trim().replace(',', '.'));

@customElement('tx-view')
export class TxView extends LitElement {
  @property({ attribute: false }) session!: CanSession;
  @property({ attribute: false }) edit!: (change: (m: Measurement) => void) => Promise<void>;
  @state() private tick = 0;
  private timer = 0;
  private onKey = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.altKey || e.metaKey || e.repeat || !this.session.running || this.offsetParent === null) return;
    // Tippen in Feldern und offene Dialoge senden nichts
    const at = e.composedPath()[0];
    if (at instanceof HTMLElement && (at.isContentEditable || /^(INPUT|SELECT|TEXTAREA|BUTTON)$/.test(at.tagName)) || document.querySelector('dialog[open]')) return;
    if (this.session.tx.key(e.key)) { e.preventDefault(); this.tick++; }
  };

  protected createRenderRoot() { return this; }
  connectedCallback() { super.connectedCallback(); this.timer = window.setInterval(() => this.tick++, 250); document.addEventListener('keydown', this.onKey); }
  disconnectedCallback() { super.disconnectedCallback(); clearInterval(this.timer); document.removeEventListener('keydown', this.onKey); }

  addRow() { return this.edit(m => { m.sendeliste = [...(m.sendeliste ?? []), { kanal: m.kanaele[0]?.name ?? '', botschaft: MANUAL, zyklusMs: 100, aktiv: true }]; }); }
  toggleCyclic() {
    const t = this.session.tx;
    try { if (t.cyclic) t.stop(); else t.start(); } catch (e) { log('CAN', (e as Error).message, 'error'); }
  }

  private set(i: number, patch: Partial<TxRow>) { return this.edit(m => { const r = m.sendeliste![i]; Object.assign(r, patch); for (const k of Object.keys(patch) as (keyof TxRow)[]) if (patch[k] === undefined) delete r[k]; }); }
  private setSignal(i: number, name: string, v: number | undefined) {
    return this.edit(m => { const s = { ...m.sendeliste![i].signale }; if (v === undefined) delete s[name]; else s[name] = v; m.sendeliste![i].signale = s; });
  }
  private async send(i: number) {
    try { await this.session.tx.sendRow(i); } catch (e) { log('CAN', (e as Error).message, 'error'); }
    this.tick++;
  }

  private signal(row: TxRow, i: number, s: ViewSignal) {
    const v = row.signale?.[s.name], r = signalRange(s);
    const range = r ? `${r.min} … ${r.max}${s.unit ? ` ${s.unit}` : ''}` : '';
    if (s.values.size) {
      const raw = v === undefined ? 0 : Math.round((v - s.offset) / s.factor), options = new Map(s.values);
      if (!options.has(raw)) options.set(raw, '');
      return html`<label title=${range}>${s.name} <select @change=${(e: Event) => void this.setSignal(i, s.name, Number((e.target as HTMLSelectElement).value) * s.factor + s.offset)}>
        ${[...options].sort((a, b) => a[0] - b[0]).map(([k, t]) => html`<option value=${k} .selected=${k === raw}>${t ? `${t} (${k})` : k}</option>`)}</select></label>`;
    }
    return html`<label title=${range}>${s.name} <input class="tx-num" data-signal=${s.name} .value=${live(String(v ?? s.offset).replace('.', ','))}
      @change=${(e: Event) => { const t = (e.target as HTMLInputElement).value, x = num(t); if (!t.trim()) void this.setSignal(i, s.name, undefined); else if (Number.isFinite(x)) void this.setSignal(i, s.name, x); else this.tick++; }}> ${s.unit}</label>`;
  }

  private row(row: TxRow, i: number) {
    const s = this.session, st = s.tx.state[i], msgs = s.dbc.messages(row.kanal), raw = row.botschaft.includes('#'), msg = raw ? undefined : msgs.find(m => m.name === row.botschaft);
    const p = txPreview(row, s.dbc, st?.count ?? 0), err = p.error ?? st?.error;
    const val = (e: Event) => (e.target as HTMLInputElement).value;
    return html`<tr class="tx-row">
        <td><input type="checkbox" title="Bei „Zyklisch senden“ dabei" .checked=${live(row.aktiv)} @change=${(e: Event) => void this.set(i, { aktiv: (e.target as HTMLInputElement).checked })}></td>
        <td><select title="Kanal" @change=${(e: Event) => void this.set(i, { kanal: val(e) })}>${s.m!.kanaele.map(c => html`<option .selected=${c.name === row.kanal}>${c.name}</option>`)}</select></td>
        <td>${msgs.length || !raw ? html`<select class="tx-msg" title="Bytes von Hand oder Botschaft aus der DBC" @change=${(e: Event) => { const v = val(e); void this.set(i, { botschaft: v || MANUAL, signale: undefined }); }}>
            <option value="" .selected=${raw}>Bytes</option>${!raw && !msg ? html`<option value=${row.botschaft} .selected=${true}>${row.botschaft} (fehlt)</option>` : nothing}
            ${msgs.map(m => html`<option value=${m.name} .selected=${m === msg}>${m.name}</option>`)}</select>` : nothing}
          ${raw ? html`<input class="can-send tx-raw" .value=${live(row.botschaft)} title="Wie candump: Kennung#Daten, 29 Bit mit 8 Ziffern, 123#R, CAN FD 123##1Daten"
            @change=${(e: Event) => { const v = val(e).trim(); void this.set(i, { botschaft: v.includes('#') ? v : `${v}#` }); }}>` : nothing}</td>
        <td><input class="tx-num" .value=${live(String(row.zyklusMs))} title="Zyklus in ms, ab 5; 0: nur von Hand" @change=${(e: Event) => { const v = num(val(e)); if (Number.isFinite(v) && v >= 0) void this.set(i, { zyklusMs: v && Math.max(5, v) }); else this.tick++; }}> ms</td>
        <td><input class="tx-small" maxlength="1" .value=${live(row.taste ?? '')} title="Taste, die diese Zeile sendet" @change=${(e: Event) => void this.set(i, { taste: val(e).trim() || undefined })}></td>
        <td><input class="tx-small" .value=${live(String(row.zaehlerByte ?? ''))} title="Nummer des Bytes (ab 0), das mit jeder Botschaft hochzählt" @change=${(e: Event) => { const t = val(e).trim(), v = num(t); if (!t) void this.set(i, { zaehlerByte: undefined }); else if (Number.isInteger(v) && v >= 0 && v < 64) void this.set(i, { zaehlerByte: v }); else this.tick++; }}></td>
        <td><input type="checkbox" title="Datenbytes zufällig" .checked=${live(!!row.zufall)} @change=${(e: Event) => void this.set(i, { zufall: (e.target as HTMLInputElement).checked || undefined })}></td>
        <td class="can-data">${row.zufall ? 'zufällig' : p.text}</td>
        <td class="tx-count">${st?.count ?? 0}</td>
        <td><button class="ui-btn" ?disabled=${!s.running || !!p.error} @click=${() => void this.send(i)}>Senden</button>
          <button class="ui-btn" title="Zeile entfernen" @click=${() => void this.edit(m => { m.sendeliste!.splice(i, 1); })}>✕</button></td></tr>
      ${msg ? html`<tr class="tx-signals"><td></td><td colspan="9">${activeSignals(msg, row.signale).map(x => this.signal(row, i, x))}</td></tr>` : nothing}
      ${err ? html`<tr><td></td><td colspan="9" class="co-bad">${err}</td></tr>` : nothing}`;
  }

  render() {
    void this.tick;
    const rows = this.session.m?.sendeliste ?? [];
    if (!rows.length) return html`<div class="co-hint">Reiter „Senden“ ▸ Neue Zeile. Mit einer DBC am Kanal lassen sich Botschaften und Signalwerte wählen.</div>`;
    return html`<div class="tx-list"><table class="log-table"><thead><tr><th>aktiv</th><th>Kanal</th><th>Botschaft</th><th>Zyklus</th><th>Taste</th><th>Zähler</th><th>Zufall</th><th>nächste Daten</th><th>gesendet</th><th></th></tr></thead>
      <tbody>${rows.map((r, i) => this.row(r, i))}</tbody></table></div>`;
  }
}
