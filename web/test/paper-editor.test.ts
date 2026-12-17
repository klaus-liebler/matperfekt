// LaTeX-Editor: Rundlauf über den ProseMirror-Zustand (parse → Schema-Knoten → toJSON → serialize), Titelei-Felder,
// Prüfhilfen (Dateinamen, Bildbreite), BibTeX-Einfügen.
import { describe, expect, it } from 'vitest';
import { parse, serialize } from '../src/paper/latex-io';
import { schema } from '../src/paper/schema';
import { frontFields } from '../src/paper/editor-view';
import { safeName, widthFraction } from '../src/paper/checks';
import { appendBib, parseBib } from '../src/paper/bibtex';
import { ALL_ELEMENTS } from './paper-latex.test';

const viaPm = (tex: string) => serialize(schema.nodeFromJSON(parse(tex)).toJSON()).tex;

describe('Rundlauf über ProseMirror', () => {
  it('Testpaper mit allen Elementen bleibt zeichengenau', () => { expect(viaPm(ALL_ELEMENTS)).toBe(ALL_ELEMENTS); });
  it('leeres Dokument und Text ohne Präambel', () => {
    expect(viaPm('')).toBe('');
    expect(viaPm('Nur Text.\n')).toBe('Nur Text.\n');
  });
  it('geänderter Absatz wird neu geschrieben, der Rest bleibt', () => {
    const doc = schema.nodeFromJSON(parse(ALL_ELEMENTS));
    let pos = -1;
    doc.descendants((n, p) => { if (pos < 0 && n.type.name === 'paragraph' && n.textContent) pos = p + 1; return pos < 0; });
    const changed = doc.replace(pos, pos, doc.slice(0, 0)).toJSON();
    const json = JSON.parse(JSON.stringify(changed));
    const para = json.content.find((n: { type: string; content?: unknown[] }) => n.type === 'paragraph' && n.content);
    para.content.unshift({ type: 'text', text: 'Neu: ' });
    const out = serialize(json).tex;
    expect(out).toContain('Neu: ');
    // nur dieser Absatz ist neu geschrieben (eine Zeile), alle anderen Blöcke stehen wie vorher
    const a = ALL_ELEMENTS.split('\n\n'), b = out.split('\n\n');
    expect(b.length).toBe(a.length);
    expect(b.filter((x, k) => x !== a[k]).length).toBe(1);
  });
});

describe('Titelei', () => {
  const src = String.raw`\title{Prüfstand}
\subtitle{für Regelkreise}
% \runningtitle{alt}
\runningtitle{Prüfstand}
\author{1}{K. Muster}
\author{2}{L. Beispiel}
\affil{1}{Hochschule {A}, Ort}
\begin{document}`;
  it('ein Feld je Vorkommen, auskommentierte nicht, letztes Argument', () => {
    const f = frontFields(src, ['title', 'subtitle', 'runningtitle', 'author', 'affil']);
    expect(f.map(x => `${x.label}=${x.value}`)).toEqual(['Titel=Prüfstand', 'Untertitel=für Regelkreise', 'Kolumnentitel=Prüfstand',
      'Autor 1 (Inst. 1)=K. Muster', 'Autor 2 (Inst. 2)=L. Beispiel', 'Institution 1=Hochschule {A}, Ort']);
    const a = f[4];
    expect(src.slice(0, a.start) + 'X' + src.slice(a.end)).toContain('\\author{2}{X}');
  });
});

describe('Bilder und Literatur', () => {
  it('sichere Dateinamen', () => {
    expect(safeName('Messung Prüfstand (2).PNG')).toBe('Messung-Pruefstand-2.png');
    expect(safeName('foto.jpeg')).toBe('foto.jpg');
    expect(safeName('ÄÖÜß.pdf')).toBe('AeOeUess.pdf');
  });
  it('Breite als Anteil der Textbreite', () => {
    expect(widthFraction('0.8\\textwidth')).toBeCloseTo(0.8);
    expect(widthFraction('\\linewidth')).toBe(1);
    expect(widthFraction('8.5cm')).toBeCloseTo(0.5);
  });
  it('BibTeX einfügen: neue Einträge ans Ende, doppelte überspringen', () => {
    const a = '@article{a1, title={A}, year=2020}\n';
    const r = appendBib(a, '@book{b2, title = {B}, year = {2021}}\n@article{a1, title={A2}}');
    expect(r.added).toEqual(['b2']);
    expect(r.duplicates).toEqual(['a1']);
    expect(parseBib(r.text).map(e => e.key)).toEqual(['a1', 'b2']);
  });
});
