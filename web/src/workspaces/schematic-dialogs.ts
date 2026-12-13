// Fenster des Schaltplans: „Bauteil…“ (Auswahl mit Suche, Gruppen und Vorschau, Taste A wie in KiCad) und die
// Eigenschaften eines Bauteils (Doppelklick): Name, Wert bzw. Quellenangabe, Modell mit Parametertabelle. Beide als
// <dialog> mit showModal; das Ergebnis kommt als Promise zurück, geändert wird erst in schematic-app.ts.
import { html, nothing, render, svg, type TemplateResult } from 'lit';
import { live } from 'lit/directives/live.js';
import type { Part, PartKind, Schematic } from '../schematic/model';
import { nameProblem, SYMBOLS } from '../schematic/symbols';
import { LIBRARY, MODEL_TYPE, PARAMS, planModels, type ModelType } from '../schematic/library';
import { formatSource, parseSource, SOURCE_FIELDS, type SourceSpec } from '../schematic/sources';
import type { FoundModel, LibFolder } from './schematic-libs';

/** Schaltzeichen als kleines SVG (Vorschau in den Fenstern) */
export function symbolPreview(kind: PartKind, size = 72): TemplateResult {
  const sym = SYMBOLS[kind], [x0, y0, x1, y1] = sym.box, pad = 6;
  return html`<svg class="sch-preview" width=${size} height=${size} viewBox="${x0 - pad} ${y0 - pad} ${x1 - x0 + 2 * pad} ${y1 - y0 + 2 * pad}">
    ${sym.paths.map(d => svg`<path class="sch-stroke" d=${d}></path>`)}
    ${(sym.circles ?? []).map(c => svg`<circle class="sch-stroke" cx=${c.c[0]} cy=${c.c[1]} r=${c.r}></circle>`)}
    ${(sym.filled ?? []).map(d => svg`<path class="sch-fill" d=${d}></path>`)}
    ${(sym.marks ?? []).map(m => svg`<text class="sch-mark" x=${m.at[0]} y=${m.at[1] + 3.5}>${m.text}</text>`)}
  </svg>`;
}

/** Ein Eintrag im Auswahlfenster: Symbol (mit Vorgabewert) oder Modell aus Bibliothek bzw. Plan */
export interface PickEntry { kind: PartKind; value: string; title: string; sub: string; group: string; search: string;
  /** Modell aus einer Bibliotheksdatei (wird beim Platzieren eingebunden) */
  lib?: FoundModel;
  /** Grund, warum es sich nicht platzieren lässt (kein passendes Symbol) */
  disabled?: string }

/** Gruppe eines Modells aus einer Datei: Projekt oder Name des Bibliotheksordners */
export const libGroup = (m: FoundModel) => (m.folder ? `Ordner ${m.folder.handle.name}` : 'Projekt');

export function pickEntries(s: Schematic, libs: FoundModel[] = []): PickEntry[] {
  const out: PickEntry[] = [];
  for (const sym of Object.values(SYMBOLS))
    out.push({ kind: sym.kind, value: sym.value, title: sym.label, sub: sym.help, group: sym.category, search: `${sym.label} ${sym.keywords ?? ''} ${sym.help} ${sym.prefix}` });
  const kindFor = (type: string): PartKind | undefined => (Object.entries(MODEL_TYPE).find(([, t]) => t === type)?.[0] as PartKind | undefined);
  for (const m of planModels(s.notes)) {
    const kind = kindFor(m.type === 'SUBCKT' ? 'SUBCKT' : m.type);
    if (kind) out.push({ kind, value: m.name, title: m.name, sub: `Modell im Plan (${m.type})`, group: 'Modelle im Plan', search: `${m.name} ${m.type} ${SYMBOLS[kind].label}` });
  }
  for (const m of LIBRARY) {
    if (m.name === m.type) continue;   // Standardwerte (D, NPN …) braucht man nicht auszuwählen
    out.push({ kind: m.kinds[0], value: m.name, title: m.name, sub: m.label, group: 'Bibliothek', search: `${m.name} ${m.label} ${SYMBOLS[m.kinds[0]].label} ${SYMBOLS[m.kinds[0]].keywords ?? ''}` });
  }
  for (const m of libs) {
    const kind = m.kinds[0] ?? 'D';
    const sub = [m.comment, `${m.type === 'SUBCKT' ? `Unterschaltung (${m.pins.join(' ')})` : `.model ${m.type}`} in ${m.file}`].filter(Boolean).join(' · ');
    out.push({ kind, value: m.name, title: m.name, sub, group: libGroup(m), lib: m, ...(m.kinds.length ? {} : { disabled: m.note ?? 'kein passendes Symbol' }),
      search: `${m.name} ${m.comment} ${m.file} ${m.type} ${m.kinds.map(k => `${SYMBOLS[k].label} ${SYMBOLS[k].keywords ?? ''}`).join(' ')}` });
  }
  return out;
}

const GROUPS = ['Alle', 'Passive Bauteile', 'Halbleiter', 'Quellen', 'Verstärker', 'Bibliothek', 'Modelle im Plan'];

/** Bibliotheken für das Auswahlfenster: lesen (ask: nach Klick auch um Zugriff auf gemerkte Ordner bitten), Ordner hinzufügen */
export interface LibSource {
  load(ask: boolean): Promise<{ models: FoundModel[]; locked: LibFolder[] }>;
  addFolder?(): Promise<boolean>;
}

export interface PickResult { kind: PartKind; value: string; lib?: FoundModel }

function dialogHost(cls: string): HTMLDialogElement {
  const d = document.createElement('dialog');
  d.className = `sch-dialog ${cls}`;
  document.body.appendChild(d);
  return d;
}

/** „Bauteil…“: Suche, Gruppen, Liste, Vorschau. Enter oder Doppelklick übernimmt. */
export function pickPart(s: Schematic, last?: string, source?: LibSource): Promise<PickResult | undefined> {
  const d = dialogHost('sch-pick');
  let entries = pickEntries(s), locked: LibFolder[] = [], loading = !!source;
  let query = '', group = 'Alle', sel = 0;
  return new Promise(resolve => {
    const done = (r?: PickResult) => { d.close(); d.remove(); resolve(r); };
    const take = (e?: PickEntry) => { if (e && !e.disabled) done({ kind: e.kind, value: e.value, ...(e.lib ? { lib: e.lib } : {}) }); };
    const load = async (ask: boolean) => {
      if (!source) return;
      loading = true; draw();
      const keep = visible()[sel]?.value;
      const r = await source.load(ask).catch(() => ({ models: [], locked: [] }));
      entries = pickEntries(s, r.models); locked = r.locked; loading = false;
      const i = visible().findIndex(e => e.value === keep);
      if (i >= 0) sel = i;
      draw();
    };
    const groups = () => [...GROUPS, ...new Set(entries.filter(e => e.lib).map(e => e.group))];
    const visible = () => {
      const words = query.toLowerCase().split(/\s+/).filter(Boolean);
      return entries.filter(e => (group === 'Alle' || e.group === group) && words.every(w => e.search.toLowerCase().includes(w)));
    };
    const draw = () => {
      const list = visible();
      sel = Math.max(0, Math.min(sel, list.length - 1));
      const cur = list[sel];
      render(html`<form method="dialog" @submit=${(e: Event) => { e.preventDefault(); take(cur); }}>
        <h3>Bauteil</h3>
        <input class="sch-pick-search" type="search" placeholder="Suchen: Name, Modell, Art …" .value=${live(query)} autofocus
          @input=${(e: Event) => { query = (e.target as HTMLInputElement).value; sel = 0; draw(); }}
          @keydown=${(e: KeyboardEvent) => {
            if (e.key === 'ArrowDown') { sel++; draw(); e.preventDefault(); }
            if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); draw(); e.preventDefault(); }
          }}>
        <div class="sch-pick-body">
          <ul class="sch-pick-groups">${groups().map(g => html`<li class=${g === group ? 'on' : ''} @click=${() => { group = g; sel = 0; draw(); }}>${g}</li>`)}
            ${locked.map(f => html`<li class="locked" title="Nach einem Neustart fragt der Browser erneut nach dem Zugriff" @click=${() => load(true)}>Ordner ${f.handle.name}: Zugriff erlauben</li>`)}
            ${loading ? html`<li class="none">Bibliotheken werden gelesen …</li>` : nothing}</ul>
          <ul class="sch-pick-list">${list.map((e, i) => html`<li class=${[i === sel ? 'on' : '', e.disabled ? 'disabled' : ''].join(' ')} data-value=${e.value} @click=${() => { sel = i; draw(); }}
            @dblclick=${() => take(e)}><b>${e.title}</b><span>${e.lib || e.group === 'Bibliothek' || e.group === 'Modelle im Plan' ? (e.disabled ? '–' : SYMBOLS[e.kind].label) : e.value}</span></li>`)}
            ${list.length ? nothing : html`<li class="none">Nichts gefunden</li>`}</ul>
          <div class="sch-pick-preview">${cur ? html`${cur.disabled ? nothing : symbolPreview(cur.kind, 120)}<b>${cur.title}</b><p>${cur.sub}</p>${cur.disabled ? html`<p class="error">${cur.disabled}</p>` : nothing}
            ${cur.lib?.folder ? html`<p class="hint">Beim Platzieren wird die Datei nach „bibliotheken/“ ins Projekt kopiert und eingebunden.</p>` : cur.lib ? html`<p class="hint">Beim Platzieren wird die Datei per .include eingebunden.</p>` : nothing}` : nothing}</div>
        </div>
        <div class="sch-dialog-buttons">${source?.addFolder ? html`<button type="button" class="left" title="Ordner mit SPICE-Modellen (.lib, .mod, .sub, .spice …) merken, z. B. Herstellermodelle"
          @click=${async () => { if (await source.addFolder!()) await load(false); }}>Bibliotheksordner…</button>` : nothing}
          <button type="button" @click=${() => done()}>Abbrechen</button><button type="submit" class="primary" ?disabled=${!cur || !!cur.disabled}>Platzieren</button></div>
      </form>`, d);
      d.querySelector('.sch-pick-list li.on')?.scrollIntoView({ block: 'nearest' });
    };
    if (last) { const i = entries.findIndex(e => e.value === last); if (i >= 0) sel = i; }
    d.addEventListener('cancel', e => { e.preventDefault(); done(); });
    draw();
    d.showModal();
    d.querySelector<HTMLInputElement>('.sch-pick-search')?.focus();
    void load(false);
  });
}

/** Ergebnis des Eigenschaften-Fensters: neuer Name und Wert, dazu ggf. ein .model für den Plan */
export interface PartEdit { name: string; value: string; model?: { name: string; type: ModelType; params: Record<string, string> };
  /** Modell aus einer Bibliotheksdatei, die der Plan noch nicht einbindet */
  lib?: FoundModel }

/** Eigenschaften eines Bauteils (Doppelklick) */
export function editPart(p: Part, s: Schematic, libs: FoundModel[] = []): Promise<PartEdit | undefined> {
  const sym = SYMBOLS[p.kind], type = MODEL_TYPE[p.kind], d = dialogHost('sch-edit');
  const plan = planModels(s.notes);
  let name = p.name, value = p.value.trim() || sym.value, error = '';
  const isSource = p.kind === 'V' || p.kind === 'I';
  let src: SourceSpec = parseSource(value);
  // Modell: erstes Wort des Werts, der Rest (z. B. Fläche) bleibt
  let model = value.split(/\s+/)[0], extra = value.split(/\s+/).slice(1).join(' ');
  const options = () => {
    if (!type) return [];
    const fromPlan = plan.filter(m => m.type === type).map(m => ({ name: m.name, label: `${m.name} (im Plan)` }));
    const fromLib = LIBRARY.filter(m => m.type === type && (type === 'SUBCKT' || m.kinds.includes(p.kind) || m.name === m.type) && !fromPlan.some(f => f.name.toUpperCase() === m.name.toUpperCase()))
      .map(m => ({ name: m.name, label: `${m.name}: ${m.label}` }));
    const fromFiles = libs.filter(m => m.kinds.includes(p.kind) && ![...fromPlan, ...fromLib].some(f => f.name.toUpperCase() === m.name.toUpperCase()))
      .map(m => ({ name: m.name, label: `${m.name}: ${m.comment ? m.comment.slice(0, 50) + ' · ' : ''}${m.folder ? `Ordner ${m.folder.handle.name}/` : ''}${m.file}` }));
    const list = [...fromPlan, ...fromLib, ...fromFiles];
    if (model && !list.some(o => o.name.toUpperCase() === model.toUpperCase())) list.unshift({ name: model, label: `${model} (nicht gefunden: .include/.lib?)` });
    return list;
  };
  const fileModel = (m: string) => (plan.some(x => x.name.toUpperCase() === m.toUpperCase()) || LIBRARY.some(x => x.name.toUpperCase() === m.toUpperCase())
    ? undefined : libs.find(x => x.name.toUpperCase() === m.toUpperCase()));
  const sourceParams = (m: string) => {
    const inPlan = plan.find(x => x.name.toUpperCase() === m.toUpperCase());
    if (inPlan) return { ...inPlan.params };
    const file = fileModel(m);
    if (file) return { ...file.params };
    const lib = LIBRARY.find(x => x.name.toUpperCase() === m.toUpperCase());
    return { ...(lib?.params ?? {}) };
  };
  let params = type && type !== 'SUBCKT' ? sourceParams(model) : {};
  let original = JSON.stringify(params);
  return new Promise(resolve => {
    const done = (r?: PartEdit) => { d.close(); d.remove(); resolve(r); };
    const submit = () => {
      const problem = nameProblem(p.kind, name.trim());
      if (problem) { error = problem; draw(); return; }
      if (s.parts.some(o => o !== p && o.name.toUpperCase() === name.trim().toUpperCase())) { error = `${name.trim()} gibt es schon`; draw(); return; }
      const v = isSource ? formatSource(src) : type ? [model, extra].filter(Boolean).join(' ') : value.trim();
      const file = type ? fileModel(model) : undefined;
      const changed = type && type !== 'SUBCKT' && !file && JSON.stringify(params) !== original;
      done({ name: name.trim(), value: v, ...(changed ? { model: { name: model, type, params } } : {}), ...(file ? { lib: file } : {}) });
    };
    const field = (label: string, val: string, set: (v: string) => void, hint = '') => html`<label class="row"><span>${label}</span>
      <input .value=${live(val)} @input=${(e: Event) => set((e.target as HTMLInputElement).value)}>${hint ? html`<small>${hint}</small>` : nothing}</label>`;
    const sourceForm = () => html`
      <div class="sch-src-kinds">${(['dc', 'sine', 'pulse', 'free'] as const).map(k => html`<label><input type="radio" name="sk" .checked=${live(src.kind === k)}
        @change=${() => { src = k === 'free' ? { ...src, kind: k, text: formatSource({ ...src, ac: '' }) } : { ...src, kind: k, args: SOURCE_FIELDS[k].map((f, i) => (src.kind === k ? src.args[i] : undefined) ?? f.def) }; draw(); }}>
        ${{ dc: 'Gleichwert', sine: 'Sinus', pulse: 'Puls', free: 'Frei (SPICE)' }[k]}</label>`)}</div>
      ${src.kind === 'free' ? field('Angabe', src.text, v => { src.text = v; }, 'z. B. PWL(0 0 1m 5), EXP(…), SFFM(…)')
        : SOURCE_FIELDS[src.kind].map((f, i) => field(f.label, src.args[i] ?? '', v => { src.args[i] = v; }))}
      ${field('AC-Amplitude', src.ac, v => { src.ac = v; }, 'für .ac (Kleinsignal), leer = keine')}`;
    const modelForm = () => html`
      <label class="row"><span>Modell</span><select @change=${(e: Event) => { model = (e.target as HTMLSelectElement).value; params = sourceParams(model); original = JSON.stringify(params); draw(); }}>
        ${options().map(o => html`<option value=${o.name} ?selected=${o.name.toUpperCase() === model.toUpperCase()}>${o.label}</option>`)}</select></label>
      ${field('Weitere Angaben', extra, v => { extra = v; }, 'z. B. Fläche (area) oder M=2')}
      ${fileModel(model) ? fileInfo(fileModel(model)!) : type && type !== 'SUBCKT' ? html`<table class="sch-params"><thead><tr><th>Parameter</th><th>Wert</th><th>Bedeutung</th><th>Vorgabe</th></tr></thead><tbody>
        ${PARAMS[type].map(pi => html`<tr><td>${pi.name}</td><td><input size="9" .value=${live(params[pi.name] ?? '')} placeholder=${pi.def}
          @input=${(e: Event) => { params[pi.name] = (e.target as HTMLInputElement).value.trim(); if (!params[pi.name]) delete params[pi.name]; }}></td>
          <td>${pi.label}${pi.unit ? html` <small>(${pi.unit})</small>` : nothing}</td><td><small>${pi.def}</small></td></tr>`)}
        ${Object.keys(params).filter(k => !PARAMS[type].some(pi => pi.name === k)).map(k => html`<tr><td>${k}</td><td><input size="9" .value=${live(params[k])}
          @input=${(e: Event) => { params[k] = (e.target as HTMLInputElement).value.trim(); }}></td><td colspan="2"><small>weiterer Parameter</small></td></tr>`)}
      </tbody></table>
      <p class="hint">Geänderte Parameter landen als <code>.model ${model} ${type}(…)</code> im Plan und gelten für alle Bauteile mit diesem Modell.</p>` : nothing}`;
    const fileInfo = (m: FoundModel) => html`<p class="hint">${m.comment ? html`${m.comment}<br>` : nothing}Herstellermodell aus <code>${m.folder ? `Ordner ${m.folder.handle.name}/` : ''}${m.file}</code>
      (${m.type === 'SUBCKT' ? `Unterschaltung, Anschlüsse ${m.pins.join(' ')} = ${SYMBOLS[p.kind].pins.map(x => x.name).join(' ')}` : `.model ${m.type}`}).
      Die Werte stehen in der Datei; zum Ändern ein eigenes Modell im Plan anlegen.</p>
      ${Object.keys(m.params).length ? html`<table class="sch-params"><tbody>${Object.entries(m.params).map(([k, v]) => html`<tr><td>${k}</td><td>${v}</td><td>${(PARAMS[m.type as Exclude<ModelType, 'SUBCKT'>] ?? []).find(x => x.name === k)?.label ?? ''}</td></tr>`)}</tbody></table>` : nothing}`;
    const draw = () => render(html`<form method="dialog" @submit=${(e: Event) => { e.preventDefault(); submit(); }}>
      <div class="sch-edit-head">${symbolPreview(p.kind, 64)}<h3>${sym.label}</h3></div>
      ${field('Name', name, v => { name = v; }, `beginnt mit ${sym.prefix}`)}
      ${isSource ? sourceForm() : type ? modelForm() : field('Wert', value, v => { value = v; }, sym.help)}
      ${error ? html`<p class="error">${error}</p>` : nothing}
      <div class="sch-dialog-buttons"><button type="button" @click=${() => done()}>Abbrechen</button><button type="submit" class="primary">Übernehmen</button></div>
    </form>`, d);
    d.addEventListener('cancel', e => { e.preventDefault(); done(); });
    draw();
    d.showModal();
  });
}
