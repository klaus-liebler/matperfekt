// App „LaTeX“: LaTeX-Dokumente (*.tex) bearbeiten und im Browser übersetzen (pdfLaTeX aus TeX Live als WebAssembly).
// Drei umschaltbare Ansichten statt Spalten nebeneinander (Klaus, 16.12.2026): „Bearbeiten“ (Near-WYSIWYG, Vorgabe),
// „Quelltext“ (Monaco, paper.tex und literatur.bib) und „PDF-Vorschau“. Was sich nicht darstellen lässt, steht im
// WYSIWYG als LaTeX-Block an seiner Stelle. Reiter „Dokument“ (Ansicht, Übersetzen, Literatur, Ausgabe, Vorlage) und
// ganz rechts „LaTeX“ mit allen Formatierungen. Vorlagenprofil zuerst AALE 2027 (paper/templates/).
import { LitElement, html, nothing } from 'lit';
import { customElement, query, state } from 'lit/decorators.js';
import type { WorkspaceApp } from '@klaus-liebler/ui-shell/shell/workspace-app.ts';
import { setAppStatus } from '@klaus-liebler/ui-shell/shell/status-bar.ts';
import { setAppRibbon, type RibbonCommand, type RibbonTab } from '@klaus-liebler/ui-shell/shell/ribbon.ts';
import { choiceDialog, listDialog, messageDialog, promptDialog } from '@klaus-liebler/ui-shell/shell/dialogs.ts';
import { loadMonaco, monacoNow, type Monaco } from '../editor/monaco';
import { project } from '../project/project';
import { guarded, save } from '../project/editors';
import { download } from '../project/browser-folders';
import { zipStore } from '../project/zip';
import { log } from '../log';
import { PaperDoc, SideText } from '../paper/paper-doc';
import { PaperEditor, type InputPreview } from '../paper/editor-view';
import { inputPath, previewFile, readInputFigure } from '../paper/input-figure';
import { compilePaper, preloadPaper } from '../paper/compile';
import { onTexProgress, onTexStatus, retryTex, texStatus, type TexStatus } from '../paper/tex-engine';
import { mb } from '../paper/tex-download';
import { appendBib, bibLabel, parseBib } from '../paper/bibtex';
import { licenseFiles, META_FILE } from '../paper/profile';
import { textDialog, pickLocalFiles } from '../paper/dialogs';
import { importImages, checkPaper } from '../paper/checks';
import { importTemplate } from '../paper/new-paper';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { openPdf, pdfThumbnail, redrawPage } from '../paper/pdf-render';
import { clampZoom, loadZoom, saveZoom, stepZoom, wheelZoom, zoomAround, ZOOM_MAX, ZOOM_MIN, type ZoomView } from '../paper/zoom';
import { forwardSync, inverseSync } from '../paper/synctex';
import type { TexProblem } from '../paper/tex-log';
import { withIcon } from './ribbon-icons';
import { outline, textStats, type OutlineItem, type TextStats } from '../paper/stats';
import { paperOutline } from '../paper/outline-store';
import { FIGURE_SIZE, graphicLabel, graphicName, renderGraphic, runForFigures, type GraphicLink, type GraphicSource } from '../paper/mp-graphics';
import { kindOf } from '../project/files';
import { documents } from '../project/documents';
import { scripts } from '../script/engine';
import type { Figure, PaperOp } from '../script/host';
import { output } from './output-panel';
import { planPaper, VALUES_FILE, valueDisplay, withValuesInput } from '../paper/paper-link';
import { BIB_STYLES, bibStyleOf, setBibStyle } from '../paper/bib-styles';
import { completion } from '../paper/latex-complete';
import { paperBridge } from '../paper/ins-paper';
import { scriptHash, STATE_LABEL, valueRows, type ValueRow } from '../paper/value-list';
import { ensureTodoPackage, findTodos, todoPreamble, setTodoDisabled, stripTodos, today, todoPackage, withInfo } from '../paper/todo';
import { replaceModelText } from '../project/documents';
import './latex-app.css';

/** Name für Kommentare (Einstellung in diesem Browser; Reiter Dokument ▸ Kommentare ▸ Mein Name) */
const AUTHOR_KEY = 'matperfekt.autor';
const storedAuthor = () => { try { return localStorage.getItem(AUTHOR_KEY) ?? ''; } catch { return ''; } };

/** Für den Textvergleich PDF ↔ Gliederung: Leerraum und Bindestriche am Zeilenende weg, klein */
/** Nummern der Abschnitte wie im PDF (1, 1.1, 1.1.1; ohne Nummer bei \\section*) */
function sectionNumbers(items: OutlineItem[]): string[] {
  const c = [0, 0, 0, 0];
  return items.map(it => {
    if (it.star) return '';
    const l = Math.min(3, Math.max(1, it.level));
    c[l]++; for (let k = l + 1; k < 4; k++) c[k] = 0;
    return c.slice(1, l + 1).join('.');
  });
}
const norm = (s: string) => s.replace(/-\s+/g, '').replace(/\s+/g, '').toLowerCase();

type Mode = PaperDoc['mode'];
const VIEW_LABEL: Record<Mode, string> = { wysiwyg: 'Bearbeiten', source: 'Quelltext', pdf: 'PDF-Vorschau' };

@customElement('latex-app')
export class LatexApp extends LitElement implements WorkspaceApp {
  @query('.la-page') private pageHost!: HTMLElement;
  @query('.la-monaco') private monacoHost!: HTMLElement;
  @query('.la-pages') private pdfHost!: HTMLElement;
  /** Scrollt die PDF-Vorschau (.la-pdf um .la-pages) */
  private get pdfScroller() { return this.pdfHost.parentElement as HTMLElement; }
  @state() private doc?: PaperDoc;
  @state() private mode: Mode = 'wysiwyg';
  @state() private sourceFile: 'tex' | 'bib' = 'tex';
  @state() private busy = false;
  @state() private progress = '';
  /** TeX Live fehlte beim Start des Laufs noch. War es schon da, meldet es beim Nachladen im Lauf auch „loading“; gewartet wird dann nicht */
  private texMissing = false;
  /** TeX Live: nicht geladen / lädt / bereit / Fehler (tex-engine.ts) */
  @state() private tex: TexStatus = texStatus();
  @state() private panel: 'closed' | 'problems' | 'log' | 'values' = 'closed';
  /** Wertliste (paper/value-list.ts), neu berechnet beim Öffnen und nach Änderungen */
  @state() private valueList: ValueRow[] = [];
  @state() private auto = true;
  @state() private checks: TexProblem[] = [];
  @state() private tick = 0;
  /** Während eines Laufs angefordert (anderes Dokument oder neuer Stand): danach noch einmal */
  private pending = false;
  private editor?: PaperEditor;
  private monaco?: Monaco.editor.IStandaloneCodeEditor;
  private shown = false;
  private flushTimer?: ReturnType<typeof setTimeout>;
  private compileTimer?: ReturnType<typeof setTimeout>;
  private pdfShown?: Uint8Array;
  private images = new Map<string, Promise<string | undefined>>();

  protected createRenderRoot() { return this; }

  connectedCallback() {
    super.connectedCallback();
    onTexStatus(s => { this.tex = s; });
    onTexProgress((stage, detail) => { this.progress = `${stage}${detail ? ': ' + detail : ''}`; });
    this.addEventListener('keydown', e => {
      // Übersetzen: F5 oder Strg+Enter (wie Overleaf), in allen Ansichten
      if (((e.key === 'F5' && !e.ctrlKey) || (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.shiftKey)) && !e.altKey && this.doc) { e.preventDefault(); e.stopPropagation(); void this.compile(); }
      // Zoom wie im Modell: Strg+Plus/Minus; Strg+0 nur in der PDF-Vorschau (in „Bearbeiten“ ist es „Absatz“)
      const v = this.zoomView;
      if (!v || !this.doc || !(e.ctrlKey || e.metaKey) || e.altKey) return;
      if (e.key === '+' || e.key === '=' || e.key === '-') { e.preventDefault(); this.zoomStep(e.key === '-' ? -1 : 1); }
      else if (e.key === '0' && v === 'pdf') { e.preventDefault(); this.setZoom(1); }
    });
  }

  protected firstUpdated() {
    const app = this;
    this.applySheetZoom();
    this.querySelector('.la-views')!.addEventListener('wheel', ev => {
      const e = ev as WheelEvent, v = this.zoomView;
      if (!v || !this.doc || !(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      this.setZoom(wheelZoom(this.zoom[v], e.deltaY), { x: e.clientX, y: e.clientY });
    }, { passive: false });
    this.editor = new PaperEditor(this.pageHost, {
      changed: () => this.edited(),
      selection: () => { this.tick++; },
      image: f => this.image(f),
      input: f => this.inputFigure(f),
      importImages: files => this.importImages(files),
      bibLabel: k => { const e = this.bibEntries().find(x => x.key === k); return e && bibLabel(e); },
      get titleCommands() { return app.doc?.profile?.titleCommands ?? ['title', 'subtitle', 'runningtitle', 'author', 'affil']; },
      value: name => this.doc?.values.get(name),
      comment: () => void guarded('Kommentar', () => this.addComment()),
      showInPdf: () => void guarded('Im PDF zeigen', () => this.showInPdf()),
    });
    // Ziel von Paper.Value/Table/Figure/Compile in Skripten (paper/paper-link.ts)
    scripts.paper = { available: () => !!this.paperTarget(), apply: (ops, script, source) => this.applyPaper(ops, script, source) };
    // Autovervollständigung im Quelltext: Labels, Literatur, Dateien und Werte des Papers, dessen Text das Modell ist
    completion.source = model => {
      const d = documents.files.find((x): x is PaperDoc => x instanceof PaperDoc && x.loadedModel === model);
      if (!d) return undefined;
      const what: Record<string, string> = { fig: 'Bild', tab: 'Tabelle', eq: 'Formel', sec: 'Abschnitt' };
      return {
        labels: [...d.text.matchAll(/\\label\{([^}]+)\}/g)].map(m => ({ key: m[1], what: what[m[1].split(':')[0]] })),
        bib: d.bib ? parseBib(d.bib.text).map(e => ({ key: e.key, label: bibLabel(e), type: e.type })) : [],
        files: project.files.filter(f => f.startsWith(d.folder) && f !== d.file).map(f => f.slice(d.folder.length)),
        values: [...d.values].map(([name, v]) => ({ name, display: valueDisplay(v.tex) })),
      };
    };
    project.subscribe(() => this.valuesSoon());
    // Workspace ▸ „Ins Paper…“ (paper/ins-paper.ts)
    paperBridge.available = () => !!this.paperTarget();
    paperBridge.has = (kind, name) => {
      const d = this.paperTarget();
      return !!d && (kind === 'table' ? project.files.includes(`${d.folder}tabellen/${name}.tex`) : d.values.has(name));
    };
    paperBridge.insert = tex => {
      const d = this.paperTarget();
      if (!d) return;
      if (d !== this.doc || !this.shown) { log('LaTeX', `Einfügen im Paper: ${tex} (Paper ist nicht im Vordergrund, steht in der Zwischenablage)`, 'info'); void navigator.clipboard?.writeText(tex).catch(() => {}); return; }
      const block = tex.startsWith('\\input');
      if (this.mode === 'wysiwyg') { if (block) this.editor?.insertRaw(tex); else this.editor?.insertInline('raw_inline', { tex }); }
      else if (this.mode === 'source' && this.sourceFile === 'tex') this.snippet(block ? `\n${tex}\n` : tex);
      else { log('LaTeX', `In der PDF-Vorschau lässt sich nichts einsetzen: ${tex} steht in der Zwischenablage.`, 'info'); void navigator.clipboard?.writeText(tex).catch(() => {}); }
    };
    if (this.doc) void this.enter(this.doc);
  }

  onShow() { this.shown = true; this.valuesSoon(); this.publishOutline(); if (this.mode === 'source') void this.showSource(); if (this.mode === 'pdf') void this.renderPdf(); }
  onHide() { this.shown = false; this.flush(); paperOutline.clear(); }

  // ── Dokument ──
  showDoc(d: PaperDoc | undefined) {
    if (d === this.doc) return;
    this.leave();
    this.doc = d;
    if (d && this.editor) void this.enter(d);
  }

  private leave() {
    const d = this.doc;
    if (!d) return;
    this.flush();
    if (this.monaco && this.sourceFile === 'tex') d.view = this.monaco.saveViewState();
    if (this.monaco && this.sourceFile === 'bib') d.bibView = this.monaco.saveViewState();
    d.flush = undefined;
  }

  private async enter(d: PaperDoc) {
    await d.load();
    if (d !== this.doc) return;
    this.editor?.setValues(d.values);
    d.flush = () => this.flush();
    this.mode = d.mode;
    this.sourceFile = 'tex';
    this.images.clear();
    this.loadWysiwyg();
    this.pdfShown = undefined;
    void preloadPaper(d);
    if (this.mode === 'source') await this.showSource();
    if (this.mode === 'pdf') await this.renderPdf();
    this.tick++;
  }

  /** WYSIWYG mit dem Text des Dokuments füllen (gemerkten Zustand samt Verlauf, wenn er noch passt) */
  private loadWysiwyg() {
    const d = this.doc, e = this.editor;
    if (!d || !e) return;
    if (d.pm && d.pm.text === d.text) e.restore(d.pm.state);
    else {
      e.load(d.text);
      const s = e.serialize();
      d.blockLines = s.lines;
      d.pm = { state: e.state, text: d.text };
      if (s.tex !== d.text) log('LaTeX', `${d.title}: Text und Bearbeiten-Ansicht weichen ab (Leerraum); es gilt der Text.`, 'warn');
    }
  }

  /** Änderung im WYSIWYG: Text bald nachziehen, bei Bedarf neu übersetzen */
  private edited() {
    clearTimeout(this.flushTimer);
    this.flushTimer = setTimeout(() => this.flush(), 300);
  }

  /** Stand des WYSIWYG in den Text */
  private flush() {
    clearTimeout(this.flushTimer);
    const d = this.doc, e = this.editor;
    if (!d || !e || this.mode !== 'wysiwyg' || !d.pm) return;
    if (d.pm.state === e.state) return;
    const s = e.serialize();
    if (s.tex !== d.text) d.text = s.tex;
    d.blockLines = s.lines;
    d.pm = { state: e.state, text: d.text };
    this.textChanged();
  }

  private textChanged() {
    this.valuesSoon();
    if (!this.auto || !this.doc?.pdf) return;
    clearTimeout(this.compileTimer);
    this.compileTimer = setTimeout(() => void this.compile(true), 2000);
  }

  // ── Ansichten ──
  private async setMode(m: Mode) {
    const d = this.doc;
    if (!d || m === this.mode) return;
    if (this.mode === 'wysiwyg') this.flush();
    if (this.mode === 'source' && this.monaco) {
      if (this.sourceFile === 'tex') d.view = this.monaco.saveViewState(); else d.bibView = this.monaco.saveViewState();
    }
    this.mode = d.mode = m;
    if (m === 'wysiwyg') { this.loadWysiwyg(); await this.updateComplete; this.editor?.view.focus(); }
    if (m === 'source') await this.showSource();
    if (m === 'pdf') {
      if (!d.pdf || d.compiledText !== d.text) await this.compile();
      await this.renderPdf();
      if (this.mode === 'pdf') this.pdfScroller.focus({ preventScroll: true });
    }
  }

  private async showSource() {
    const monaco = await loadMonaco().catch(() => undefined), d = this.doc;
    if (!monaco || !d) return;
    await this.updateComplete;
    if (!this.monaco) {
      this.monaco = monaco.editor.create(this.monacoHost, { automaticLayout: true, minimap: { enabled: false }, fontSize: 13, wordWrap: 'on', model: null });
      this.monaco.onDidChangeModelContent(() => { if (this.sourceFile === 'tex') this.textChanged(); });
      this.monaco.onDidChangeCursorPosition(() => { this.tick++; });
      // Tastenkürzel im Quelltext (nur in paper.tex): Strg+B fett, Strg+I kursiv, Strg+Umschalt+E hervorgehoben,
      // Strg+Umschalt+4 ($) Formel im Text, Strg+Umschalt+X Kommentar, Strg+Umschalt+F im PDF zeigen. Strg+Enter/F5 übersetzt
      // (keydown oben), Strg+Leertaste vervollständigt. Nie Strg+Alt+Zeichen (AltGr unter Windows, test/shortcuts.test.ts).
      const K = monaco.KeyMod, C = monaco.KeyCode, tex = () => this.sourceFile === 'tex';
      const wrap = (cmd: string) => () => { if (tex()) this.snippet(`\\${cmd}{`, '}'); };
      this.monaco.addAction({ id: 'la-bold', label: 'Fett (\\textbf)', keybindings: [K.CtrlCmd | C.KeyB], run: wrap('textbf') });
      this.monaco.addAction({ id: 'la-italic', label: 'Kursiv (\\textit)', keybindings: [K.CtrlCmd | C.KeyI], run: wrap('textit') });
      this.monaco.addAction({ id: 'la-emph', label: 'Hervorheben (\\emph)', keybindings: [K.CtrlCmd | K.Shift | C.KeyE], run: wrap('emph') });
      this.monaco.addAction({ id: 'la-sync', label: 'Im PDF zeigen', keybindings: [K.CtrlCmd | K.Shift | C.KeyF], run: () => { if (tex()) void this.showInPdf(); } });
      this.monaco.addAction({ id: 'la-math', label: 'Formel im Text ($…$)', keybindings: [K.CtrlCmd | K.Shift | C.Digit4], run: () => { if (tex()) this.snippet('$', '$'); } });
      this.monaco.addAction({ id: 'la-comment', label: 'Kommentar (\\todo)', keybindings: [K.CtrlCmd | K.Shift | C.KeyX], run: () => { if (tex()) void guarded('Kommentar', () => this.addComment()); } });
      this.monaco.onDidChangeModelContent(() => this.todoMarks());
    }
    const bib = this.sourceFile === 'bib' && d.bib;
    this.monaco.setModel(bib ? d.bib!.model : d.model);
    this.monaco.restoreViewState(bib ? d.bibView : d.view);
    this.todoMarks();
    this.monaco.layout();
    this.monaco.focus();
  }

  private async sourceOf(f: 'tex' | 'bib') {
    const d = this.doc;
    if (!d || !this.monaco) { this.sourceFile = f; return; }
    if (this.sourceFile === 'tex') d.view = this.monaco.saveViewState(); else d.bibView = this.monaco.saveViewState();
    this.sourceFile = f;
    await this.showSource();
  }

  private async renderPdf() {
    const d = this.doc;
    await this.updateComplete;
    if (!d?.pdf || !this.pdfHost) return;
    if (d.pdf === this.pdfShown) { this.drawSoon(); return; }
    const data = d.pdf, host = this.pdfHost;
    this.pdfShown = data;
    const pdf = await openPdf(data);
    if (this.pdfShown !== data) { void pdf.loadingTask.destroy(); return; }
    // offen halten: Beim Zoomen werden die sichtbaren Seiten neu gezeichnet
    void this.pdfOpen?.loadingTask.destroy();
    this.pdfOpen = pdf;
    try {
      const widths: number[] = [], aspects: number[] = [], canvases: HTMLCanvasElement[] = [];
      for (let n = 1; n <= pdf.numPages; n++) {
        const vp = (await pdf.getPage(n)).getViewport({ scale: 1 }), c = document.createElement('canvas');
        c.className = 'la-pdf-page';
        canvases.push(c); widths.push(vp.width); aspects.push(vp.height / vp.width);
      }
      if (this.pdfOpen !== pdf) return;
      const scroller = this.pdfScroller, { scrollTop, scrollLeft } = scroller;
      this.pdfBase = Math.min(900, Math.max(300, host.clientWidth - 40));
      this.pageWidths = widths;
      this.pageAspects = aspects;
      this.pageTexts = [];
      host.replaceChildren(...canvases);
      this.layoutPages();
      scroller.scrollTop = scrollTop;
      scroller.scrollLeft = scrollLeft;
      await this.drawPages();
      // Text je Seite für den Sprung aus der Gliederung in die PDF-Vorschau
      const texts: string[] = [];
      for (let n = 1; n <= pdf.numPages; n++) {
        const tc = await (await pdf.getPage(n)).getTextContent();
        texts.push(norm(tc.items.map(i => ('str' in i ? i.str : '')).join(' ')));
      }
      if (this.pdfOpen === pdf) this.pageTexts = texts;
    } catch (e) { if (this.pdfOpen === pdf) throw e; /* sonst von einem neueren PDF abgelöst */ }
  }

  // ── Zoom (paper/zoom.ts): „Bearbeiten“ und „PDF-Vorschau“ getrennt, gemerkt im Browser; 100 % ist die Größe ohne Zoom ──
  @state() private zoom: Record<ZoomView, number> = { wysiwyg: loadZoom('wysiwyg'), pdf: loadZoom('pdf') };
  private pdfOpen?: PDFDocumentProxy;
  /** Breite einer Seite bei 100 % in CSS-Pixeln, Höhe/Breite je Seite */
  private pdfBase = 900;
  private pageAspects: number[] = [];
  private drawing = false;
  private drawAgain = false;
  private drawTimer?: ReturnType<typeof setTimeout>;

  private get zoomView(): ZoomView | undefined { return this.mode === 'source' ? undefined : this.mode; }
  private setZoom(z: number, at?: { x: number; y: number }) {
    const v = this.zoomView;
    if (!v || !this.doc) return;
    this.zoom = { ...this.zoom, [v]: z };
    saveZoom(v, z);
    if (v === 'wysiwyg') {
      const sheet = this.pageHost.parentElement as HTMLElement;
      zoomAround(sheet.parentElement as HTMLElement, sheet, () => this.applySheetZoom(), at);
    } else {
      const scroller = this.pdfScroller, r = scroller.getBoundingClientRect(), y = at?.y ?? r.top + scroller.clientHeight / 2;
      const pages = [...this.pdfHost.querySelectorAll<HTMLElement>('.la-pdf-page')];
      const page = pages.find(p => p.getBoundingClientRect().bottom >= y) ?? pages.at(-1);
      if (page) zoomAround(scroller, page, () => this.layoutPages(), at);
      this.drawSoon();
    }
  }
  private zoomStep(dir: 1 | -1) { const v = this.zoomView; if (v) this.setZoom(stepZoom(this.zoom[v], dir)); }
  /** Blatt bzw. Seite so breit wie das Fenster (in „Bearbeiten“ samt Kommentaren am Rand) */
  private zoomToWidth() {
    if (this.mode === 'pdf') { if (this.pdfOpen) this.setZoom(clampZoom((this.pdfScroller.clientWidth - 40) / this.pdfBase)); return; }
    const sheet = this.pageHost.parentElement as HTMLElement, w = (sheet.parentElement as HTMLElement).clientWidth;
    this.setZoom(clampZoom(w / (820 + (sheet.classList.contains('pp-has-rail') ? 308 : 36))));
  }
  private applySheetZoom() {
    const st = (this.pageHost.parentElement as HTMLElement).style, z = String(this.zoom.wysiwyg);
    st.setProperty('zoom', z);
    st.setProperty('--la-zoom', z);
  }
  private layoutPages() {
    const w = this.pdfBase * this.zoom.pdf;
    this.pdfHost.querySelectorAll<HTMLElement>('.la-pdf-page').forEach((c, i) => { c.style.width = `${w}px`; c.style.height = `${w * (this.pageAspects[i] ?? 1.414)}px`; });
  }
  private drawSoon() { clearTimeout(this.drawTimer); this.drawTimer = setTimeout(() => void this.drawPages(), 150); }
  /** Seiten zeichnen, die noch fehlen oder nicht scharf genug sind: im Fenster in der Auflösung des Zooms (höchstens
   *  16 Megapixel je Seite), die übrigen in der für 100 %, damit der Speicher bei vielen Seiten reicht */
  private async drawPages(): Promise<void> {
    if (this.drawing) { this.drawAgain = true; return; }
    this.drawing = true;
    try {
      do {
        this.drawAgain = false;
        const pdf = this.pdfOpen;
        if (!pdf) return;
        const scroller = this.pdfScroller, view = scroller.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 3);
        const pages = [...this.pdfHost.querySelectorAll<HTMLCanvasElement>('.la-pdf-page')].map((c, i) => {
          const r = c.getBoundingClientRect(), near = scroller.clientHeight > 0 && r.bottom > view.top - 200 && r.top < view.bottom + 200;
          const sharp = Math.min(this.pdfBase * Math.max(1, this.zoom.pdf) * dpr, Math.sqrt(16e6 / (this.pageAspects[i] ?? 1.414)));
          return { c, n: i + 1, near, px: Math.round(near ? sharp : this.pdfBase * dpr) };
        }).sort((a, b) => Number(b.near) - Number(a.near));
        for (const { c, n, px } of pages) {
          if (c.dataset.px === String(px)) continue;
          try { await redrawPage(pdf, n, c, px); }
          catch (e) { if (this.pdfOpen === pdf) throw e; }
          if (this.pdfOpen !== pdf) { this.drawAgain = true; break; }
          c.dataset.px = String(px);
          if (this.drawAgain) break;
        }
      } while (this.drawAgain);
    } finally { this.drawing = false; }
  }

  // ── Übersetzen ──
  // ── Änderungen von außen (project/watch.ts) ──
  private extTimer?: ReturnType<typeof setTimeout>;
  /** Text oder Literatur des Papers von außen neu geladen: Ansicht erhalten, PDF neu übersetzen */
  reloaded(d: PaperDoc, path: string) {
    if (d !== this.doc) { d.pm = undefined; return; }
    if (path === d.file && this.mode === 'wysiwyg') {
      const sc = this.renderRoot.querySelector<HTMLElement>('.la-wysiwyg'), top = sc?.scrollTop ?? 0;
      this.loadWysiwyg();
      if (sc) requestAnimationFrame(() => (sc.scrollTop = top));
    }
    this.tick++;
    this.externalCompile();
  }
  /** Andere Datei im Ordner des Papers geändert (Bild, werte.tex, Stil): Bilder und Werte nachziehen, neu übersetzen */
  async fileChanged(path: string) {
    const d = this.doc;
    if (!d?.file || !path.startsWith(d.folder)) return;
    if (path === d.folder + VALUES_FILE) { await d.readValues(); this.editor?.setValues(d.values); }
    this.images.clear();
    this.editor?.refreshImages();
    this.externalCompile();
  }
  /** Neu übersetzen, wenn es schon ein PDF gibt (kurz gesammelt: mehrere Dateien auf einmal) */
  private externalCompile() {
    clearTimeout(this.extTimer);
    this.extTimer = setTimeout(() => { if (this.doc?.pdf || this.mode === 'pdf') void this.compile(true).then(() => this.mode === 'pdf' ? this.renderPdf() : undefined); }, 400);
  }

  async compile(auto = false): Promise<void> {
    const d = this.doc;
    if (!d) return;
    if (this.busy) { this.pending = true; return; }
    this.flush();
    const text = d.text;
    this.busy = true;
    this.texMissing = this.tex.state !== 'ready';
    this.progress = '';
    try {
      const ok = await compilePaper(d, text);
      d.compiledText = text;
      this.checks = await checkPaper(d);
      if (!ok || d.problems.some(p => p.severity === 'error')) { if (!auto) this.panel = 'problems'; }
      if (this.mode === 'pdf') await this.renderPdf();
    } catch (e) {
      d.problems = [{ severity: 'error', message: `LaTeX ließ sich nicht starten: ${(e as Error).message}` }];
      this.panel = 'problems';
    } finally { this.busy = false; this.progress = ''; }
    // inzwischen angefordert (z. B. für ein anderes Dokument) oder weitergeschrieben
    if (this.pending) { this.pending = false; void this.compile(); }
    else if (this.doc === d && d.text !== d.compiledText) this.textChanged();
  }

  /** TeX Live wird geladen … 23 / 60 MB · TeX Live bereit (offline verfügbar) · Fehler */
  private texLine(): string {
    const t = this.tex;
    switch (t.state) {
      case 'loading': return `TeX Live wird geladen … ${t.total ? `${mb(t.loaded)} / ${mb(t.total)} MB` : 'Verbindung wird aufgebaut'}`;
      case 'ready': return 'TeX Live bereit (offline verfügbar)';
      case 'error': return `TeX Live ließ sich nicht laden: ${t.error ?? 'unbekannter Fehler'}`;
      default: return 'TeX Live ist noch nicht im Browser; es wird beim Öffnen eines LaTeX-Dokuments geladen.';
    }
  }

  // ── Bilder ──
  private image(file: string, pdfWidth = 600): Promise<string | undefined> {
    const d = this.doc;
    if (!d || !file) return Promise.resolve(undefined);
    let p = this.images.get(file);
    if (!p) {
      p = (async () => {
        const candidates = /\.[a-z]{3,4}$/i.test(file) ? [file] : ['.pdf', '.png', '.jpg', '.jpeg'].map(x => file + x);
        for (const c of candidates) {
          const path = d.folder + c;
          if (!project.files.includes(path)) continue;
          const f = await project.readFile(path);
          if (/\.pdf$/i.test(c)) return pdfThumbnail(new Uint8Array(await f.arrayBuffer()), pdfWidth);
          return URL.createObjectURL(f);
        }
        return undefined;
      })().catch(() => undefined);
      this.images.set(file, p);
    }
    return p;
  }

  /** Mit \input eingebundenes Bild (TikZ-Datei): Angaben aus der Datei und Vorschaubild; undefined, wenn sie kein Bild enthält */
  private async inputFigure(name: string): Promise<InputPreview | undefined> {
    const d = this.doc;
    if (!d) return undefined;
    const files = project.files.filter(f => f.startsWith(d.folder)).map(f => f.slice(d.folder.length)), path = inputPath(name, files);
    if (!path) return undefined;
    const fig = readInputFigure(await project.read(d.folder + path));
    if (!fig) return undefined;
    const image = fig.image || previewFile(path, files);
    return { ...fig, file: path, url: image ? await this.image(image, 1400) : undefined };
  }

  private async importImages(files: File[]): Promise<string[]> {
    const d = this.doc;
    if (!d) return [];
    const r = await importImages(d, files);
    for (const w of r.warnings) log('LaTeX', w, 'warn');
    for (const p of r.paths) this.images.delete(p);
    if (r.warnings.length) void messageDialog({ title: 'Bilder', message: r.warnings });
    return r.paths;
  }

  private async insertImage() {
    const files = await pickLocalFiles('image/png,image/jpeg,application/pdf,image/svg+xml,.svg,.pdf', true);
    if (!files.length) return;
    const paths = await this.importImages(files);
    for (const p of paths) this.insertFigure(p);
  }

  private insertFigure(path: string) {
    if (this.mode === 'wysiwyg') this.editor?.insertFigure(path);
    else this.snippet(`\\begin{figure}[htbp]\n  \\centering\n  \\includegraphics[width=0.8\\textwidth]{${path}}\n  \\caption{`, `}\n  \\label{fig:${path.replace(/^.*\//, '').replace(/\.[^.]+$/, '')}}\n\\end{figure}\n`);
  }

  // ── MatPerfekt-Grafiken (paper/mp-graphics.ts) ──
  private async insertGraphic() {
    const d = this.doc;
    if (!d) return;
    const files = project.files.filter(f => { const k = kindOf(f); return k === 'model' || k === 'schematic' || k === 'script'; });
    const what = { script: 'Skript (Diagramm)', model: 'Blockschaltbild', schematic: 'Schaltplan' } as Record<string, string>;
    const file = await listDialog({ title: 'MatPerfekt-Grafik', confirm: 'Weiter', empty: 'Im Projekt gibt es noch keine Skripte, Modelle oder Schaltpläne.',
      message: 'Woraus? Die Grafik bleibt mit der Datei verknüpft und lässt sich mit „Grafiken aktualisieren“ neu erzeugen.',
      items: files.map(f => ({ id: f, label: f, group: what[kindOf(f)!] })) });
    if (!file) return;
    const k = kindOf(file);
    let src: GraphicSource;
    if (k === 'script') {
      const figures = (await runForFigures(file)).map((f, i) => ({ f, i })).filter(x => x.f.axes.length);
      if (!figures.length) throw new Error(`${file} zeichnet kein Diagramm (Plot, Figure …)`);
      let figure = figures[0].i;
      if (figures.length > 1) {
        const id = await listDialog({ title: 'MatPerfekt-Grafik', confirm: 'Einfügen', message: `${file} zeichnet ${figures.length} Figures. Welche?`,
          items: figures.map(x => ({ id: String(x.i), label: `Figure ${x.i + 1}${x.f.title ? `: ${x.f.title}` : ''}`, detail: x.f.axes.map(a => a.title).filter(Boolean).join(', ') })) });
        if (!id) return;
        figure = Number(id);
      }
      src = { kind: 'figure', script: file, figure, ...FIGURE_SIZE };
    } else src = { kind: k as 'model' | 'schematic', file };
    const pdf = await renderGraphic(src, new Map());
    const links = d.meta?.graphics ?? [], old = links.find(l => JSON.stringify(l.source) === JSON.stringify(src));
    let rel = old?.file ?? `bilder/${graphicName(src)}.pdf`;
    for (let n = 2; !old && (project.files.includes(d.folder + rel) || links.some(l => l.file === rel)); n++) rel = `bilder/${graphicName(src)}-${n}.pdf`;
    await this.writeGraphics(d, old ? links : [...links, { file: rel, source: src }], [[rel, pdf]]);
    this.insertFigure(rel);
    log('LaTeX', `${graphicLabel(src)} als ${rel} eingefügt`, 'info');
  }

  /** Skripte mit Paper.… noch einmal laufen lassen, dann die verknüpften Grafiken neu erzeugen (ein Lauf je Skript) */
  private async updateGraphics() {
    const d = this.doc;
    if (!d) return;
    const runs = new Map<string, Figure[]>(), out: [string, Uint8Array][] = [], problems: string[] = [];
    this.updating = d;
    this.written.clear();
    try {
      for (const s of d.meta?.scripts ?? []) {
        try { runs.set(s, await runForFigures(s)); } catch (e) { problems.push(`${s}: ${(e as Error).message}`); }
      }
    } finally { this.updating = undefined; }
    const links = d.meta?.graphics ?? [];
    for (const l of links) {
      if (this.written.has(l.file)) continue; // hat Paper.Figure im Skript eben selbst geschrieben
      try { out.push([l.file, await renderGraphic(l.source, runs)]); }
      catch (e) { problems.push(`${l.file} (${graphicLabel(l.source)}): ${(e as Error).message}`); }
    }
    if (out.length) await this.writeGraphics(d, d.meta?.graphics ?? links, out);
    const summary = `${d.meta?.scripts?.length ?? 0} Skripte ausgeführt, ${out.length} Grafiken neu erzeugt`;
    log('LaTeX', summary, problems.length ? 'warn' : 'info');
    if (problems.length) void messageDialog({ title: 'Aktualisieren', message: [`${summary}. Nicht gegangen:`, ...problems] });
    else this.textChanged();
  }

  /** PDF-Dateien und die Verknüpfungen in paper.mppaper.json schreiben; Vorschaubilder neu laden */
  private async writeGraphics(d: PaperDoc, links: GraphicLink[], files: [string, Uint8Array][]) {
    const p = d.profile;
    d.meta = { ...(d.meta ?? { profile: p?.id ?? '', bib: 'literatur.bib', license: 'by', version: 1 }), graphics: links };
    await project.writeMany([...files.map(([f, v]) => [d.folder + f, v] as [string, Uint8Array]), [d.folder + META_FILE, JSON.stringify(d.meta, null, 2) + '\n']]);
    for (const [f] of files) { this.images.delete(f); this.images.delete(f.replace(/\.pdf$/, '')); }
    this.editor?.refreshImages?.();
    this.tick++;
  }

  // ── Werte und Tabellen aus Skripten (Paper.…, paper/paper-link.ts) ──
  private paperTarget(): PaperDoc | undefined { return this.doc ?? documents.active('paper') as PaperDoc | undefined; }

  /** Aufträge eines Skriptlaufs ins Paper schreiben; target: beim Aktualisieren das Paper, das die Skripte laufen lässt */
  private async applyPaper(ops: PaperOp[], script?: string, source?: string, target = this.updating) {
    const d = target ?? this.paperTarget();
    if (!d) throw new Error('kein Paper offen');
    await d.load();
    this.flush();
    const plan = planPaper(ops, { values: d.values, graphics: d.meta?.graphics ?? [], scripts: d.meta?.scripts ?? [], text: d.text }, script);
    const files: [string, string | Uint8Array][] = plan.files.map(([f, v]) => [d.folder + f, v]);
    if (plan.values !== undefined) files.push([d.folder + VALUES_FILE, plan.values]);
    const p = d.profile;
    // Stand des Skripts beim Lauf (Wertliste: „veraltet“, wenn es sich danach ändert)
    const runs = { ...d.meta?.runs };
    if (script && source !== undefined && ops.some(o => o.op !== 'compile')) runs[script] = { at: Date.now(), hash: scriptHash(source) };
    d.meta = { ...(d.meta ?? { profile: p?.id ?? '', bib: 'literatur.bib', license: 'by', version: 1 }), graphics: plan.graphics, scripts: plan.scripts, runs };
    files.push([d.folder + META_FILE, JSON.stringify(d.meta, null, 2) + '\n']);
    await project.writeMany(files);
    for (const [f] of plan.files) { this.images.delete(f); if (this.updating) this.written.add(f); }
    if (plan.values !== undefined) {
      await d.readValues();
      const text = withValuesInput(d.text);
      if (text !== d.text) { d.text = text; if (d === this.doc && this.mode === 'wysiwyg') this.loadWysiwyg(); }
      if (d === this.doc) this.editor?.setValues(d.values);
    }
    if (d === this.doc) this.editor?.refreshImages();
    for (const n of plan.notes) output.print(n, 'info');
    log('LaTeX', `${d.title}: ${ops.length} Aufträge aus ${script ?? 'dem Command Window'} übernommen`, 'info');
    this.tick++;
    this.valuesSoon();
    if (plan.compile && !this.updating) {
      if (d !== this.doc) { output.print('Paper.Compile: das Paper ist nicht in der App „LaTeX“ geöffnet', 'error'); return; }
      void this.compile().then(() => {
        const err = d.problems.filter(x => x.severity === 'error');
        output.print(err.length ? `Paper.Compile: ${err.length} Fehler – ${err.map(e => e.message).join('; ')}` : `Paper.Compile: ${d.pages ?? '?'} Seiten, keine Fehler`, err.length ? 'error' : 'info');
      });
    }
  }
  /** Paper, für das „Aktualisieren“ gerade Skripte laufen lässt, und was diese Läufe geschrieben haben */
  private updating?: PaperDoc;
  private written = new Set<string>();

  /** Wert aus werte.tex an der Schreibmarke einsetzen (\Name{}) */
  private async insertValue() {
    const d = this.doc;
    if (!d) return;
    const name = await listDialog({ title: 'Wert einfügen', confirm: 'Einfügen', empty: 'Noch keine Werte: im Skript Paper.Value("Name", wert) aufrufen und ausführen.',
      message: 'Werte aus werte.tex (Paper.Value in Skripten). Im Text steht \\Name{}, im PDF der Wert.',
      items: [...d.values].map(([k, v]) => ({ id: k, label: `\\${k}`, detail: `${valueDisplay(v.tex)}${v.script ? ` · ${v.script}` : ''}` })) });
    if (!name) return;
    if (this.mode === 'wysiwyg') this.editor?.insertInline('raw_inline', { tex: `\\${name}{}` }); else this.snippet(`\\${name}{}`);
  }

  // ── Wertliste: Makros aus werte.tex mit Wert, Quelle, Stand, Verwendung; „veraltet“, wenn das Skript sich änderte ──
  private valuesBusy = false;
  private valuesTimer?: ReturnType<typeof setTimeout>;
  /** Liste nachziehen, wenn sie offen ist (Text, Dateien, Skriptlauf geändert) */
  private valuesSoon() {
    if (this.panel !== 'values') return;
    clearTimeout(this.valuesTimer);
    this.valuesTimer = setTimeout(() => void this.refreshValues(), 300);
  }
  async refreshValues() {
    const d = this.doc;
    if (!d || this.valuesBusy) return;
    this.valuesBusy = true;
    try {
      const texts = new Map<string, string | undefined>();
      for (const s of new Set([...d.values.values()].map(v => v.script).filter((x): x is string => !!x))) {
        const open = documents.files.find(x => x.file === s) as { text?: string } | undefined;
        texts.set(s, typeof open?.text === 'string' ? open.text : await project.readFile(s).then(f => f.text()).catch(() => undefined));
      }
      this.valueList = valueRows(d.values, d.text, d.meta?.runs ?? {}, texts);
    } finally { this.valuesBusy = false; }
  }
  private showValues() {
    this.panel = this.panel === 'values' ? 'closed' : 'values';
    if (this.panel === 'values') void this.refreshValues();
  }
  private insertValueName(name: string) {
    if (this.mode === 'wysiwyg') this.editor?.insertInline('raw_inline', { tex: `\\${name}{}` });
    else if (this.mode === 'source' && this.sourceFile === 'tex') this.snippet(`\\${name}{}`);
    else log('LaTeX', `\\${name}{} lässt sich nur in „Bearbeiten“ oder im Quelltext einsetzen.`, 'warn');
  }
  private renderValues() {
    const rows = this.valueList, stale = rows.filter(r => r.state === 'stale' || r.state === 'unknown').length;
    const time = (t?: number) => (t ? new Date(t).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '–');
    return html`<div class="la-values">
      <div class="la-values-head">${rows.length} Werte aus werte.tex${stale ? html` · <b class="la-err">${stale} veraltet</b>` : nothing}
        <button ?disabled=${!this.doc?.meta?.scripts?.length} title="Verknüpfte Skripte noch einmal ausführen" @click=${() => void guarded('Aktualisieren', () => this.updateGraphics()).then(() => this.refreshValues())}>Aktualisieren</button></div>
      ${rows.length ? html`<table><thead><tr><th>Makro</th><th>Wert</th><th>Quelle</th><th>Stand</th><th>im Text</th></tr></thead><tbody>
        ${rows.map(r => html`<tr class="la-v-${r.state}" data-value=${r.name} title="Klick: \\${r.name}{} an der Schreibmarke einsetzen" @click=${() => this.insertValueName(r.name)}>
          <td><code>\\${r.name}</code></td><td>${r.display}</td><td>${r.script ?? '–'}</td>
          <td title=${STATE_LABEL[r.state]}>${r.state === 'ok' ? time(r.at) : html`<span class="la-v-flag">${r.state === 'stale' ? 'veraltet' : r.state === 'unknown' ? 'unbekannt' : r.state === 'missing-script' ? 'Skript fehlt' : 'ohne Skript'}</span>`}</td>
          <td>${r.uses ? `${r.uses}×` : html`<span class="la-v-unused">nicht benutzt</span>`}</td></tr>`)}
      </tbody></table>` : html`<p class="la-none">Noch keine Werte. Im Skript Paper.Value("Name", wert) oder im Workspace Rechtsklick ▸ Ins Paper …</p>`}
    </div>`;
  }

  // ── Literatur ──
  private bibEntries() { return this.doc?.bib ? parseBib(this.doc.bib.text) : []; }

  private async pasteBib() {
    const d = this.doc;
    if (!d) return;
    d.bib ??= new SideText(d.folder + (d.meta?.bib ?? 'literatur.bib'), '', 'bibtex');
    const text = await textDialog({ title: 'Literatur einfügen', confirm: 'Einfügen', label: 'BibTeX-Einträge',
      message: ['Fertige BibTeX-Einträge einfügen, z. B. aus Google Scholar („Zitieren“ ▸ BibTeX), IEEE Xplore, Springer Link oder Zotero.',
        `Sie kommen ans Ende von ${d.bib.path.slice(d.folder.length)}; Einträge mit schon vorhandenem Schlüssel werden übersprungen.`],
      placeholder: '@article{mustermann2024,\n  author = {Max Mustermann},\n  title = {…},\n  journal = {…},\n  year = {2024}\n}',
      validate: v => { try { appendBib('', v); return null; } catch (e) { return (e as Error).message; } } });
    if (!text) return;
    const r = appendBib(d.bib.text, text);
    d.bib.text = r.text;
    this.tick++;
    const msg = [`${r.added.length} Einträge übernommen${r.added.length ? ': ' + r.added.join(', ') : ''}.`];
    if (r.duplicates.length) msg.push(`Schon vorhanden (übersprungen): ${r.duplicates.join(', ')}`);
    log('LaTeX', msg.join(' '));
    if (r.duplicates.length || !r.added.length) await messageDialog({ title: 'Literatur einfügen', message: msg });
    this.textChanged();
  }

  private async cite() {
    const entries = this.bibEntries();
    const key = await listDialog({ title: 'Zitieren', confirm: 'Zitieren', empty: 'Noch keine Literatur: erst „Literatur einfügen“.',
      message: 'Welche Quelle? (Mehrere: nacheinander wählen, sie kommen in dasselbe \\cite.)',
      items: entries.map(e => ({ id: e.key, label: bibLabel(e), detail: e.key, group: e.type })) });
    if (!key) return;
    if (this.mode === 'wysiwyg') this.editor?.insertCite(key); else this.snippet(`\\cite{${key}}`);
  }

  /** Reiter Formatierung ▸ Literaturstil: \bibliographystyle setzen (bib-styles.ts) */
  private async bibStyle() {
    const d = this.doc;
    if (!d) return;
    if (this.mode === 'wysiwyg') this.flush();
    const cur = bibStyleOf(d.text), def = d.profile?.bibStyle;
    const id = await listDialog({ title: 'Literaturstil', confirm: 'Übernehmen',
      message: `BibTeX-Stil für das Literaturverzeichnis (\\bibliographystyle).${cur ? ` Gesetzt: ${cur}.` : ''}${def ? ` Vorgabe ${d.profile!.title}: ${def}.` : ''}`,
      items: BIB_STYLES.map(s => ({ id: s.id, label: s.id + (s.id === cur ? ' (gesetzt)' : s.id === def ? ' (Vorgabe)' : ''), detail: s.detail, group: s.group })) });
    if (!id) return;
    const text = setBibStyle(d.text, id);
    if (text === undefined) {
      await messageDialog({ title: 'Literaturstil', message: ['Das Dokument führt die Literatur von Hand (thebibliography, wie das Beispiel der Vorlage); ein BibTeX-Stil wirkt dort nicht.', 'Für BibTeX: „Literatur einfügen“ und \bibliography{literatur} statt thebibliography (so legt „Gerüst“ ein neues Paper an).'] });
      return;
    }
    if (text !== d.text) { d.text = text; if (this.mode === 'wysiwyg') this.loadWysiwyg(); this.textChanged(); }
    log('LaTeX', `${d.title}: Literaturstil ${id}${BIB_STYLES.find(s => s.id === id)?.natbib ? ' (mit natbib)' : ''}`);
  }

  private async crossRef() {
    const labels = this.mode === 'wysiwyg' && this.editor ? this.editor.labels()
      : [...(this.doc?.text ?? '').matchAll(/\\label\{([^}]+)\}/g)].map(m => ({ key: m[1], what: '' }));
    const key = await listDialog({ title: 'Querverweis', confirm: 'Einfügen', empty: 'Im Dokument gibt es noch keine Labels (Bilder, Formeln, Abschnitte).',
      items: labels.map(l => ({ id: l.key, label: l.key, detail: l.what })) });
    if (!key) return;
    if (this.mode === 'wysiwyg') this.editor?.insertInline('ref', { key, cmd: 'ref' }); else this.snippet(`\\ref{${key}}`);
  }

  // ── Kommentare (todonotes, paper/todo.ts; Sprechblasen in paper/comment-rail.ts) ──
  /** Name für Kommentare; beim ersten Mal (oder ask) erfragt und in diesem Browser gemerkt */
  private async authorName(ask = false): Promise<string | undefined> {
    const cur = storedAuthor();
    if (cur && !ask) return cur;
    const v = await promptDialog({ title: 'Mein Name', label: 'Name für Kommentare (steht als author=… im \\todo und im PDF am Kommentar)', value: cur, confirm: 'Übernehmen' });
    if (v === null) return undefined;
    const name = v.trim().replace(/[{}%\\]/g, '');
    try { localStorage.setItem(AUTHOR_KEY, name); } catch { /* privat */ }
    return name;
  }

  /** Kommentar an der Auswahl (Bearbeiten: hinter der Auswahl, Sprechblase am Rand; Quelltext: \todo um die Auswahl) */
  private async addComment() {
    const d = this.doc;
    if (!d || this.mode === 'pdf') return;
    const name = await this.authorName();
    if (name === undefined) return;
    const opts = withInfo(null, { author: name, date: today() });
    const margin = (d.profile ?? undefined)?.todoMargin ?? (/\\usepackage(\[[^\]]*\])?\{aale\}/.test(d.text) ? '16mm' : undefined);
    if (this.mode === 'wysiwyg') {
      if (!this.editor?.addTodo(opts, src => ensureTodoPackage(src, margin)))
        log('LaTeX', 'Kommentare stehen im Text: Schreibmarke in einen Absatz, eine Überschrift oder eine Tabellenzelle setzen.', 'warn');
      return;
    }
    if (this.sourceFile !== 'tex') return;
    const e = this.monaco, m = e?.getModel();
    if (!e || !m) return;
    this.snippet(`\\todo[${opts}]{`, '}');
    // todonotes fehlt: Zeilen vor die Zeile mit \begin{document}
    const text = m.getValue(), at = text.indexOf('\\begin{document}');
    if (at >= 0 && !todoPackage(text.slice(0, at)).loaded)
      e.executeEdits('latex', [{ range: { startLineNumber: m.getPositionAt(at).lineNumber, startColumn: 1, endLineNumber: m.getPositionAt(at).lineNumber, endColumn: 1 }, text: todoPreamble(margin) }]);
  }

  /** Kommentare des Dokuments (in Bearbeiten aus der Ansicht, sonst aus dem Text) */
  private comments(): { pos?: number; line: number; author: string; date: string; text: string; done: boolean; inline: boolean }[] {
    const d = this.doc;
    if (!d) return [];
    if (this.mode === 'wysiwyg' && this.editor) {
      const lines = findTodos(this.editor.serialize().tex);
      return this.editor.todos().map((t, k) => ({ ...t, line: lines[k]?.line ?? 0 }));
    }
    return findTodos(d.text);
  }

  /** Liste aller Kommentare; Auswahl springt hin */
  private async commentList() {
    const all = this.comments();
    const id = await listDialog({ title: 'Kommentare', confirm: 'Hinspringen', empty: 'Das Dokument hat keine Kommentare. Neuer Kommentar: Text auswählen, dann „Kommentar“ (Strg+Umschalt+X).',
      message: `${all.filter(c => !c.done).length} offen, ${all.filter(c => c.done).length} erledigt.`,
      items: all.map((c, k) => ({ id: String(k), label: c.text.replace(/\s+/g, ' ').slice(0, 120) || '(leer)', detail: `${c.author || 'ohne Autor'}${c.date ? ' · ' + c.date : ''} · Zeile ${c.line}${c.inline ? ' · im Text' : ''}`, group: c.done ? 'Erledigt' : 'Offen' })) });
    if (id === null || id === undefined) return;
    const c = all[Number(id)];
    if (!c) return;
    if (this.mode === 'wysiwyg' && c.pos !== undefined) this.editor?.showTodo(c.pos);
    else { await this.setMode('source'); await this.sourceOf('tex'); this.reveal(c.line); }
  }

  /** Kommentare im PDF zeigen oder nicht (Option disable von todonotes in der Präambel) */
  private commentsInPdf(show: boolean) {
    const d = this.doc;
    if (!d) return;
    if (this.mode === 'wysiwyg' && this.editor) this.editor.editPreamble(src => setTodoDisabled(src, !show) ?? src);
    else {
      const t = setTodoDisabled(d.text, !show);
      if (t !== undefined && t !== d.text) { if (d.loadedModel) replaceModelText(d.model, t); else d.text = t; }
    }
    this.flush();
    log('LaTeX', show ? 'Kommentare erscheinen im PDF (todonotes).' : 'Kommentare erscheinen nicht im PDF (todonotes mit Option disable).');
    if (d.pdf || this.mode === 'pdf') void this.compile().then(() => this.mode === 'pdf' ? this.renderPdf() : undefined);
  }

  /** Quelltext: \todo farbig hinterlegen (offen orange, erledigt grün) */
  private todoDecos?: Monaco.editor.IEditorDecorationsCollection;
  private todoMarks() {
    const e = this.monaco, m = e?.getModel();
    if (!e || !m) return;
    this.todoDecos ??= e.createDecorationsCollection();
    if (this.sourceFile !== 'tex') { this.todoDecos.clear(); return; }
    this.todoDecos.set(findTodos(m.getValue()).map(t => {
      const a = m.getPositionAt(t.from), b = m.getPositionAt(t.to);
      return { range: { startLineNumber: a.lineNumber, startColumn: a.column, endLineNumber: b.lineNumber, endColumn: b.column },
        options: { inlineClassName: t.done ? 'la-src-todo la-src-todo-done' : 'la-src-todo', hoverMessage: { value: `Kommentar${t.author ? ` von ${t.author}` : ''}${t.date ? ` (${t.date})` : ''}${t.done ? ' – erledigt' : ''}` }, overviewRuler: { color: t.done ? '#4ade80' : '#fb923c', position: 4 } } };
    }));
  }

  // ── Ausgabe ──
  private pdfName() { return (this.doc?.file ?? 'paper.tex').replace(/\.tex$/, '.pdf'); }

  private async savePdf() {
    const d = this.doc;
    if (!d?.pdf) return;
    await project.writeMany([[this.pdfName(), d.pdf]]);
    log('LaTeX', `${this.pdfName()} gespeichert (${d.pages ?? '?'} Seiten).`);
  }

  /** Einreichung: alle Quellen des Ordners und das PDF (Readme der Vorlage); ohne den Editor-Zustand */
  private async submissionZip() {
    const d = this.doc;
    if (!d) return;
    this.flush();
    if (d.dirty) await save(d);
    // Kommentare (todonotes): die Einreichung ist die Endfassung ohne sie – \todo und das Paket fliegen in der ZIP heraus
    const todos = findTodos(d.text), open = todos.filter(t => !t.done).length;
    let finalText: string | undefined;
    if (todos.length) {
      const go = await choiceDialog({ title: 'Einreichung', message: [`Das Dokument hat ${todos.length} Kommentare, davon ${open} offen.`,
        'Die Einreichung ist die Endfassung: In der ZIP steht paper.tex ohne \\todo und ohne todonotes, das PDF ist ohne Kommentare übersetzt. Das Dokument im Projekt behält sie.'],
        choices: [{ id: 'ok', label: 'Ohne Kommentare einreichen', primary: true }, { id: 'list', label: 'Erst Kommentare ansehen' }] });
      if (go === 'list') { await this.commentList(); return; }
      if (go !== 'ok') return;
      finalText = stripTodos(d.text);
    }
    let pdf = d.pdf;
    if (finalText !== undefined) {
      // eigener Lauf für die Endfassung; das PDF in der Vorschau bleibt das mit Kommentaren
      const keep = { pdf: d.pdf, pdfAt: d.pdfAt, pages: d.pages, synctex: d.synctex, problems: d.problems, log: d.log, compiledText: d.compiledText };
      const ok = await compilePaper(d, finalText);
      pdf = ok ? d.pdf : undefined;
      const errs = d.problems.filter(p => p.severity === 'error').map(p => p.message);
      Object.assign(d, keep);
      if (!pdf) throw new Error(`Die Endfassung ohne Kommentare ließ sich nicht übersetzen: ${errs.slice(0, 3).join('; ') || 'Einzelheiten im Protokoll'}`);
    } else {
      if (!d.pdf || d.compiledText !== d.text) await this.compile();
      pdf = d.pdf;
    }
    if (!pdf) throw new Error('Es gibt noch kein PDF: erst die Fehler beheben.');
    const entries = [];
    for (const f of project.files) {
      const rel = f.slice(d.folder.length);
      if (!f.startsWith(d.folder) || rel === META_FILE || f === this.pdfName()) continue;
      const data = f === d.file && finalText !== undefined ? new TextEncoder().encode(finalText) : new Uint8Array(await (await project.readFile(f)).arrayBuffer());
      entries.push({ path: rel, data });
    }
    entries.push({ path: this.pdfName().slice(d.folder.length), data: pdf });
    const name = `${(d.folder.replace(/\/$/, '').split('/').pop() || 'paper').replace(/[\\/:*?"<>|]/g, '_')}-einreichung.zip`;
    download(new Blob([zipStore(entries) as BlobPart], { type: 'application/zip' }), name);
    const p = d.profile;
    if (p) await messageDialog({ title: 'Einreichung', message: [`${name} enthält ${entries.length} Dateien (Quellen, Bilder, PDF)${finalText !== undefined ? `, ohne die ${todos.length} Kommentare` : ''}.`, `${p.submission}.`, 'Die unterschriebenen Einverständniserklärungen kommen von Hand dazu.'] });
  }

  private async license() {
    const d = this.doc, p = d?.profile;
    if (!d || !p) return;
    const id = await choiceDialog({ title: 'Lizenz', message: [p.license, 'Hinweis: Der Text in der Fußzeile nennt in aale.sty v0.26 immer CC BY 4.0; nur das Logo wechselt (offene Frage an die Tagung).'],
      choices: p.licenses.map(l => ({ id: l.id, label: l.label, primary: l.id === (d.meta?.license ?? 'by') })) });
    if (!id) return;
    const files = new Map<string, Uint8Array>();
    for (const x of ['eps', 'pdf']) {
      const path = `${d.folder}Logos_Lizenz/${id}.${x}`;
      if (project.files.includes(path)) files.set(`Logos_Lizenz/${id}.${x}`, new Uint8Array(await (await project.readFile(path)).arrayBuffer()));
    }
    const out = licenseFiles(files, id);
    d.meta = { ...(d.meta ?? { profile: p.id, bib: 'literatur.bib', version: 1 }), license: id } as PaperDoc['meta'];
    await project.writeMany([...[...out].map(([f, v]) => [d.folder + f, v] as [string, Uint8Array]), [d.folder + META_FILE, JSON.stringify(d.meta, null, 2) + '\n']]);
    this.images.clear();
    log('LaTeX', `Lizenz ${id}: logo.eps/logo.pdf ersetzt.`);
    this.textChanged();
  }

  // ── Formatieren im Quelltext: Auswahl einrahmen ──
  private snippet(before: string, after = '') {
    const e = this.monaco, m = e?.getModel();
    if (!e || !m) return;
    const sel = e.getSelection()!, text = m.getValueInRange(sel);
    e.executeEdits('latex', [{ range: sel, text: before + text + after, forceMoveMarkers: true }]);
    if (!text && after) {
      const p = e.getPosition()!;
      const back = m.getOffsetAt(p) - after.length;
      e.setPosition(m.getPositionAt(back));
    }
    e.focus();
  }

  // ── Probleme ──
  private goTo(p: TexProblem) {
    const d = this.doc;
    if (!d || !p.line) return;
    const own = d.file?.slice(d.folder.length) ?? 'paper.tex', bib = d.bib?.path.slice(d.folder.length);
    if (p.file && p.file !== own && p.file !== bib) return;
    if (p.file && p.file === bib) { void this.setMode('source').then(() => this.sourceOf('bib')).then(() => this.reveal(p.line!)); return; }
    if (this.mode === 'source') { void this.sourceOf('tex').then(() => this.reveal(p.line!)); return; }
    void this.setMode('wysiwyg').then(() => {
      const lines = d.blockLines;
      let k = 0;
      while (k + 1 < lines.length && lines[k + 1] <= p.line!) k++;
      this.editor?.showBlock(k);
    });
  }
  // ── SyncTeX: Doppelklick im PDF → Quelltext; „Im PDF zeigen“ (Strg+Umschalt+F) → PDF (wie Overleaf) ──
  private pageWidths: number[] = [];
  private async pdfDblClick(e: MouseEvent) {
    const d = this.doc, c = (e.target as Element).closest<HTMLCanvasElement>('.la-pdf-page');
    if (!d || !c) return;
    const i = [...this.pdfHost.children].indexOf(c), r = c.getBoundingClientRect(), k = r.width / (this.pageWidths[i] || r.width);
    const line = d.synctex && inverseSync(d.synctex, i + 1, (e.clientX - r.left) / k, (e.clientY - r.top) / k);
    if (!line) { log('LaTeX', 'Zu dieser Stelle im PDF gibt es keine Zeile in paper.tex (Vorlage, Literaturverzeichnis oder noch nicht übersetzt).', 'warn'); return; }
    if (d.compiledText !== d.text) log('LaTeX', 'Das PDF ist älter als der Text – die Zeile kann verschoben sein (neu übersetzen).', 'warn');
    await this.setMode('source');
    await this.sourceOf('tex');
    this.reveal(line);
  }
  /** Zeile der Schreibmarke im PDF zeigen; in „Bearbeiten“ der Abschnitt an der Schreibmarke */
  private async showInPdf() {
    const d = this.doc;
    if (!d) return;
    let line = 1;
    if (this.mode === 'source' && this.sourceFile === 'tex' && this.monaco) line = this.monaco.getPosition()?.lineNumber ?? 1;
    else if (this.mode === 'wysiwyg') { const items = this.outlineItems(), cur = this.currentSection(items); if (cur >= 0) line = items[cur].line; }
    else if (this.mode === 'pdf') return;
    if (!d.pdf || d.compiledText !== d.text) { this.flush(); await this.compile(); }
    const at = d.synctex && forwardSync(d.synctex, line);
    await this.setMode('pdf');
    await this.renderPdf();
    if (!at) { log('LaTeX', 'Keine Stelle im PDF zu dieser Zeile (übersetzen).', 'warn'); return; }
    const c = this.pdfHost.children[at.page - 1] as HTMLElement | undefined;
    if (!c) return;
    const k = c.clientWidth / (this.pageWidths[at.page - 1] || c.clientWidth), top = c.offsetTop + at.y * k;
    this.pdfScroller.scrollTop = Math.max(0, top - this.pdfScroller.clientHeight / 3);
    const mark = document.createElement('div');
    mark.className = 'la-sync-mark';
    mark.style.top = `${top - 2}px`;
    mark.style.left = `${c.offsetLeft}px`;
    mark.style.width = `${c.clientWidth}px`;
    this.pdfHost.append(mark);
    setTimeout(() => mark.remove(), 1600);
  }

  private reveal(line: number) {
    this.monaco?.revealLineInCenter(line);
    this.monaco?.setPosition({ lineNumber: line, column: 1 });
    this.monaco?.focus();
  }

  // ── Ribbon ──
  private ribbon(): RibbonTab[] {
    const d = this.doc, none = !d, w = this.mode === 'wysiwyg' && !!this.editor, src = this.mode === 'source' && this.sourceFile === 'tex';
    const fmt = w || src, e = this.editor;
    const view = (m: Mode): RibbonCommand => withIcon({ id: `la-view-${m}`, label: VIEW_LABEL[m], icon: 'page', disabled: none, active: this.mode === m,
      title: { wysiwyg: 'Dokument wie gesetzt bearbeiten; Nicht-Darstellbares steht als LaTeX-Block an seiner Stelle', source: 'LaTeX-Quelltext und Literatur (BibTeX) bearbeiten', pdf: 'Übersetztes PDF ansehen (übersetzt bei Bedarf)' }[m],
      run: () => void this.setMode(m) });
    const mark = (name: string, label: string, cmd: string, key = ''): RibbonCommand => withIcon({ id: `la-${name}`, label, icon: 'page', size: 'small', disabled: !fmt,
      active: w && e!.markActive(name), title: `\\${cmd}{…}${key ? ` (${key})` : ''}`, run: () => (w ? e!.toggleMark(name) : this.snippet(`\\${cmd}{`, '}')) });
    const heading = (level: number, label: string, cmd: string): RibbonCommand => withIcon({ id: `la-h${level}`, label, icon: 'page', size: 'small', disabled: !fmt,
      active: w && e!.blockKind() === `heading:${level}`, title: `\\${cmd}{…}${level <= 3 ? ` (Strg+${level})` : ''}`, run: () => (w ? e!.setBlock('heading', level) : this.snippet(`\\${cmd}{`, '}\n')) });
    const list = (kind: 'itemize' | 'enumerate', label: string): RibbonCommand => withIcon({ id: `la-${kind}`, label, icon: 'page', size: 'small', disabled: !fmt,
      active: w && e!.inList(kind), title: `\\begin{${kind}} … \\end{${kind}}`, run: () => (w ? e!.toggleList(kind) : this.snippet(`\\begin{${kind}}\n  \\item `, `\n\\end{${kind}}\n`)) });
    const ins = (id: string, label: string, title: string, wy: () => void, source: () => void, size?: 'small'): RibbonCommand =>
      withIcon({ id: `la-${id}`, label, icon: 'add', size, disabled: !fmt, title, run: () => (w ? wy() : source()) });
    const zv = this.zoomView;
    // Danach steht der Fokus wieder in der Ansicht, sonst ginge Strg+Plus an den Browser
    const zoom = (run: () => void) => () => { run(); if (this.mode === 'pdf') this.pdfScroller.focus({ preventScroll: true }); else this.editor?.view.focus(); };
    void this.tick;
    const pkg = todoPackage(w && e ? e.preamble : (d?.text.split('\\begin{document}')[0] ?? ''));
    const todoCount = this.todoCount();
    return [
      // Beide Reiter stehen hinter „Ansicht“ (studio-app): Start · Apps · Ansicht · Dokument · Formatierung
      { id: 'latex-doc', label: 'Dokument', contextual: { color: '#0f766e' }, groups: [
        { label: 'Ansicht', commands: [view('wysiwyg'), view('source'), view('pdf')] },
        { label: 'Zoom', commands: [
          withIcon({ id: 'la-zoom-in', label: 'Vergrößern', icon: 'add', size: 'small', disabled: none || !zv || this.zoom[zv] >= ZOOM_MAX, title: '„Bearbeiten“ bzw. PDF-Vorschau vergrößern (Strg+Plus, Strg+Mausrad)', run: zoom(() => this.zoomStep(1)) }),
          withIcon({ id: 'la-zoom-out', label: 'Verkleinern', icon: 'collapse', size: 'small', disabled: none || !zv || this.zoom[zv] <= ZOOM_MIN, title: 'Verkleinern (Strg+Minus, Strg+Mausrad)', run: zoom(() => this.zoomStep(-1)) }),
          withIcon({ id: 'la-zoom-100', label: '100 %', icon: 'reset', size: 'small', disabled: none || !zv, title: 'Größe ohne Zoom (in der PDF-Vorschau auch Strg+0)', run: zoom(() => this.setZoom(1)) }),
          withIcon({ id: 'la-zoom-width', label: 'Seitenbreite', icon: 'open', size: 'small', disabled: none || !zv, title: 'Blatt so breit wie das Fenster', run: zoom(() => this.zoomToWidth()) }),
        ] },
        { label: 'Übersetzen', commands: [
          withIcon({ id: 'la-compile', label: 'Übersetzen', icon: 'run', disabled: none, title: 'Mit pdfLaTeX und BibTeX übersetzen (F5); TeX Live lädt der Browser beim ersten Öffnen im Hintergrund (≈ 100 MB, danach offline)', run: () => void this.compile() }),
          { id: 'la-auto', label: 'Automatisch', icon: 'cycle', size: 'small', active: this.auto, disabled: none, title: 'Nach dem ersten Übersetzen bei jeder Änderung neu übersetzen (2 s nach der letzten Eingabe)', run: () => { this.auto = !this.auto; } },
          withIcon({ id: 'la-log', label: 'Protokoll', icon: 'log', size: 'small', disabled: !d?.log, active: this.panel === 'log', title: 'Vollständiges Protokoll des letzten Laufs', run: () => { this.panel = this.panel === 'log' ? 'closed' : 'log'; } }),
          withIcon({ id: 'la-check', label: 'Prüfen', icon: 'info', size: 'small', disabled: none, title: 'Seitenzahl, Zitate ohne Literatur, Bilder ohne Unterschrift, fehlende Bilder, Auflösung', run: () => void this.runChecks() }),
        ] },
        { label: 'Literatur', commands: [
          withIcon({ id: 'la-bib-add', label: 'Literatur einfügen', icon: 'add', disabled: none, title: 'Fertige BibTeX-Einträge einfügen (Google Scholar, IEEE, Zotero …)', run: () => void guarded('Literatur einfügen', () => this.pasteBib()) }),
          { id: 'la-bib-edit', label: 'Literatur bearbeiten', icon: 'book', size: 'small', disabled: none, active: this.mode === 'source' && this.sourceFile === 'bib', title: 'literatur.bib im Quelltext bearbeiten', run: () => void this.setMode('source').then(() => this.sourceOf('bib')) },
        ] },
        { label: 'Kommentare', commands: [
          withIcon({ id: 'la-comment', label: 'Kommentar', icon: 'add', disabled: !fmt, title: 'Kommentar zur Auswahl (todonotes: \\todo, Sprechblase am Rand; Strg+Umschalt+X)', run: () => void guarded('Kommentar', () => this.addComment()) }),
          withIcon({ id: 'la-comments', label: `Alle Kommentare${todoCount ? ` (${todoCount.open} offen)` : ''}`, icon: 'info', size: 'small', disabled: none, title: 'Liste aller Kommentare mit Autor, Datum und Status; Auswahl springt hin', run: () => void this.commentList() }),
          withIcon({ id: 'la-comments-pdf', label: 'Kommentare im PDF', icon: 'page', size: 'small', disabled: none || !pkg.loaded, active: pkg.loaded && !pkg.disabled,
            title: pkg.loaded ? 'Kommentare im PDF zeigen (todonotes) oder verbergen (Option disable, wie für die Endfassung)' : 'Erst einen Kommentar anlegen (lädt todonotes)', run: () => this.commentsInPdf(pkg.disabled) }),
          withIcon({ id: 'la-author', label: 'Mein Name', icon: 'info', size: 'small', title: `Name für neue Kommentare${storedAuthor() ? ': ' + storedAuthor() : ' (noch nicht gesetzt)'}`, run: () => void this.authorName(true) }),
        ] },
        { label: 'Ausgabe', commands: [
          withIcon({ id: 'la-pdf-save', label: 'PDF speichern', icon: 'save', disabled: !d?.pdf, title: 'Das zuletzt übersetzte PDF neben das Dokument ins Projekt schreiben', run: () => void guarded('PDF speichern', () => this.savePdf()) }),
          withIcon({ id: 'la-zip', label: 'Einreichung (ZIP)', icon: 'download', size: 'small', disabled: none, title: 'Alle Quellen, Bilder und das PDF als ZIP herunterladen (wie es die Tagung verlangt)', run: () => void guarded('Einreichung', () => this.submissionZip()) }),
        ] },
        { label: 'Vorlage', commands: [
          withIcon({ id: 'la-license', label: 'Lizenz', icon: 'info', size: 'small', disabled: !d?.profile, title: `Lizenz des Beitrags (Logo in der Fußzeile)${d?.meta?.license ? ': ' + d.meta.license : ''}`, run: () => void guarded('Lizenz', () => this.license()) }),
          withIcon({ id: 'la-template', label: 'Vorlage laden', icon: 'import', size: 'small', title: 'Vorlagen-ZIP der Tagung (neu) laden; sie bleibt in diesem Browser', run: () => void guarded('Vorlage laden', async () => { await importTemplate(); }) }),
        ] },
      ] },
      // Ganz rechts: alle Formatierungen
      { id: 'latex', label: 'Formatierung', contextual: { color: '#0f766e' }, groups: [
        { label: 'Schrift', commands: [
          mark('bold', 'Fett', 'textbf', 'Strg+B'), mark('italic', 'Kursiv', 'emph', 'Strg+I'), mark('underline', 'Unterstrichen', 'underline', 'Strg+U'),
          mark('smallcaps', 'Kapitälchen', 'textsc'), mark('code', 'Schreibmaschine', 'texttt'), mark('sup', 'Hochgestellt', 'textsuperscript'), mark('sub', 'Tiefgestellt', 'textsubscript'),
        ] },
        { label: 'Absatz', commands: [
          withIcon({ id: 'la-p', label: 'Text', icon: 'page', size: 'small', disabled: !w, active: w && e!.blockKind() === 'paragraph', title: 'Normaler Absatz (Strg+0)', run: () => e!.setBlock('paragraph') }),
          heading(1, 'Abschnitt', 'section'), heading(2, 'Unterabschnitt', 'subsection'), heading(3, 'Unterunterabschnitt', 'subsubsection'), heading(4, 'Paragraph', 'paragraph'),
          list('itemize', 'Aufzählung'), list('enumerate', 'Nummerierung'),
          withIcon({ id: 'la-indent', label: 'Einrücken', icon: 'page', size: 'small', disabled: !w || !e!.canIndent(), title: 'Listenpunkt eine Ebene tiefer (Tab)', run: () => e!.indent() }),
          withIcon({ id: 'la-outdent', label: 'Ausrücken', icon: 'page', size: 'small', disabled: !w || !e!.canOutdent(), title: 'Listenpunkt eine Ebene höher (Umschalt+Tab)', run: () => e!.outdent() }),
        ] },
        { label: 'Einfügen', commands: [
          ins('math', 'Formel', 'Abgesetzte, nummerierte Formel (equation)', () => e!.insertMath(), () => this.snippet('\\begin{equation}\n  ', '\n\\end{equation}\n')),
          ins('imath', 'Formel im Text', 'Formel im Fließtext ($…$; im Quelltext Strg+Umschalt+4)', () => void this.inlineMath(), () => this.snippet('$', '$'), 'small'),
          ins('figure', 'Bild', 'Bild hochladen (PNG, JPG, PDF, SVG) und als Abbildung einfügen; auch per Ziehen oder Einfügen', () => void this.insertImage(), () => void this.insertImage()),
          ins('table', 'Tabelle', 'Tabelle mit Unterschrift und Linien (booktabs, wenn die Präambel es lädt), in „Bearbeiten“ direkt editierbar', () => e!.insertTable(), () => this.snippet(TABLE + '\n'), 'small'),
          ins('footnote', 'Fußnote', '\\footnote{…}', () => void this.askInline('footnote', 'tex', 'Text der Fußnote'), () => this.snippet('\\footnote{', '}'), 'small'),
          ins('url', 'Link', '\\url{…}', () => void this.askInline('url', 'url', 'Adresse (https://…)'), () => this.snippet('\\url{', '}'), 'small'),
          ins('raw', 'LaTeX-Block', 'Beliebiges LaTeX an dieser Stelle, wird unverändert übernommen', () => e!.insertRaw(''), () => this.snippet(''), 'small'),
          ins('br', 'Zeilenumbruch', 'Zeilenumbruch im Absatz (Umschalt+Enter)', () => e!.hardBreak(), () => this.snippet('\\\\\n'), 'small'),
        ] },
        { label: 'MatPerfekt', commands: [
          withIcon({ id: 'la-mpgraphic', label: 'MatPerfekt-Grafik', icon: 'add', disabled: !fmt, title: 'Diagramm aus einem Skript, Blockschaltbild oder Schaltplan als PDF-Vektorgrafik einfügen, verknüpft mit seiner Quelle („Aktualisieren“)', run: () => void guarded('MatPerfekt-Grafik', () => this.insertGraphic()) }),
          withIcon({ id: 'la-value', label: 'Wert', icon: 'add', size: 'small', disabled: !fmt, title: 'Wert aus werte.tex einsetzen (Paper.Value("Name", wert) im Skript)', run: () => void guarded('Wert einfügen', () => this.insertValue()) }),
          withIcon({ id: 'la-values', label: 'Wertliste', icon: 'info', size: 'small', disabled: !this.doc, active: this.panel === 'values', title: 'Alle Werte aus werte.tex mit Wert, Quelle, Stand und Verwendung im Text; „veraltet“, wenn sich das liefernde Skript seit dem Lauf geändert hat', run: () => this.showValues() }),
          withIcon({ id: 'la-mpupdate', label: 'Aktualisieren', icon: 'add', size: 'small', disabled: !this.doc?.meta?.graphics?.length && !this.doc?.meta?.scripts?.length,
            title: `Verknüpfte Skripte noch einmal ausführen (Werte, Tabellen, Diagramme) und verknüpfte Grafiken neu erzeugen${this.doc?.meta ? ` (${this.doc.meta.scripts?.length ?? 0} Skripte, ${this.doc.meta.graphics?.length ?? 0} Grafiken)` : ''}`,
            run: () => void guarded('Aktualisieren', () => this.updateGraphics()) }),
        ] },
        { label: 'Tabelle', commands: [
          withIcon({ id: 'la-row-add', label: 'Zeile einfügen', icon: 'add', size: 'small', disabled: !w || !e!.inTable(), title: 'Leere Zeile unter der aktuellen', run: () => e!.addRow() }),
          withIcon({ id: 'la-col-add', label: 'Spalte einfügen', icon: 'add', size: 'small', disabled: !w || !e!.inTable(), title: 'Leere Spalte rechts der aktuellen (Spaltentyp l)', run: () => e!.addColumn() }),
          withIcon({ id: 'la-row-del', label: 'Zeile löschen', icon: 'clear', size: 'small', disabled: !w || !e!.inTable(), title: 'Aktuelle Zeile löschen (ihre Linien bleiben)', run: () => e!.deleteRow() }),
          withIcon({ id: 'la-col-del', label: 'Spalte löschen', icon: 'clear', size: 'small', disabled: !w || !e!.inTable(), title: 'Aktuelle Spalte löschen', run: () => e!.deleteColumn() }),
          withIcon({ id: 'la-tab-del', label: 'Tabelle löschen', icon: 'clear', size: 'small', disabled: !w || !e!.inTable(), title: 'Die ganze Tabelle löschen (Strg+Z holt sie zurück)', run: () => e!.deleteTable() }),
        ] },
        { label: 'Text', commands: [
          withIcon({ id: 'la-sync', label: 'Im PDF zeigen', icon: 'page', size: 'small', disabled: !this.doc || this.mode === 'pdf', title: 'Stelle der Schreibmarke in der PDF-Vorschau zeigen (Strg+Umschalt+F); zurück: Doppelklick ins PDF springt in den Quelltext', run: () => void guarded('Im PDF zeigen', () => this.showInPdf()) }),
          withIcon({ id: 'la-stats', label: 'Statistik', icon: 'info', size: 'small', disabled: !this.doc, title: 'Textstatistik: Seiten, Absätze, Wörter und Buchstaben, getrennt nach Haupttext, Überschriften und Unterschriften (wie „Word Count“)', run: () => void this.showStats() }),
        ] },
        { label: 'Verweise', commands: [
          withIcon({ id: 'la-cite', label: 'Zitieren', icon: 'book', disabled: !fmt, title: 'Quelle aus der Literatur zitieren (\\cite)', run: () => void this.cite() }),
          withIcon({ id: 'la-bibstyle', label: 'Literaturstil', icon: 'book', size: 'small', disabled: !this.doc, title: 'BibTeX-Stil des Literaturverzeichnisses wählen (\\bibliographystyle): gerunsrt, DIN 1505, IEEEtran, plain …', run: () => void this.bibStyle() }),
          withIcon({ id: 'la-ref', label: 'Querverweis', icon: 'page', size: 'small', disabled: !fmt, title: 'Auf ein Bild, eine Formel oder einen Abschnitt verweisen (\\ref)', run: () => void this.crossRef() }),
        ] },
      ] },
    ];
  }

  /** Offene und alle Kommentare (für Ribbon und Leiste); kurz gemerkt je Text */
  private todoCountOf?: { text: string; open: number; all: number };
  private todoCount(): { open: number; all: number } | undefined {
    const d = this.doc;
    if (!d) return undefined;
    if (this.todoCountOf?.text !== d.text) { const t = findTodos(d.text); this.todoCountOf = { text: d.text, open: t.filter(x => !x.done).length, all: t.length }; }
    return this.todoCountOf.all ? this.todoCountOf : undefined;
  }

  private async inlineMath() {
    const v = await promptDialog({ title: 'Formel im Text', label: 'LaTeX, z. B. x^2 + \\alpha', confirm: 'Einfügen' });
    if (v) this.editor?.insertInline('math_inline', { tex: v, delim: '$' });
  }
  private async askInline(type: 'footnote' | 'url', key: string, label: string) {
    const v = await promptDialog({ title: type === 'url' ? 'Link' : 'Fußnote', label, confirm: 'Einfügen' });
    if (v) this.editor?.insertInline(type, { [key]: v });
  }

  private async runChecks() {
    const d = this.doc;
    if (!d) return;
    this.flush();
    this.checks = await checkPaper(d);
    this.panel = 'problems';
  }

  // ── Textstatistik und Gliederung (wie Overleaf: Word Count, File outline) ──
  private pageTexts: string[] = [];
  private outlineOf?: { text: string; items: OutlineItem[] };
  private statsOf?: { key: string; stats: TextStats };
  private outlineItems(): OutlineItem[] {
    const d = this.doc;
    if (!d) return [];
    if (this.outlineOf?.text !== d.text) this.outlineOf = { text: d.text, items: outline(d.text) };
    return this.outlineOf.items;
  }
  stats(): TextStats | undefined {
    const d = this.doc;
    if (!d) return undefined;
    const exact = d.pdf && d.compiledText === d.text ? d.pages : undefined, key = `${exact}:${d.text}`;
    if (this.statsOf?.key !== key) this.statsOf = { key, stats: textStats(d.text, exact) };
    return this.statsOf.stats;
  }
  /** Abschnitt an der Schreibmarke der aktiven Ansicht */
  private currentSection(items: OutlineItem[]): number {
    let cur = -1;
    if (this.mode === 'wysiwyg' && this.editor) { const b = this.editor.currentBlock(); items.forEach((it, i) => { if (it.block <= b) cur = i; }); }
    else if (this.mode === 'source' && this.monaco && this.sourceFile === 'tex') { const l = this.monaco.getPosition()?.lineNumber ?? 0; items.forEach((it, i) => { if (it.line <= l) cur = i; }); }
    else if (this.mode === 'pdf' && this.pdfHost) {
      const page = this.visiblePage();
      items.forEach((it, i) => { const p = this.pageOf(items, i); if (p >= 0 && p <= page) cur = i; });
    }
    return cur;
  }
  private visiblePage(): number {
    const host = this.pdfHost, top = this.pdfScroller.scrollTop + 40;
    let p = 0;
    [...host.children].forEach((c, k) => { if ((c as HTMLElement).offsetTop <= top) p = k; });
    return p;
  }
  /** Seite (ab 0), auf der Abschnitt i steht: erste Seite ab der des vorigen Abschnitts, die den Titel enthält */
  private pageOf(items: OutlineItem[], i: number): number {
    // mit Abschnittsnummer suchen („2.1 Ziel“), sonst träfe „Literatur“ auch ein Wort im Text davor
    const num = sectionNumbers(items)[i], from = i > 0 ? Math.max(0, this.pageOf(items, i - 1)) : 0;
    for (const t of [num && norm(num + items[i].title), norm(items[i].title)].filter(Boolean) as string[])
      for (let p = from; p < this.pageTexts.length; p++) if (this.pageTexts[p].includes(t)) return p;
    return -1;
  }
  private publishOutline() {
    const d = this.doc;
    if (!this.shown) return;
    if (!d) { paperOutline.clear(); return; }
    const items = this.outlineItems();
    paperOutline.set(d.file?.split('/').pop() ?? d.title, items.map(({ level, title, label, star }) => ({ level, title, label, star })), this.currentSection(items), i => void this.goSection(i));
  }
  private async goSection(i: number) {
    const it = this.outlineItems()[i];
    if (!it) return;
    if (this.mode === 'source') { await this.sourceOf('tex'); this.reveal(it.line); }
    else if (this.mode === 'pdf') {
      const p = this.pageOf(this.outlineItems(), i);
      if (p < 0) { log('LaTeX', `„${it.title}“ steht nicht im letzten PDF (erst übersetzen).`, 'warn'); return; }
      const page = this.pdfHost.children[p] as HTMLElement;
      this.pdfScroller.scrollTop = page.offsetTop - 8;
    } else this.editor?.showBlock(it.block);
    this.tick++;
  }
  private async showStats() {
    const s = this.stats();
    if (!s) return;
    const row = (name: string, c: { words: number; letters: number }) => `${name}: ${c.words} Wörter, ${c.letters} Buchstaben`;
    const total = { words: s.main.words + s.headings.words + s.captions.words + s.footnotes.words, letters: s.main.letters + s.headings.letters + s.captions.letters + s.footnotes.letters };
    const limit = this.doc?.profile?.pageLimit;
    await messageDialog({ title: 'Textstatistik', message: [
      `Seiten: ${s.pagesExact ? s.pages : `≈ ${String(s.pages).replace('.', ',')} (geschätzt; genau nach dem Übersetzen)`}${limit ? `, erlaubt ${limit}` : ''}`,
      row('Haupttext', s.main), row('Überschriften (mit Titel)', s.headings), row('Bild- und Tabellenunterschriften', s.captions), row('Fußnoten', s.footnotes),
      row('Zusammen', total),
      `Absätze: ${s.paragraphs} · Abschnitte: ${s.sections} · Bilder: ${s.figures} · Tabellen: ${s.tables}`,
      `Formeln: ${s.mathInline} im Text, ${s.mathDisplay} abgesetzt · Zitate: ${s.cites}`,
      'Gezählt ohne Befehle, Kommentare, Formeln, Zitate, Verweise und Literaturverzeichnis.',
    ] });
  }

  protected willUpdate() {
    this.publishOutline();
    const d = this.doc, limit = d?.profile?.pageLimit, st = this.stats();
    const words = st ? html`<span title="Wörter ohne Befehle, Formeln und Zitate (Formatierung ▸ Statistik)">${st.main.words + st.headings.words + st.captions.words + st.footnotes.words} Wörter</span>` : nothing;
    const estimate = st && !d?.pages ? html`<span title="Geschätzt aus dem Text; genau nach dem Übersetzen">≈ ${String(st.pages).replace('.', ',')}${limit ? ` / ${limit}` : ''} Seiten</span>` : nothing;
    const errors = d?.problems.filter(p => p.severity === 'error').length ?? 0, warnings = (d?.problems.length ?? 0) - errors + this.checks.length;
    const pages = d?.pages ? html`<span class=${limit && d.pages > limit ? 'la-over' : ''} title="Seitenzahl des letzten PDF${limit ? `, erlaubt ${limit}` : ''}">${d.pages}${limit ? ` / ${limit}` : ''} Seiten</span>` : nothing;
    setAppStatus(this, {
      text: !d ? 'Kein Dokument' : this.busy && this.texMissing && this.tex.state === 'loading' ? 'Übersetzen wartet auf TeX Live' : this.busy ? `Übersetze …${this.progress ? ' ' + this.progress : ''}` : errors ? `${errors} Fehler` : d.pdf ? 'PDF fertig' : 'Noch nicht übersetzt',
      kind: this.busy ? 'busy' : errors ? 'error' : d?.pdf ? 'ok' : 'idle',
      extra: html`<span class="la-tex-status la-tex-${this.tex.state}" title=${this.texLine()}>${this.tex.state === 'loading' ? html`<progress max=${this.tex.total || 1} value=${this.tex.loaded}></progress> ` : nothing}${this.tex.state === 'loading' ? this.texLine() : this.tex.state === 'ready' ? 'TeX Live bereit' : this.tex.state === 'error' ? html`TeX Live: Fehler <button @click=${() => void retryTex()}>Erneut versuchen</button>` : nothing}</span>${pages}${estimate}${words}<span>${warnings} Hinweise</span><span>${d?.profile?.title ?? ''}</span>`,
    });
    setAppRibbon(this, this.ribbon());
  }

  render() {
    const d = this.doc, m = this.mode, zv = this.zoomView;
    const problems = [...(d?.problems ?? []), ...this.checks];
    const errors = problems.filter(p => p.severity === 'error').length;
    return html`
      <div class="la-views">
        <div class="la-wysiwyg" ?hidden=${m !== 'wysiwyg'}><div class="la-sheet"><div class="la-page"></div></div></div>
        <div class="la-source" ?hidden=${m !== 'source'}>
          <div class="la-source-tabs">
            <button class=${this.sourceFile === 'tex' ? 'on' : ''} @click=${() => void this.sourceOf('tex')}>${d?.title ?? 'paper.tex'}</button>
            <button class=${this.sourceFile === 'bib' ? 'on' : ''} ?disabled=${!d?.bib} @click=${() => void this.sourceOf('bib')}>${d?.bib?.path.split('/').pop() ?? 'literatur.bib'}${d?.bib?.dirty ? ' •' : ''}</button>
          </div>
          <div class="la-monaco"></div>
        </div>
        <div class="la-pdf" tabindex="-1" ?hidden=${m !== 'pdf'} @dblclick=${(e: MouseEvent) => void this.pdfDblClick(e)} title="Doppelklick: zur Stelle im Quelltext" @scroll=${() => { this.drawSoon(); if (paperOutline.items.length) this.tick++; }}>
          ${!d?.pdf ? html`<div class="la-empty">
            ${this.tex.state === 'loading' ? html`<p>${this.texLine()}</p><progress class="la-tex-progress" max=${this.tex.total || 1} value=${this.tex.loaded}></progress>
              <p>${this.busy ? 'Übersetzen startet, sobald TeX Live geladen ist.' : 'Nur beim ersten Mal; danach geht Übersetzen auch offline. „Übersetzen“ (F5) läuft nach dem Laden von selbst.'}</p>`
            : this.tex.state === 'error' ? html`<p class="la-err">${this.texLine()}</p><button @click=${() => void retryTex()}>Erneut versuchen</button>`
            : html`<p>${this.busy ? `Übersetze … ${this.progress}` : 'Noch kein PDF. „Übersetzen“ (F5) erzeugt es.'}</p><p>${this.texLine()}</p>`}
          </div>` : nothing}
          <div class="la-pages"></div>
        </div>
        ${zv && d && (zv === 'wysiwyg' || d.pdf) ? html`<nav class="la-zoom" aria-label="Zoom" @mousedown=${(e: Event) => e.preventDefault()}>
          <button title="Verkleinern (Strg+Minus)" aria-label="Verkleinern" ?disabled=${this.zoom[zv] <= ZOOM_MIN} @click=${() => this.zoomStep(-1)}>−</button>
          <button class="la-zoom-value" title="Zurück auf 100 %" @click=${() => this.setZoom(1)}>${Math.round(this.zoom[zv] * 100)} %</button>
          <button title="Vergrößern (Strg+Plus)" aria-label="Vergrößern" ?disabled=${this.zoom[zv] >= ZOOM_MAX} @click=${() => this.zoomStep(1)}>+</button>
          <button title="Seitenbreite" aria-label="Seitenbreite" @click=${() => this.zoomToWidth()}>↔</button>
        </nav>` : nothing}
      </div>
      <div class="la-bar">
        <button class="la-bar-toggle" @click=${() => { this.panel = this.panel === 'problems' ? 'closed' : 'problems'; }}>
          ${this.busy ? html`<span class="la-spin"></span> Übersetze … ${this.progress}` : html`${errors ? html`<b class="la-err">${errors} Fehler</b>` : 'Keine Fehler'} · ${problems.length - errors} Hinweise`}
          ${this.todoCount()?.open ? html` · <span class="la-todo">${this.todoCount()!.open === 1 ? '1 offener Kommentar' : `${this.todoCount()!.open} offene Kommentare`}</span>` : nothing}
          ${d?.pdfAt ? html` · PDF von ${new Date(d.pdfAt).toLocaleTimeString()}` : nothing}
          <span class="la-chev">${this.panel === 'closed' ? '▴' : '▾'}</span>
        </button>
        ${this.panel === 'problems' ? html`<ul class="la-problems">
          ${problems.length ? problems.map(p => html`<li class="la-${p.severity}" @click=${() => this.goTo(p)} title=${p.line ? 'Klick: zur Stelle' : ''}>
            <span class="la-sev">${p.severity === 'error' ? '✖' : '⚠'}</span><span class="la-msg">${p.message}</span>${p.line ? html`<span class="la-where">${p.file ?? ''}:${p.line}</span>` : nothing}</li>`)
            : html`<li class="la-none">Keine Meldungen.</li>`}
        </ul>` : nothing}
        ${this.panel === 'log' ? html`<pre class="la-log">${d?.log ?? ''}</pre>` : nothing}
        ${this.panel === 'values' ? this.renderValues() : nothing}
      </div>`;
  }
}

const TABLE = `\\begin{table}[htbp]
  \\centering
  \\caption{Beschriftung}
  \\label{tab:neu}
  \\begin{tabular}{lll}
    \\hline
    Spalte 1 & Spalte 2 & Spalte 3 \\\\
    \\hline
    a & b & c \\\\
    \\hline
  \\end{tabular}
\\end{table}`;
