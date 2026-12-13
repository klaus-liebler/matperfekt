// Schaltplan → SPICE-Netzliste. Verbunden ist, was sich an einem Punkt trifft: Leitungsenden, Anschlüsse,
// Netznamen, auch ein Ende mitten auf einer Leitung (T-Abzweig). Leitungen, die sich nur kreuzen, sind nicht verbunden.
// Netze heißen wie ihr Netzname, Masse "0", sonst N001, N002 … wie in LTspice.
import { inside, key, place, samePt, type Part, type Pt, type Schematic } from './model';
import { SYMBOLS, symbolOf } from './symbols';
import { libModel, MODEL_TYPE, modelText } from './library';
import type { LibEntry } from './libfiles';

export interface Net { name: string; points: Pt[]; named: boolean }

export interface Netlist {
  text: string;
  nets: Net[];
  /** Netz je Punktschlüssel "x,y" (Anschlüsse, Leitungsenden, Netznamen) */
  netOf: Map<string, Net>;
  /** Knoten je Bauteil in Pin-Reihenfolge */
  nodes: Map<Part, string[]>;
  /** Zeile (1-basiert) je Bauteil in text, für Fehlermeldungen „Zeile n“ */
  lineOf: Map<number, Part>;
  warnings: string[];
}

/** Anschlüsse eines Bauteils auf dem Blatt */
export const pinsOf = (p: Part): Pt[] => symbolOf(p).pins.map(pin => place(p, pin.at));

class Union {
  private parent = new Map<string, string>();
  find(a: string): string {
    let r = a;
    while (this.parent.has(r) && this.parent.get(r) !== r) r = this.parent.get(r)!;
    this.parent.set(a, r);
    return r;
  }
  add(a: string) { if (!this.parent.has(a)) this.parent.set(a, a); }
  join(a: string, b: string) { this.add(a); this.add(b); const ra = this.find(a), rb = this.find(b); if (ra !== rb) this.parent.set(rb, ra); }
}

/** Alle Netze: verbundene Punkte mit Namen */
export function connectivity(s: Schematic): { nets: Net[]; netOf: Map<string, Net>; warnings: string[] } {
  const u = new Union(), pts = new Map<string, Pt>(), warnings: string[] = [];
  const add = (p: Pt) => { const k = key(p); pts.set(k, p); u.add(k); return k; };
  for (const w of s.wires) u.join(add(w.a), add(w.b));
  for (const p of s.parts) for (const pin of pinsOf(p)) add(pin);
  for (const f of s.flags) add([f.x, f.y]);
  // Punkte mitten auf einer Leitung gehören zu ihr
  for (const [k, p] of pts) for (const w of s.wires) if (inside(p, w.a, w.b)) u.join(k, key(w.a));
  const groups = new Map<string, Pt[]>();
  for (const [k, p] of pts) { const r = u.find(k); groups.set(r, [...(groups.get(r) ?? []), p]); }
  const names = new Map<string, Set<string>>();
  for (const f of s.flags) { const r = u.find(key([f.x, f.y])); names.set(r, (names.get(r) ?? new Set()).add(f.name.trim() === '' ? '?' : f.name.trim())); }
  const nets: Net[] = [], netOf = new Map<string, Net>();
  // Erst benannte Netze, dann die übrigen in der Reihenfolge der Bauteile (stabile Namen N001 …)
  const order: string[] = [];
  for (const p of [...s.parts].sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true })))
    for (const pin of pinsOf(p)) { const r = u.find(key(pin)); if (!order.includes(r)) order.push(r); }
  for (const r of groups.keys()) if (!order.includes(r)) order.push(r);
  let n = 0;
  for (const r of order) {
    const given = [...(names.get(r) ?? [])];
    if (given.length > 1) {
      const pick = given.includes('0') ? '0' : given[0];
      warnings.push(`Netz mit mehreren Namen (${given.join(', ')}): verwendet wird ${pick}`);
      given.splice(0, given.length, pick);
    }
    const net: Net = { name: given[0] ?? `N${String(++n).padStart(3, '0')}`, points: groups.get(r)!, named: given.length > 0 };
    nets.push(net);
    for (const p of net.points) netOf.set(key(p), net);
  }
  // Gleich benannte, aber nicht verbundene Netze sind über den Namen verbunden (wie in LTspice): Punkte zusammenlegen
  const byName = new Map<string, Net>();
  for (const net of [...nets]) {
    const first = byName.get(net.name);
    if (!first) { byName.set(net.name, net); continue; }
    first.points.push(...net.points);
    for (const p of net.points) netOf.set(key(p), first);
    nets.splice(nets.indexOf(net), 1);
  }
  return { nets, netOf, warnings };
}

/** Das Netz unter einem Punkt: auf einem Anschluss, Leitungsende, Netznamen oder irgendwo auf einer Leitung */
export function netAt(s: Schematic, netOf: Map<string, Net>, p: Pt): Net | undefined {
  const direct = netOf.get(key(p));
  if (direct) return direct;
  const w = s.wires.find(w => inside(p, w.a, w.b));
  return w && netOf.get(key(w.a));
}

/** Modellname eines Bauteils (Wert, sonst Vorgabe des Symbols); bei Transistoren das erste Wort */
export const modelName = (p: Part) => (p.value.trim() || SYMBOLS[p.kind].value).split(/\s+/)[0];

/** Modelle aus Bibliotheksdateien: included aus den Dateien, die der Plan einbindet; available aus allen übrigen
 *  (für den Hinweis, welche Datei fehlt) */
export interface LibContext { included: LibEntry[]; available: LibEntry[] }

/** Die Netzliste. title wird zur ersten Zeile (SPICE-Titel). */
export function netlist(s: Schematic, title = 'Schaltplan', libs: LibContext = { included: [], available: [] }): Netlist {
  const directives = s.notes.filter(n => !n.comment).flatMap(n => n.text.split(/\r?\n/)).map(l => l.trim()).filter(Boolean);
  const defined = new Set(directives.flatMap(d => /^\.(?:model|subckt)\s+(\S+)/i.exec(d)?.[1].toUpperCase() ?? []));
  // Unterschaltungen (im Plan oder eingebunden): Bauteile damit werden als X… aufgerufen
  const subckts = new Set([...directives.flatMap(d => /^\.subckt\s+(\S+)/i.exec(d)?.[1].toUpperCase() ?? []),
    ...libs.included.filter(e => e.type === 'SUBCKT').map(e => e.name.toUpperCase())]);
  const fromFile = new Set(libs.included.map(e => e.name.toUpperCase()));
  const { nets, netOf, warnings } = connectivity(s);
  const nodes = new Map<Part, string[]>(), lineOf = new Map<number, Part>();
  const lines = [`* ${title}`];
  const names = new Set<string>();
  const parts = [...s.parts].sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true }));
  if (!parts.length) warnings.push('Der Schaltplan hat keine Bauteile');
  for (const p of parts) {
    const sym = symbolOf(p);
    if (names.has(p.name.toUpperCase())) warnings.push(`${p.name} gibt es zweimal`);
    names.add(p.name.toUpperCase());
    const pins = pinsOf(p), ns = pins.map(pt => netOf.get(key(pt))!.name);
    nodes.set(p, ns);
    pins.forEach((pt, i) => {
      const net = netOf.get(key(pt))!;
      if (net.points.length < 2 && !net.named) warnings.push(`${p.name}: Anschluss ${sym.pins[i].name} ist offen`);
    });
    const value = p.value.trim() || sym.value;
    // Halbleiter-Symbol mit Unterschaltung als Modell: Aufruf X…, Anschlüsse in Symbolreihenfolge (A K, C B E, D G S)
    const x = MODEL_TYPE[p.kind] && MODEL_TYPE[p.kind] !== 'SUBCKT' && subckts.has(modelName(p).toUpperCase());
    lines.push(x ? `X${p.name} ${ns.join(' ')} ${value}` : sym.line ? sym.line(p.name, ns, value) : `${p.name} ${ns.join(' ')} ${value}`);
    lineOf.set(lines.length, p);
  }
  if (!nets.some(n => n.name === '0') && parts.length) warnings.push('Masse fehlt: ein Netz muss „0“ heißen (Massesymbol)');
  // .include ohne gefundene Datei (nicht im Projekt): dort könnte das Modell stehen, also nicht warnen
  const unknownIncludes = directives.filter(d => /^\.(include|inc|lib)\b/i.test(d)).length > new Set(libs.included.map(e => e.file)).size;
  // Modelle aus der eingebauten Bibliothek (library.ts), die benutzt, aber weder im Plan noch eingebunden sind
  const used = new Map<string, Part>();
  for (const p of parts) if (MODEL_TYPE[p.kind]) used.set(modelName(p).toUpperCase(), p);
  for (const [m, p] of used) {
    if (defined.has(m) || fromFile.has(m)) continue;
    const lib = libModel(m);
    const elsewhere = libs.available.find(e => e.name.toUpperCase() === m);
    if (lib) lines.push(...modelText(lib).split('\n'));
    else if (elsewhere) warnings.push(`${p.name}: Modell „${modelName(p)}“ steht in ${elsewhere.file}, das der Plan nicht einbindet (.include)`);
    else if (!unknownIncludes) warnings.push(`${p.name}: Modell „${modelName(p)}“ ist weder im Plan (.model/.subckt) noch in der Bibliothek`);
  }
  lines.push(...directives.filter(d => !/^\.end$/i.test(d)));
  if (!directives.some(d => /^\.(tran|ac|dc|op|noise|tf)\b/i.test(d)) && parts.length) warnings.push('Keine Analyse: .tran, .ac, .dc oder .op als SPICE-Anweisung ergänzen');
  lines.push('.end');
  return { text: lines.join('\n') + '\n', nets, netOf, nodes, lineOf, warnings };
}

/** Punkte, an denen drei oder mehr Leitungen/Anschlüsse zusammenkommen (Verbindungspunkt zeichnen) */
export function junctions(s: Schematic): Pt[] {
  const count = new Map<string, { p: Pt; n: number }>();
  const bump = (p: Pt, by = 1) => { const k = key(p), c = count.get(k); if (c) c.n += by; else count.set(k, { p, n: by }); };
  for (const w of s.wires) { bump(w.a); bump(w.b); }
  for (const p of s.parts) for (const pin of pinsOf(p)) bump(pin);
  // Ein Ende mitten auf einer Leitung zählt doppelt (die Leitung geht durch)
  for (const c of [...count.values()]) for (const w of s.wires) if (inside(c.p, w.a, w.b)) c.n += 2;
  const wired = new Set(s.wires.flatMap(w => [key(w.a), key(w.b)]));
  return [...count.values()].filter(c => c.n >= 3 && (wired.has(key(c.p)) || s.wires.some(w => inside(c.p, w.a, w.b)))).map(c => c.p);
}

/** Leitungen an Knickstellen ohne Abzweig zusammenfassen und Nulllängen entfernen */
export function tidyWires(s: Schematic): void {
  s.wires = s.wires.filter(w => !samePt(w.a, w.b));
  // Zwei Stücke auf einer Linie, die sich an einem Punkt ohne Anschluss, Netznamen oder Abzweig treffen, werden eins
  const fixed = new Set([...s.parts.flatMap(p => pinsOf(p).map(key)), ...s.flags.map(f => key([f.x, f.y]))]);
  for (let changed = true; changed;) {
    changed = false;
    const ends = new Map<string, number[]>();
    s.wires.forEach((w, i) => { for (const p of [w.a, w.b]) ends.set(key(p), [...(ends.get(key(p)) ?? []), i]); });
    for (const [k, ids] of ends) {
      if (ids.length !== 2 || fixed.has(k) || ids[0] === ids[1]) continue;
      const [w1, w2] = ids.map(i => s.wires[i]), p = samePt(w1.a, w2.a) || samePt(w1.a, w2.b) ? w1.a : w1.b;
      if (s.wires.some(w => inside(p, w.a, w.b))) continue;
      const o1 = samePt(w1.a, p) ? w1.b : w1.a, o2 = samePt(w2.a, p) ? w2.b : w2.a;
      const line = (o1[0] === p[0] && o2[0] === p[0]) || (o1[1] === p[1] && o2[1] === p[1]);
      // gegenläufig (p liegt zwischen den anderen Enden), sonst überlappen sie
      if (!line || !inside(p, o1, o2)) continue;
      s.wires = s.wires.filter((_, i) => !ids.includes(i));
      s.wires.push({ a: o1, b: o2 });
      changed = true;
      break;
    }
  }
}
