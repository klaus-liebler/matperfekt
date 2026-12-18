// Bildschirm des ISOBUS Virtual Terminal (can/isobus-vt.ts): zeichnet die aktive Maske und nimmt Tasten, Knöpfe und Eingaben entgegen.
import { LitElement, html, nothing } from 'lit';
import { customElement, property, query, state } from 'lit/decorators.js';
import { confirmDialog, promptDialog } from '@klaus-liebler/ui-shell/shell/dialogs.ts';
import { log } from '../log';
import { hex } from '../can/diag-services';
import { KEY_SIZE, VT_SIZE, type VirtualTerminal, type WorkingSet } from '../can/isobus-vt';
import { caption, charsetOf, enteredNumber, formatNumber, numberOf, resolve, T, valueHolder, vtText, type VtObject } from '../hw/diag/vt-pool';
import { drawMask, GAP, keyColumns, type VtRegion } from '../ui/vt-draw';

@customElement('vt-panel')
export class VtPanel extends LitElement {
  @property({ attribute: false }) vt!: VirtualTerminal;
  /** Name eines Teilnehmers zu seiner Adresse */
  @property({ attribute: false }) label: (address: number) => string = a => `${hex(a)}h`;
  /** Zählt die Ansicht hoch, damit Zustände der Geräte nachziehen */
  @property({ attribute: false }) tick = 0;
  @query('canvas') private canvas?: HTMLCanvasElement;
  @state() private list?: { w: WorkingSet; o: VtObject; x: number; y: number };
  private regions: VtRegion[] = [];
  private drawn = '';
  private down?: { w: WorkingSet; id: number };
  private frame = 0;

  protected createRenderRoot() { return this; }
  connectedCallback() { super.connectedCallback(); const loop = () => { this.paint(); this.frame = requestAnimationFrame(loop); }; this.frame = requestAnimationFrame(loop); }
  disconnectedCallback() { super.disconnectedCallback(); cancelAnimationFrame(this.frame); this.up(true); }

  private paint() {
    const w = this.vt.shown, c = this.canvas, ratio = devicePixelRatio || 1;
    if (!w || !c) { this.drawn = ''; return; }
    const blink = Date.now() % 1000 < 600, key = `${w.address} ${w.revision} ${blink} ${w.focus} ${ratio}`;
    if (key === this.drawn) return;
    this.drawn = key;
    const mask = this.vt.maskOf(w), columns = keyColumns(w.objects, mask, VT_SIZE, KEY_SIZE), width = VT_SIZE + columns * (KEY_SIZE + GAP);
    if (c.width !== Math.round(width * ratio) || c.height !== Math.round(VT_SIZE * ratio)) { c.width = Math.round(width * ratio); c.height = Math.round(VT_SIZE * ratio); }
    const g = c.getContext('2d')!;
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.clearRect(0, 0, width, VT_SIZE);
    this.regions = drawMask(g, w.objects, mask, VT_SIZE, KEY_SIZE, { colourMap: w.colourMap, blink, focus: w.focus, held: new Set(w.held.keys()) });
  }

  private async job(f: () => unknown) { try { await f(); } catch (e) { log('Virtual Terminal', (e as Error).message, 'error'); } }
  private hit(e: PointerEvent) {
    const r = this.canvas!.getBoundingClientRect(), k = VT_SIZE / r.height, x = (e.clientX - r.left) * k, y = (e.clientY - r.top) * k;
    return [...this.regions].reverse().find(a => x >= a.x && x < a.x + a.width && y >= a.y && y < a.y + a.height);
  }
  private press(e: PointerEvent) {
    const w = this.vt.shown, r = this.hit(e);
    this.list = undefined;
    if (!w || !r || e.button) return;
    e.preventDefault();
    if (r.type === T.key || r.type === T.button) {
      this.canvas!.setPointerCapture(e.pointerId);
      this.down = { w, id: r.id };
      void this.job(() => this.vt.press(w.address, r.id));
    } else void this.input(w, w.objects.get(r.id)!, e);
  }
  private up(aborted = false) { const d = this.down; this.down = undefined; if (d) void this.job(() => this.vt.release(d.w.address, d.id, aborted)); }

  private async input(w: WorkingSet, o: VtObject, e: PointerEvent) {
    await this.job(async () => {
      const a = w.address, p = w.objects;
      if (o.type === T.inputBoolean) return this.vt.enterNumber(a, o.id, numberOf(p, o) ? 0 : 1);
      this.vt.focus(a, o.id, true);
      if (o.type === T.inputList) { const r = this.getBoundingClientRect(); this.list = { w, o, x: e.clientX - r.left, y: e.clientY - r.top }; return; }
      const num = (s: string) => Number(s.trim().replace(',', '.')), number = o.type === T.inputNumber, plain = { ...o, f: { ...o.f, options: 0 } };
      const size = valueHolder(p, o).f.length ?? valueHolder(p, o).bytes.length;
      const text = await promptDialog({
        title: 'Eingabe am Terminal', label: number ? `${formatNumber(plain, o.f.min)} bis ${formatNumber(plain, o.f.max)}` : `Text, höchstens ${size} Zeichen`,
        value: number ? formatNumber(plain, numberOf(p, o)) : vtText(valueHolder(p, o).bytes, charsetOf(p, o)).trimEnd(), confirm: 'Übernehmen',
        validate: s => { if (!number) return s.length <= size ? null : `Höchstens ${size} Zeichen`; if (!s.trim()) return 'Zahl erwartet'; try { enteredNumber(o, num(s)); return null; } catch (x) { return (x as Error).message; } },
      });
      if (text == null) { this.vt.escape(a, o.id); return; }
      if (number) await this.vt.enterNumber(a, o.id, enteredNumber(o, num(text))); else await this.vt.enterText(a, o.id, text);
      this.vt.focus(a, o.id, false);
    });
  }
  private choose(i: number) {
    const l = this.list; this.list = undefined;
    if (l) void this.job(async () => { if (i < 0) this.vt.escape(l.w.address, l.o.id); else { await this.vt.enterNumber(l.w.address, l.o.id, i); this.vt.focus(l.w.address, l.o.id, false); } });
  }

  render() {
    const sets = [...this.vt.sets.values()], w = this.vt.shown, l = this.list;
    return html`<div class="vt-sets">${sets.map(s => html`<button class="ui-btn ${s === w ? 'vt-on' : ''}" ?disabled=${s.state !== 'aktiv'} title=${s.warnings.length ? `${s.warnings.length} Verweise ins Leere, z. B.: ${s.warnings[0]}` : ''} @click=${() => this.vt.select(s.address)}>${this.label(s.address)}${s.state === 'aktiv' ? '' : `: ${s.state === 'lädt Masken' ? `lädt Masken, ${Math.round(s.upload.reduce((n, u) => n + u.length, 0) / 1024)} KB` : s.state}`}</button>`)}</div>
      ${w ? html`<canvas aria-label="Maske des Geräts" @pointerdown=${(e: PointerEvent) => this.press(e)} @pointerup=${() => this.up()} @pointercancel=${() => this.up(true)}></canvas>` : html`<div class="co-hint">Wartet auf Geräte mit eigener Bedienmaske …</div>`}
      ${l ? html`<div class="vt-list" style="left:${l.x}px;top:${l.y}px">${l.o.items.map((id, i) => { const x = resolve(l.w.objects, id); return x ? html`<button class="ui-btn" @click=${() => this.choose(i)}>${caption(l.w.objects, x) || `Eintrag ${i + 1}`}</button>` : nothing; })}<button class="ui-btn" @click=${() => this.choose(-1)}>Abbrechen</button></div>` : nothing}`;
  }
}
/** Nachfrage vor dem Start: Danach wirkt jeder Druck sofort, wie am Terminal in der Kabine */
export const confirmVt = (channel: string) => confirmDialog({ title: 'Virtual Terminal starten?', message: `MatPerfekt meldet sich an ${channel} als Virtual Terminal; die Geräte laden ihre Bedienmasken hoch. Danach wirkt jeder Druck auf eine Taste der Maske sofort am Gerät, ohne weitere Nachfrage: Es kann sich bewegen oder Stoffe ausbringen. Vorher horcht MatPerfekt bis zu 5 s, ob schon ein Terminal am Bus ist.`, confirm: 'Starten' });
