// Diagramme aus Skripten und Befehlen. Steht neben dem Skript und im Panel unten.
// „Messen“ legt in jedes Teilbild zwei Messlinien zum Ziehen; darunter stehen die Werte an den Linien und die
// Statistik über den Bereich dazwischen (dieselbe Tabelle wie im Scope-Fenster).
// Zeichnen (ui/draw-tools.ts): Geraden und Tangenten mit Schnittpunkten, je Diagramm gemerkt (auch über einen neuen Lauf,
// solange Nummer und Titel gleich bleiben); PNG und SVG mit den Zeichnungen.
// Darüber steht der Versuchsbereich (experiment/area.ts, wie in den Tutorials): Bedienelemente, Messwerte, Linienschreiber,
// Animationsflächen von Skripten mit Interact oder Live; Griffe (Handle) lassen sich in den Diagrammen ziehen.
import { LitElement, html, nothing } from 'lit';
import { customElement, property, queryAll } from 'lit/decorators.js';
import { scripts } from '../script/engine';
import type { Axes, Figure } from '../script/host';
import { measureTable } from '../ui/measure-table';
import { drawPlot, type Plotted } from '../ui/scope';
import { axesOptions, figureTop, is3d, paintFigure, seriesOf, titleFont } from '../ui/figure-render';
import { resolveStyle, STYLE_EXT, type PlotStyle } from '../ui/plot-style';
import { styleFor, subscribeStyles } from '../ui/style-store';
import { chooseStyle } from '../ui/style-dialog';
import { isPlain, richBox } from '../ui/mathtext';
import { DrawTools } from '../ui/draw-tools';
import { paintDrawings, type Drawing } from '../ui/drawings';
import { saveImage } from '../ui/export-image';
import { ExperimentArea } from '../experiment/area';
import { toolIcon } from '../ui/tool-icons';


/** Hintergrund und Schriftfarbe eines Diagramms mit Stil (dunkler Stil: das ganze Feld dunkel) */
const figBack = (st: PlotStyle | null) => { const t = resolveStyle(st), bg = t.background ?? (st && t.dark ? '#11151c' : ''); return bg ? `background: ${bg}; color: ${t.text}; ` : ''; };

/** Beschriftung der x-Achse nach Zeit in Sekunden? Dann zeigt die Tabelle auch 1/Δt. */
const isTime = (xlabel: string) => /^\s*(t|zeit|time)\b|\(s\)|\bin s\b|\[s\]/i.test(xlabel);

/** Zeichnungen je Diagramm, gemeinsam für alle Ansichten (neben dem Skript, Panel unten, abgedocktes Fenster) */
const sharedDrawings = new Map<string, Drawing[][]>();
/** Abgedockte Diagramme (Nummer → Browserfenster) */
const undocked = new Map<number, Window>();
/** Im Plotfenster gewählter Stil je Diagramm (Schlüssel wie bei den Zeichnungen): Pfad im Projekt; null: ohne Stil */
const chosenStyles = new Map<string, string | null>();
const refreshAll = () => {
  document.querySelectorAll<ScriptFigures>('script-figures').forEach(e => e.requestUpdate());
  for (const w of undocked.values()) w.document.querySelectorAll<ScriptFigures>('script-figures').forEach(e => e.requestUpdate());
};
subscribeStyles(refreshAll);

@customElement('script-figures')
export class ScriptFigures extends LitElement {
  @queryAll('.sa-fig') private figEls!: NodeListOf<HTMLElement>;
  private unsubscribe?: () => void;
  private ro = new ResizeObserver(() => this.draw());
  /** Neue Diagramme (neuer Lauf) sind neue Objekte: Messlinien fangen dann von vorn an */
  private measuring = new WeakSet<Figure>();
  private cursors = new WeakMap<Axes, [number, number]>();
  private plotted = new WeakMap<Axes, Plotted>();
  /** Zeichnungen je Diagramm (Nummer und Titel), je Teilbild */
  private drawings = sharedDrawings;
  /** Nur dieses Diagramm zeigen (abgedocktes Fenster); −1: alle, die nicht abgedockt sind */
  @property({ type: Number }) only = -1;
  private tools = new WeakMap<Figure, DrawTools>();
  /** Zeichnungen gehören zu Diagrammnummer, Bildtitel und den Titeln der Teilbilder (ein anderes Skript mit gleicher Nummer erbt sie nicht) */
  key(f: Figure) { return `${scripts.figures.indexOf(f)}|${f.title}|${f.axes.map(a => a.title).join('|')}`; }
  /** Pfad des Stils: im Plotfenster gewählt, sonst aus dem Skript (Plotstyle); null: ohne Stil */
  stylePath(f: Figure): string | null {
    const k = this.key(f);
    return chosenStyles.has(k) ? chosenStyles.get(k)! : f.stylePath ?? null;
  }
  /** Stil des Diagramms; Dateien im Editor wirken sofort (style-store.ts) */
  styleOf(f: Figure): PlotStyle | null {
    const k = this.key(f);
    if (chosenStyles.has(k)) { const p = chosenStyles.get(k); return p ? styleFor(p) ?? null : null; }
    return (f.stylePath?.toLowerCase().endsWith(STYLE_EXT) ? styleFor(f.stylePath) : undefined) ?? f.style ?? null;
  }
  /** Dialog „Stil“: Auswahl wirkt sofort, Abbrechen stellt den vorigen Zustand her */
  async pickStyle(f: Figure) {
    const k = this.key(f), had = chosenStyles.has(k), before = chosenStyles.get(k);
    const path = this.stylePath(f), current = path?.toLowerCase().endsWith(STYLE_EXT) ? path : undefined;
    const r = await chooseStyle(this.ownerDocument, current, c => { chosenStyles.set(k, c ? c.path : null); refreshAll(); });
    if (r === undefined) { if (had) chosenStyles.set(k, before!); else chosenStyles.delete(k); }
    refreshAll();
  }

  /** Werkzeuge des Diagramms f */
  toolsOf(f: Figure): DrawTools {
    let t = this.tools.get(f);
    if (!t) {
      t = new DrawTools({
        axes: canvas => {
          const a = f.axes[Number(canvas.dataset.axis)], p = a && this.plotted.get(a);
          return p ? [{ index: Number(canvas.dataset.axis), plotted: p, curves: seriesOf(a), guides: a.lines }] : [];
        },
        get: () => this.drawings.get(this.key(f)) ?? [],
        set: d => { this.drawings.set(this.key(f), d); this.requestUpdate(); },
        redraw: () => { this.draw(); this.requestUpdate(); },
      });
      this.tools.set(f, t);
    }
    return t;
  }

  /** Versuchsbereich (Interact, Live, Strip, Scene) über den Diagrammen, gemeinsam mit den Tutorials */
  private exp?: ExperimentArea;

  protected createRenderRoot() { return this; }
  connectedCallback() {
    super.connectedCallback();
    this.unsubscribe = scripts.subscribe(() => this.requestUpdate());
    this.ro.observe(this);
    if (this.only < 0) this.exp ??= new ExperimentArea(scripts.ui, { figures: false, compact: true });
  }
  disconnectedCallback() { super.disconnectedCallback(); this.unsubscribe?.(); this.ro.disconnect(); this.exp?.stop(); }
  protected updated() {
    const slot = this.querySelector('.sa-exp');
    if (this.exp && slot && this.exp.el.parentElement !== slot) { slot.append(this.exp.el); this.exp.sync(); }
    if (this.exp && (scripts.ui.live || scripts.ui.items.length)) this.exp.loop();
    this.draw();
  }

  private draw() {
    this.figEls?.forEach(el => {
      const i = Number(el.dataset.fig);
      // Überschrift mit Formeln (Sgtitle(…, "latex")) auf einer eigenen Canvas
      const tc = el.querySelector<HTMLCanvasElement>('canvas.sa-fig-title'), f = scripts.figures[i];
      if (tc && f) {
        const dpr = devicePixelRatio || 1, w = tc.clientWidth, h = tc.clientHeight;
        tc.width = w * dpr; tc.height = h * dpr;
        const g = tc.getContext('2d')!; g.scale(dpr, dpr);
        const st = this.styleOf(f), t = resolveStyle(st);
        g.font = titleFont(st); g.fillStyle = st ? t.text : getComputedStyle(tc).color || '#334';
        const b = richBox(g, f.title, f.interpreter); b.draw(g, 2, Math.max(17, Math.ceil(b.a + 6)));
      }
    });
    this.figEls?.forEach(el => el.querySelectorAll<HTMLCanvasElement>('canvas[data-axis]').forEach((c, k) => {
      const i = Number(el.dataset.fig);
      const a = scripts.figures[i]?.axes[k];
      if (!a) return;
      const p = drawPlot(c, seriesOf(a), axesOptions(a, { cursors: this.cursors.get(a), style: this.styleOf(scripts.figures[i]) }));
      if (p) { this.plotted.set(a, p); this.toolsOf(scripts.figures[i]).paint(c.getContext('2d')!, k, p, seriesOf(a), { guides: a.lines, xUnit: isTime(a.xlabel) ? ' s' : '', style: this.styleOf(scripts.figures[i]) }); }
    }));
  }

  private figEl(i: number) { return [...(this.figEls ?? [])].find(e => Number(e.dataset.fig) === i); }

  /** Figure als Datei: Größe wie auf dem Bildschirm, mit Zeichnungen (ohne Griffe), PNG in doppelter Pixeldichte */
  private save(f: Figure, kind: 'png' | 'svg' | 'pdf', el: HTMLElement) {
    const canvases = [...el.querySelectorAll('canvas[data-axis]')], width = el.getBoundingClientRect().width;
    const cell = canvases.length ? canvases[0].clientHeight / (f.axes[0]?.rowSpan ?? 1) : 300;
    const d = this.drawings.get(this.key(f)) ?? [], style = this.styleOf(f);
    return saveImage(kind, f.title || f.axes[0]?.title || '', width, figureTop(f, style) + cell * f.rows,
      g => paintFigure(g, f, width, cell, (k, p, a) => paintDrawings(g, p, d[k] ?? [], seriesOf(a), { guides: a.lines, xUnit: isTime(a.xlabel) ? ' s' : '', style }), style));
  }

  /** Messlinien an oder aus; neu gesetzt bei einem und zwei Dritteln des sichtbaren Bereichs (bei log. Achse geometrisch) */
  private measure(f: Figure) {
    if (this.measuring.has(f)) { this.measuring.delete(f); f.axes.forEach(a => this.cursors.delete(a)); }
    else {
      this.measuring.add(f);
      for (const a of f.axes) {
        const p = this.plotted.get(a);
        if (!p) continue;
        const [lo, hi] = p.xlim, at = (q: number) => (p.log ? lo * (hi / lo) ** q : lo + (hi - lo) * q);
        this.cursors.set(a, [at(1 / 3), at(2 / 3)]);
      }
    }
    this.requestUpdate();
  }

  /** Zieht einen Griff (Interact) oder die nähere Messlinie im Teilbild a. */
  private grab(e: MouseEvent, a: Axes) {
    if (is3d(a) && !e.button) { this.rotate(e, a); return; }
    const c = this.cursors.get(a), p = this.plotted.get(a), canvas = e.currentTarget as HTMLCanvasElement;
    if (p && !e.button && a.handles?.length && this.drag(e, a, p, canvas)) return;
    const f = scripts.figures.find(x => x.axes.includes(a));
    if (f && this.toolsOf(f).down(e, canvas)) return;
    if (!c || !p || e.button) return;
    e.preventDefault();
    const at = (ev: MouseEvent) => p.x(ev.clientX - canvas.getBoundingClientRect().left), scale = (v: number) => (p.log ? Math.log10(v) : v);
    const i = Math.abs(scale(at(e)) - scale(c[0])) <= Math.abs(scale(at(e)) - scale(c[1])) ? 0 : 1;
    const set = (ev: MouseEvent) => { const n = [...this.cursors.get(a)!] as [number, number]; n[i] = at(ev); this.cursors.set(a, n); this.requestUpdate(); };
    set(e);
    const w = canvas.ownerDocument.defaultView!, up = () => { w.removeEventListener('mousemove', set); w.removeEventListener('mouseup', up); };
    w.addEventListener('mousemove', set);
    w.addEventListener('mouseup', up);
  }

  /** 3D-Diagramm drehen (wie rotate3d): waagrecht der Azimut, senkrecht die Elevation */
  private rotate(e: MouseEvent, a: Axes) {
    e.preventDefault();
    const [az0, el0] = a.view ?? [-37.5, 30], x0 = e.clientX, y0 = e.clientY;
    const move = (ev: MouseEvent) => {
      a.view = [Math.round(az0 - (ev.clientX - x0) * 0.5), Math.round(Math.max(-90, Math.min(90, el0 + (ev.clientY - y0) * 0.5)))];
      this.draw();
    };
    const w = (e.currentTarget as HTMLElement).ownerDocument.defaultView!, up = () => { w.removeEventListener('mousemove', move); w.removeEventListener('mouseup', up); };
    w.addEventListener('mousemove', move);
    w.addEventListener('mouseup', up);
  }

  /** Griff in der Nähe des Mauszeigers ziehen; true: es gab einen */
  private drag(e: MouseEvent, a: Axes, p: Plotted, canvas: HTMLCanvasElement): boolean {
    const r = canvas.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
    const hit = (a.handles ?? []).map(h => ({ h, d: Math.hypot(p.px(h.x) - mx, p.py(h.y) - my) })).sort((x, y) => x.d - y.d)[0];
    if (!hit || hit.d > 16) return false;
    e.preventDefault();
    const w = canvas.ownerDocument.defaultView!;
    const move = (ev: MouseEvent) => {
      const rr = canvas.getBoundingClientRect();
      hit.h.x = p.x(ev.clientX - rr.left);
      hit.h.y = p.y(ev.clientY - rr.top);
      scripts.ui.set(hit.h.id, [hit.h.x, hit.h.y]);
      this.draw();
    };
    const up = () => { w.removeEventListener('mousemove', move); w.removeEventListener('mouseup', up); };
    w.addEventListener('mousemove', move);
    w.addEventListener('mouseup', up);
    return true;
  }

  private renderMeasure(f: Figure) {
    if (!this.measuring.has(f)) return nothing;
    return html`<div class="sa-fig-measure">${f.axes.map((a, k) => {
      const c = this.cursors.get(a);
      if (!c || !a.series.length) return nothing;
      const pal = resolveStyle(this.styleOf(f)).series;
      const series = a.series.map((s, j) => ({ label: s.label || `Linie ${j + 1}`, x: s.x, y: s.y, color: s.color ?? pal[j % pal.length] }));
      return html`${f.axes.length > 1 ? html`<h5>${a.title || `Teilbild ${k + 1}`}</h5>` : nothing}
        ${measureTable(series, c, { time: isTime(a.xlabel), xlabel: isTime(a.xlabel) ? undefined : a.xlabel || undefined, log: a.xscale === 'log', unit: isTime(a.xlabel) ? ' s' : '' })}`;
    })}</div>`;
  }

  /** Diagramm Nummer i in einem eigenen Browserfenster zeigen (zweiter Bildschirm); es läuft bei jedem Skriptlauf mit */
  undock(i: number) {
    const f = scripts.figures[i], el = this.figEls ? [...this.figEls].find(e => Number(e.dataset.fig) === i) : undefined;
    const r = el?.getBoundingClientRect(), p = window.open('', '', `popup,width=${Math.round(Math.max(480, r?.width ?? 640))},height=${Math.round(Math.max(360, (r?.height ?? 360) + 60))}`);
    if (!p || !f) return;
    p.document.title = f.title || f.axes[0]?.title || `Diagramm ${i + 1}`;
    for (const s of document.querySelectorAll('style, link[rel=stylesheet]')) {
      const copy = p.document.importNode(s, true);
      if (s instanceof HTMLLinkElement) copy.setAttribute('href', s.href);
      p.document.head.append(copy);
    }
    p.document.body.style.margin = '0';
    const fig = document.createElement('script-figures') as ScriptFigures;
    fig.only = i; fig.className = 'sa-figs sa-popup';
    p.document.body.append(fig);
    undocked.set(i, p);
    p.addEventListener('resize', () => fig.requestUpdate());
    // Fenster zu (auch über „Andocken“): Diagramm wieder hier
    p.addEventListener('pagehide', () => { if (undocked.get(i) === p) undocked.delete(i); fig.remove(); refreshAll(); });
    window.addEventListener('pagehide', () => p.close(), { once: true });
    refreshAll();
  }

  render() {
    const list = scripts.figures.map((f, i) => ({ f, i })).filter(({ i }) => (this.only >= 0 ? i === this.only : true));
    if (this.only >= 0 && !list.length) return html`<p class="hint">Diagramm ${this.only + 1} gibt es nach diesem Lauf nicht mehr.</p>`;
    const dockButton = (i: number) => html`<button class="sa-fig-tool has-icon" title=${this.only >= 0 ? 'Andocken: Fenster schließen, das Diagramm steht wieder neben dem Skript' : 'Abdocken: eigenes Browserfenster, etwa für den zweiten Bildschirm; läuft bei jedem Skriptlauf mit'}
      @click=${() => (this.only >= 0 ? this.ownerDocument.defaultView?.close() : this.undock(i))}>${toolIcon(this.only >= 0 ? 'Andocken' : 'Abdocken')}${this.only >= 0 ? 'Andocken' : 'Abdocken'}</button>`;
    return html`${this.only >= 0 ? nothing : html`<div class="sa-exp"></div>`}${scripts.figures.length || scripts.ui.visible ? nothing : html`<p class="hint">Diagramme aus Skripten und Befehlen erscheinen hier.</p>`}${list.map(({ f, i }) => this.only < 0 && undocked.has(i) ? html`
      <p class="hint sa-fig-away">Diagramm ${i + 1}${f.title ? ` „${f.title}“` : ''} ist in einem eigenen Fenster. <button class="sa-fig-tool" @click=${() => undocked.get(i)?.close()}>Andocken</button></p>` : html`
      <div class="sa-fig-tools">
          <button class=${`sa-fig-tool has-icon${this.measuring.has(f) ? ' on' : ''}`} title="Messen: zwei Messlinien zum Ziehen, mit Werten und Statistik dazwischen" @click=${() => this.measure(f)}>${toolIcon('Messen')}Messen</button>
          ${this.toolsOf(f).toolbar('sa-fig-tool', () => this.figEl(i)?.querySelector<HTMLCanvasElement>('canvas[data-axis]') ?? undefined,
            kind => { const el = this.figEl(i); if (el) void this.save(f, kind, el); })}
          <button class=${`sa-fig-tool has-icon${this.stylePath(f) ? ' on' : ''}`} title=${`Stil: Plot-Style aus dem Projekt wählen (*.mpstyle.json, auch in Unterordnern)${this.stylePath(f) ? ` – jetzt: ${this.stylePath(f)}` : ''}`}
            @click=${() => void this.pickStyle(f)}>${toolIcon('Stil')}Stil</button>
          ${dockButton(i)}
        </div>
      <div class="sa-fig" data-fig=${i} data-style=${this.stylePath(f) ?? ''} style=${`${figBack(this.styleOf(f))}grid-template-rows: ${f.title ? 'auto ' : ''}repeat(${f.rows}, minmax(0, 1fr)); grid-template-columns: repeat(${f.cols}, minmax(0, 1fr)); height: ${figureTop(f, this.styleOf(f)) + Math.max(260, Math.min(4, f.rows) * 210)}px`}>
        ${!f.title ? nothing : isPlain(f.title, f.interpreter) ? html`<h4 style="grid-column: 1 / -1">${f.title}</h4>`
          : html`<canvas class="sa-fig-title" style=${`grid-column: 1 / -1; width: 100%; height: ${figureTop(f, this.styleOf(f))}px`}></canvas>`}
        ${f.axes.map((a, k) => html`<canvas tabindex="0" data-axis=${k} class=${this.measuring.has(f) ? 'measure' : ''} style=${`grid-row: ${a.row + 1 + (f.title ? 1 : 0)} / span ${a.rowSpan}; grid-column: ${a.col + 1} / span ${a.colSpan}`}
          @mousedown=${(e: MouseEvent) => this.grab(e, a)} @dblclick=${(e: MouseEvent) => this.toolsOf(f).dblclick(e, e.currentTarget as HTMLCanvasElement)}
          @mousemove=${(e: MouseEvent) => { const c = e.currentTarget as HTMLCanvasElement; c.title = this.toolsOf(f).hint(e, c); }} @keydown=${(e: KeyboardEvent) => { if (this.toolsOf(f).key(e)) { e.preventDefault(); e.stopPropagation(); } }}></canvas>`)}
      </div>${this.renderMeasure(f)}`)}`;
  }
}
