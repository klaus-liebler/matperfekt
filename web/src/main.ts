import './style.css';
import * as monaco from 'monaco-editor/editor/editor.api';
import 'monaco-editor/languages/definitions/csharp/register';
import EditorWorker from 'monaco-editor/editor/editor.worker.start?worker';
import { library, byType, onLibraryChange, replaceBlocks } from './engine/library';
import { Simulator } from './engine/simulator';
import type { Model } from './engine/model';
import { DiagramEditor } from './ui/diagram';
import { drawScope } from './ui/scope';
import { sampleCs } from './sample.cs';
import { Monitor } from './ui/monitor';
import { compileCSharp, CS_PREFIX } from './csharp/dotnet';

(self as any).MonacoEnvironment = { getWorker: () => new EditorWorker() };
const $ = <T extends HTMLElement>(s: string) => document.querySelector(s) as T;
const log = (s: string) => { const c = $('#console'); c.textContent += s + '\n'; c.scrollTop = c.scrollHeight; };

// Beispielmodell: Regelkreis mit PI-Regler und PT1-Strecke
const model: Model = {
  stopTime: 10, step: 0.01,
  blocks: [
    { id: 'Step1', type: 'Step', x: 30, y: 60, params: { Zeit: 1, Endwert: 1 } },
    { id: 'Sum2', type: 'Sum', x: 190, y: 60, params: { Vorzeichen2: -1 } },
    { id: 'PID3', type: 'PID', x: 340, y: 60, params: { Kp: 2, Ki: 1 } },
    { id: 'PT14', type: 'PT1', x: 490, y: 60, params: { K: 1, T: 0.5 } },
    { id: 'Scope5', type: 'Scope', x: 660, y: 130, params: {} },
  ],
  lines: [
    { from: { block: 'Step1', port: 0 }, to: { block: 'Sum2', port: 0 } },
    { from: { block: 'Sum2', port: 0 }, to: { block: 'PID3', port: 0 } },
    { from: { block: 'PID3', port: 0 }, to: { block: 'PT14', port: 0 } },
    { from: { block: 'PT14', port: 0 }, to: { block: 'Sum2', port: 1 } },
    { from: { block: 'Step1', port: 0 }, to: { block: 'Scope5', port: 0 } },
    { from: { block: 'PT14', port: 0 }, to: { block: 'Scope5', port: 1 } },
  ],
};

// Palette
const pal = $('#palette');
function renderPalette() {
  pal.replaceChildren();
  for (const cat of [...new Set(library.map(b => b.category))]) {
    const h = document.createElement('h4'); h.textContent = cat; pal.appendChild(h);
    for (const b of library.filter(b => b.category === cat)) {
      const d = document.createElement('div');
      d.className = 'item' + (b.type.startsWith(CS_PREFIX) ? ' cs' : ''); d.textContent = b.label ?? b.type; d.draggable = true;
      d.title = b.type.startsWith(CS_PREFIX) ? 'C#-Block' : '';
      d.dataset.type = b.type;
      d.ondragstart = e => e.dataTransfer!.setData('text/plain', b.type);
      pal.appendChild(d);
    }
  }
}
renderPalette();
onLibraryChange(() => { renderPalette(); editor.render(); });

const editor = new DiagramEditor($('#diagram') as unknown as SVGSVGElement, model);
editor.onSelect = b => {
  const body = $('#propbody');
  if (!b) { body.innerHTML = '<p class="hint">Block anklicken. Blöcke aus der Bibliothek hineinziehen, Ausgang→Eingang ziehen zum Verbinden, Entf löscht.</p>'; return; }
  const bt = byType.get(b.type);
  body.innerHTML = `<p><b>${b.id}</b> (${bt?.label ?? b.type})</p>`;
  if (!bt) { body.insertAdjacentHTML('beforeend', '<p class="hint">Blocktyp fehlt. C#-Code neu kompilieren.</p>'); return; }
  if (!bt.params.length) body.insertAdjacentHTML('beforeend', '<p class="hint">Keine Parameter</p>');
  for (const p of bt.params) {
    const l = document.createElement('label');
    l.innerHTML = `${p.name}${p.tunable ? ' <span title="im Betrieb einstellbar (Tune)">⚙</span>' : ''}<input type="number" step="any" value="${b.params[p.name]}">`;
    l.querySelector('input')!.onchange = e => { b.params[p.name] = +(e.target as HTMLInputElement).value; editor.render(); run(); };
    body.appendChild(l);
  }
};
editor.onSelect(null);

// Simulation
let last: { t: number[]; s: number[][]; n: string[] } = { t: [], s: [], n: [] };
function run() {
  model.stopTime = +($('#stop') as HTMLInputElement).value; model.step = +($('#h') as HTMLInputElement).value;
  try {
    const t0 = performance.now();
    const res = new Simulator(model).run();
    const ms = (performance.now() - t0).toFixed(1);
    const [id, series] = [...res.scopes.entries()][0] ?? [];
    const names = id ? model.lines.filter(l => l.to.block === id).sort((a, b) => a.to.port - b.to.port).map(l => l.from.block) : [];
    last = { t: res.t, s: series ?? [], n: names };
    drawScope($('#scope') as HTMLCanvasElement, last.t, last.s, last.n);
    $('#status').textContent = `${res.t.length} Schritte in ${ms} ms`;
  } catch (e) { $('#status').textContent = '⚠ ' + (e as Error).message; log('Fehler: ' + (e as Error).message); }
}
$('#run').onclick = run;
new ResizeObserver(() => drawScope($('#scope') as HTMLCanvasElement, last.t, last.s, last.n)).observe($('#scope'));

// Tabs + Monaco (lazy)
let mon: monaco.editor.IStandaloneCodeEditor | undefined;
document.querySelectorAll<HTMLButtonElement>('#bottom nav button').forEach(btn => btn.onclick = () => {
  document.querySelectorAll('#bottom nav button, .tab').forEach(e => e.classList.remove('on'));
  btn.classList.add('on'); $('#tab-' + btn.dataset.tab).classList.add('on');
  if (btn.dataset.tab === 'code') ensureMonaco();
  if (btn.dataset.tab === 'scope') drawScope($('#scope') as HTMLCanvasElement, last.t, last.s, last.n);
});

function ensureMonaco() {
  mon ??= monaco.editor.create($('#monaco'), { value: sampleCs, language: 'csharp', automaticLayout: true, minimap: { enabled: false }, fontSize: 13 });
  return mon;
}

// C#-Blöcke: Roslyn im Browser
const csStatus = $('#csstatus');
async function compile(): Promise<boolean> {
  const ed = ensureMonaco();
  const btn = $('#cscompile') as HTMLButtonElement;
  btn.disabled = true;
  try {
    const { result, types } = await compileCSharp(ed.getValue(), m => (csStatus.textContent = m));
    monaco.editor.setModelMarkers(ed.getModel()!, 'csharp', result.diagnostics.map(d => ({
      severity: d.severity === 'error' ? monaco.MarkerSeverity.Error : monaco.MarkerSeverity.Warning,
      message: `${d.id}: ${d.message}`,
      startLineNumber: d.line + 1, startColumn: d.column + 1, endLineNumber: d.endLine + 1, endColumn: d.endColumn + 1,
    })));
    const errors = result.diagnostics.filter(d => d.severity === 'error');
    for (const d of result.diagnostics) log(`C# ${d.severity === 'error' ? 'Fehler' : 'Warnung'} ${d.id} (Zeile ${d.line + 1}): ${d.message}`);
    if (!result.success) { csStatus.textContent = `⚠ ${errors.length} Fehler`; return false; }
    replaceBlocks(CS_PREFIX, types);
    csStatus.textContent = `✓ ${types.length} Block/Blöcke in ${result.milliseconds.toFixed(0)} ms kompiliert: ${types.map(t => t.label).join(', ')}`;
    return true;
  } catch (e) {
    csStatus.textContent = '⚠ ' + (e as Error).message;
    log('C#: ' + (e as Error).message);
    return false;
  } finally { btn.disabled = false; }
}
$('#cscompile').onclick = () => compile();

// Für automatisierte Browser-Tests
(window as any).mp = { model, editor, run, compile, scope: () => last, setSource: (s: string) => ensureMonaco().setValue(s) };

// Monitor & Tune über WebUSB (Protokoll: docs/protocol.md)
new Monitor($('#hw') as HTMLButtonElement, $('#live') as HTMLCanvasElement, $('#hwparams'), log,
  () => $('#tab-live').classList.contains('on'));

run();
