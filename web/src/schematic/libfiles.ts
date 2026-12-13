// SPICE-Bibliotheken aus Dateien (Herstellermodelle, eigene .lib): Modelle und Unterschaltungen finden, dem passenden
// Symbol zuordnen und den .include-Pfad relativ zum Schaltplan bilden. Ohne DOM und ohne Dateizugriff, damit testbar;
// das Lesen der Dateien steht in workspaces/schematic-libs.ts.
import type { PartKind } from './model';
import type { ModelType } from './library';

/** Dateien, die nach Modellen durchsucht werden. Netzlisten mit Analyse (.tran, .op …) zählen nicht als Bibliothek. */
export const LIB_EXT = /\.(lib|mod|sub|inc|spice|sp|cir|ckt|model)$/i;

export interface LibEntry {
  name: string;
  /** Modelltyp (.model) oder SUBCKT */
  type: ModelType;
  /** Anschlüsse der Unterschaltung in ihrer Reihenfolge */
  pins: string[];
  /** Symbole, die das Modell benutzen können; leer: kein passendes Symbol (note sagt warum) */
  kinds: PartKind[];
  /** Pfad der Datei (im Projekt bzw. im Bibliotheksordner) */
  file: string;
  /** Zeile der Definition (1-basiert) */
  line: number;
  /** Parameter eines .model */
  params: Record<string, string>;
  /** Beschreibung: Kommentar über der Definition oder Kopf der Datei */
  comment: string;
  note?: string;
}

const MODEL_TYPES: Record<string, ModelType> = { D: 'D', NPN: 'NPN', PNP: 'PNP', NMOS: 'NMOS', PMOS: 'PMOS' };

/** Logische Zeilen: Fortsetzungen („+“) angehängt, Kommentare (* und ;) entfernt; mit Zeilennummer der ersten Zeile */
export function logicalLines(text: string): { text: string; line: number; comment: string }[] {
  const out: { text: string; line: number; comment: string }[] = [];
  let comment: string[] = [];
  text.replace(/\r\n?/g, '\n').split('\n').forEach((raw, i) => {
    const t = raw.trim();
    if (!t) { comment = []; return; }
    if (t.startsWith('*')) { const c = t.replace(/^\*+/, '').replace(/\*+$/, '').trim(); if (c) comment.push(c); return; }
    const body = t.replace(/\s;.*$/, '').replace(/^;.*$/, '');
    if (!body) return;
    // „+“ setzt fort; eine Zeile nur mit „)“ schließt die Klammer der vorigen (wie LTspice liest)
    if ((body.startsWith('+') || body === ')') && out.length) { out[out.length - 1].text += ' ' + body.replace(/^\+/, '').trim(); return; }
    out.push({ text: body, line: i + 1, comment: comment.join(' ') });
    comment = [];
  });
  return out;
}

/** Parameter „A=1 B = 2 (C=3)“ als Tabelle (Namen groß) */
export function paramList(s: string): Record<string, string> {
  const p: Record<string, string> = {};
  for (const m of s.replace(/[()]/g, ' ').replace(/\s*=\s*/g, '=').matchAll(/([A-Za-z_][\w.]*)=(\{[^}]*\}|\S+)/g)) p[m[1].toUpperCase()] = m[2].replace(/,$/, '');
  return p;
}

/** Symbole zu einem Dioden-Modell: LED und Z-Diode am Namen oder an der Beschreibung erkennen */
function diodeKinds(name: string, comment: string, params: Record<string, string>): PartKind[] {
  const t = `${name} ${comment}`;
  // Typenbezeichnung zuerst (BZX…, 1N47xx), dann die Beschreibung (auch der Dateikopf), zuletzt die Durchbruchwerte
  if (/^(bzx|bzt|bzv|mmsz|zm|1n47[0-9]{2}|1n52[0-9]{2}|1n53[0-9]{2})/i.test(name)) return ['ZD', 'D', 'LED'];
  if (/(^|[^a-z])led(?![a-z])|light emitting|leucht/i.test(t)) return ['LED', 'D', 'ZD'];
  if (/zener|z-diode/i.test(t) || (Number(params.BV) > 0 && Number(params.BV) < 40 && Number(params.IBV) >= 1e-3)) return ['ZD', 'D', 'LED'];
  return ['D', 'ZD', 'LED'];
}

/** Datei durchsuchen. netlist: Datei enthält Analysen, ist also eine Schaltung und keine Bibliothek. */
export function indexLibrary(text: string, file: string): { entries: LibEntry[]; netlist: boolean } {
  const lines = logicalLines(text), entries: LibEntry[] = [];
  const head = (text.replace(/\r/g, '').split('\n').filter(l => l.trim().startsWith('*')).slice(0, 12)
    .map(l => l.replace(/^\s*\*+/, '').replace(/\*+\s*$/, '').trim()).filter(l => l && !/^[-=*/\\ ]+$/.test(l)).find(l => !/copyright|\(c\)|all rights|model (created|generated)/i.test(l))) ?? '';
  let netlist = false;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i], w = l.text.split(/[\s(]+/).filter(Boolean), cmd = w[0]?.toLowerCase();
    if (/^\.(tran|ac|dc|op|noise|tf|four)$/.test(cmd ?? '')) netlist = true;
    if (cmd === '.model' && w.length >= 3) {
      const type = MODEL_TYPES[w[2].toUpperCase()];
      const params = paramList(l.text.slice(l.text.indexOf(w[2]) + w[2].length));
      const comment = l.comment || head;
      const vdmos = w[2].toUpperCase() === 'VDMOS';
      entries.push({ name: w[1], type: type ?? (vdmos ? 'NMOS' : 'D'), pins: [], file, line: l.line, params, comment,
        kinds: type === 'D' ? diodeKinds(w[1], comment, params) : type ? [type as PartKind] : [],
        ...(type ? {} : { note: vdmos ? 'VDMOS-Modelle rechnet MatPerfekt noch nicht' : `Modelltyp ${w[2]} hat kein Symbol` }) });
    }
    if (cmd === '.subckt' && w.length >= 2) {
      // Parameter („PARAMS:“, „x=1“) gehören nicht zu den Anschlüssen
      const pins = w.slice(2).filter(t => !/[=:]/.test(t) && !/^params$/i.test(t));
      const body: string[] = [];
      let j = i + 1;
      for (; j < lines.length && !/^\.ends\b/i.test(lines[j].text); j++) body.push(lines[j].text);
      const inner = new Map<string, string>();
      for (const b of body) { const m = /^\.model\s+(\S+)\s+([A-Za-z]+)/i.exec(b); if (m) inner.set(m[1].toUpperCase(), m[2].toUpperCase()); }
      const typeOf = (prefix: string) => {
        const e = body.find(b => b[0]?.toUpperCase() === prefix);
        const ref = e?.split(/\s+/).find(t => inner.has(t.toUpperCase()));
        return ref ? inner.get(ref.toUpperCase()) : undefined;
      };
      let kinds: PartKind[] = [], note: string | undefined;
      if (pins.length === 5) kinds = ['OPAMP5'];
      else if (pins.length === 3 && body.some(b => /^m/i.test(b))) kinds = [typeOf('M') === 'PMOS' || typeOf('M') === 'VDMOS' && /pchan/i.test(body.join(' ')) ? 'PMOS' : 'NMOS'];
      else if (pins.length === 3 && body.some(b => /^q/i.test(b))) kinds = [typeOf('Q') === 'PNP' ? 'PNP' : 'NPN'];
      else if (pins.length === 2) kinds = diodeKinds(w[1], l.comment || head, {});
      // jede Unterschaltung geht auch als Kasten mit ihren Anschlussnamen (ICs, Doppeldioden …)
      if (pins.length) kinds = [...kinds, 'IC'];
      else note = 'Unterschaltung ohne Anschlüsse';
      entries.push({ name: w[1], type: 'SUBCKT', pins, kinds, file, line: l.line, params: {}, comment: l.comment || head, ...(note ? { note } : {}) });
      i = j;
    }
  }
  return { entries, netlist };
}

/** Ordner eines Pfads im Projekt („a/b/c.mpsch“ → „a/b“) */
const dirOf = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');

/** Pfad von der Datei from (Schaltplan) zur Datei to, beide relativ zum Projekt, mit „/“ und „..“ */
export function relPath(from: string, to: string): string {
  const a = dirOf(from).split('/').filter(Boolean), b = to.split('/').filter(Boolean);
  let k = 0;
  while (k < a.length && k < b.length - 1 && a[k] === b[k]) k++;
  return [...a.slice(k).map(() => '..'), ...b.slice(k)].join('/');
}

/** Pfad im Projekt zu einem .include-Pfad im Schaltplan from */
export function resolvePath(from: string, rel: string): string {
  const parts = [...dirOf(from).split('/').filter(Boolean)];
  for (const s of rel.replace(/\\/g, '/').replace(/^"|"$/g, '').split('/')) {
    if (s === '' || s === '.') continue;
    if (s === '..') parts.pop(); else parts.push(s);
  }
  return parts.join('/');
}

/** Dateien, die die SPICE-Anweisungen einbinden (.include/.inc/.lib mit Dateiname), als Projektpfade */
export function includedFiles(directives: string[], from: string): string[] {
  return directives.flatMap(d => {
    const m = /^\.(?:include|inc|lib)\s+("[^"]+"|\S+)/i.exec(d.trim());
    return m ? [resolvePath(from, m[1].replace(/^"|"$/g, ''))] : [];
  });
}
