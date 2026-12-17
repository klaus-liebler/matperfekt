// BibTeX lesen, soweit der LaTeX-Editor es braucht (Klaus, 16.12.2026: vorerst nur fertige Einträge einfügen und zitieren):
// Schlüssel, Typ, Autor, Jahr, Titel für die Auswahlliste; Prüfen eingefügter Einträge auf doppelte Schlüssel.
// Die Literaturliste im PDF setzt BibTeX selbst (im LaTeX-Lauf).

export interface BibEntry { type: string; key: string; fields: Record<string, string>; start: number; end: number }

/** Feldwert ohne äußere Klammern/Anführungszeichen, Schutzklammern und Zeilenumbrüche */
const clean = (v: string) => v.trim().replace(/^[{"]|[}"]$/g, '').replace(/[{}]/g, '').replace(/\s+/g, ' ').trim();

/** Alle Einträge (ohne @string, @preamble, @comment); fehlerhafte werden übersprungen */
export function parseBib(text: string): BibEntry[] {
  const out: BibEntry[] = [];
  const re = /@(\w+)\s*([{(])/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const type = m[1].toLowerCase(), close = m[2] === '{' ? '}' : ')';
    let depth = 1, i = re.lastIndex;
    for (; i < text.length && depth; i++) {
      const c = text[i];
      if (c === '{' || (close === ')' && c === '(')) depth++;
      else if (c === '}' || (close === ')' && c === ')')) depth--;
    }
    if (depth) break;
    const body = text.slice(re.lastIndex, i - 1);
    re.lastIndex = i;
    if (['string', 'preamble', 'comment'].includes(type)) continue;
    const comma = body.indexOf(',');
    const key = (comma < 0 ? body : body.slice(0, comma)).trim();
    if (!key || /\s/.test(key)) continue;
    const fields: Record<string, string> = {};
    // name = {…} | "…" | zahl, durch Kommas getrennt (Kommas in Klammern zählen nicht)
    const rest = comma < 0 ? '' : body.slice(comma + 1);
    const fr = /\s*([\w-]+)\s*=\s*/g;
    let f: RegExpExecArray | null;
    while ((f = fr.exec(rest))) {
      let j = fr.lastIndex, d = 0, q = false;
      for (; j < rest.length; j++) {
        const c = rest[j];
        if (c === '{') d++; else if (c === '}') d--;
        else if (c === '"' && d === 0) q = !q;
        else if (c === ',' && d === 0 && !q) break;
      }
      fields[f[1].toLowerCase()] = clean(rest.slice(fr.lastIndex, j));
      fr.lastIndex = j + 1;
    }
    out.push({ type, key, fields, start: m.index, end: i });
  }
  return out;
}

/** Kurzform für Listen: „Müller, Schmidt (2020): Titel“ */
export function bibLabel(e: BibEntry): string {
  const authors = (e.fields.author ?? e.fields.editor ?? '').split(/\s+and\s+/i).filter(Boolean)
    .map(a => (a.includes(',') ? a.split(',')[0] : a.split(' ').pop() ?? a).trim());
  const who = authors.length > 2 ? `${authors[0]} u. a.` : authors.join(', ');
  return `${who || '?'} (${e.fields.year ?? e.fields.date?.slice(0, 4) ?? 'o. J.'}): ${e.fields.title ?? ''}`.trim();
}

/** Eingefügten BibTeX-Text anhängen; meldet doppelte Schlüssel und Text ohne Einträge */
export function appendBib(existing: string, pasted: string): { text: string; added: string[]; duplicates: string[] } {
  const have = new Set(parseBib(existing).map(e => e.key)), entries = parseBib(pasted);
  if (!entries.length) throw new Error('Kein BibTeX-Eintrag erkannt (Form: @article{schluessel, author = {…}, …})');
  const duplicates = entries.filter(e => have.has(e.key)).map(e => e.key);
  const added = entries.filter(e => !have.has(e.key));
  if (!added.length) return { text: existing, added: [], duplicates };
  const block = added.map(e => pasted.slice(e.start, e.end).trim()).join('\n\n');
  return { text: (existing.trim() ? existing.replace(/\s*$/, '\n\n') : existing) + block + '\n', added: added.map(e => e.key), duplicates };
}
