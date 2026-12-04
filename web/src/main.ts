import './style.css';
import * as monaco from 'monaco-editor/editor/editor.api';
import 'monaco-editor/languages/definitions/csharp/register';
import EditorWorker from 'monaco-editor/editor/editor.worker.start?worker';
import { library, byType } from './engine/library';
import { Simulator } from './engine/simulator';
import type { Model } from './engine/model';
import { DiagramEditor } from './ui/diagram';
import { drawScope } from './ui/scope';
import { sampleCs } from './sample.cs';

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
for (const cat of [...new Set(library.map(b => b.category))]) {
  pal.insertAdjacentHTML('beforeend', `<h4>${cat}</h4>`);
  for (const b of library.filter(b => b.category === cat)) {
    const d = document.createElement('div');
    d.className = 'item'; d.textContent = b.type; d.draggable = true;
    d.ondragstart = e => e.dataTransfer!.setData('text/plain', b.type);
    pal.appendChild(d);
  }
}

const editor = new DiagramEditor($('#diagram') as unknown as SVGSVGElement, model);
editor.onSelect = b => {
  const body = $('#propbody');
  if (!b) { body.innerHTML = '<p class="hint">Block anklicken. Blöcke aus der Bibliothek hineinziehen, Ausgang→Eingang ziehen zum Verbinden, Entf löscht.</p>'; return; }
  const bt = byType.get(b.type)!;
  body.innerHTML = `<p><b>${b.id}</b> (${b.type})</p>` + (bt.params.length ? '' : '<p class="hint">Keine Parameter</p>');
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
  if (btn.dataset.tab === 'code' && !mon) mon = monaco.editor.create($('#monaco'), { value: sampleCs, language: 'csharp', automaticLayout: true, minimap: { enabled: false }, fontSize: 13 });
  if (btn.dataset.tab === 'scope') drawScope($('#scope') as HTMLCanvasElement, last.t, last.s, last.n);
});

// Monitor & Tune (Web Serial) – Protokollentwurf: Gerät sendet "S <t> <v1> <v2>\n", Browser sendet "P <name> <wert>\n"
$('#hw').onclick = async () => {
  const serial = (navigator as any).serial;
  if (!serial) { log('Web Serial wird von diesem Browser nicht unterstützt (Chrome oder Edge nötig).'); return; }
  try {
    const port = await serial.requestPort();
    await port.open({ baudRate: 115200 });
    log('Verbunden. Warte auf Zeilen im Format "S <t> <v1> <v2>" …');
    const reader = port.readable.pipeThrough(new TextDecoderStream()).getReader();
    let buf = '';
    for (;;) {
      const { value, done } = await reader.read(); if (done) break;
      buf += value; const lines = buf.split('\n'); buf = lines.pop()!;
      for (const l of lines) log(l.trim());
    }
  } catch (e) { log('Hardware: ' + (e as Error).message); }
};

run();
