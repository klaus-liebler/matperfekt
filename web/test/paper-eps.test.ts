// EPS → PDF für die Lizenz-Logos der AALE-Vorlage (src/paper/eps-to-pdf.ts) und ZIP lesen (src/paper/unzip.ts).
// Mit Vorlage (Latex_Template_2027.zip im Repo-Wurzelordner, nicht im Git) werden alle sieben Logos geprüft.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { epsText, epsToPdf } from '../src/paper/eps-to-pdf';
import { unzip } from '../src/paper/unzip';
import { zipStore } from '../src/project/zip';

const enc = (s: string) => new TextEncoder().encode(s);
const pdfText = (b: Uint8Array) => String.fromCharCode(...b);
const content = (b: Uint8Array) => pdfText(b).match(/stream\n([\s\S]*?)\nendstream/)![1];

describe('EPS → PDF', () => {
  it('Illustrator-CS6-Prozeduren (AGM): Pfade, Farbe, Spiegelung, Beschneidung', () => {
    const eps = `%!PS-Adobe-3.1 EPSF-3.0
%%BoundingBox: 0 0 81 16
%%HiResBoundingBox: 0 0 80.042 15.0416
%%EndProlog
%%EndSetup
%%Page: 1 1
%%EndPageSetup
1 -1 scale 0 -15.0415 translate
pgsv
[1 0 0 1 0 0 ]ct
gsave
np
0 0 mo 80 0 li 80 15 li 0 15 li cp
clp
1.04162 lw
0 lc
[] 0 dsh
0 0 0 1 cmyk
10 2 mo 12 4 14 6 16 8 cv cp
f
grestore
pgrs
%%PageTrailer
`;
    const { pdf, warnings } = epsToPdf(enc(eps));
    expect(warnings).toEqual([]);
    expect(pdfText(pdf)).toContain('/MediaBox [0 0 80.042 15.0416]');
    expect(content(pdf).split('\n')).toEqual(['1 0 0 1 0 0 cm', '1 0 0 -1 0 0 cm', '1 0 0 1 0 -15.0415 cm', '1 0 0 1 0 0 cm', 'q',
      '0 0 m', '80 0 l', '80 15 l', '0 15 l', 'h', 'W n', '1.04162 w', '0 J', '[] 0 d', '0 0 0 1 k 0 0 0 1 K', '10 2 m', '12 4 14 6 16 8 c', 'h', 'f', 'Q']);
    // Querverweistabelle stimmt
    const s = pdfText(pdf), xref = Number(s.match(/startxref\n(\d+)/)![1]);
    expect(s.slice(xref, xref + 4)).toBe('xref');
    for (const [, off, i] of [...s.matchAll(/^(\d{10}) 00000 n $/gm)].map((m, i) => [m, Number(m[1]), i + 1] as const))
      expect(s.slice(off, off + 7)).toBe(`${i} 0 obj`);
  });

  it('Illustrator 8 (Creative-Commons-Logos): Verschiebung zur BoundingBox, Xa, gerade-ungerade-Regel, Ebene', () => {
    const eps = `%!PS-Adobe-3.0 EPSF-3.0
%%BoundingBox: 360 291 441 307
%%HiResBoundingBox: 360.5 291.5 440.5 306.5
%%EndSetup
%AI5_BeginLayer
1 1 1 1 0 0 1 0 79 128 255 0 50 Lb
(svg2279) Ln
u
0 0 0 0 1 1 1 Xa
0 J 0 j 1 w 4 M []0 d
361 292 m
440 292 L
440 306 l
361 306 L
f
1 D
370 295 m 372 297 374 299 376 301 c
b
U
LB
%AI5_EndLayer--
%AI3_BeginCrops
0 0 m 10 10 l S
%%PageTrailer
`;
    const c = content(epsToPdf(enc(eps)).pdf).split('\n');
    expect(c[0]).toBe('1 0 0 1 -360.5 -291.5 cm');
    expect(c).toContain('0 0 0 0 k');
    expect(c).toContain('440 292 l');
    expect(c).toContain('b*');
    expect(c).not.toContain('10 10 l'); // Schnittmarken hinter der Ebene bleiben draußen
  });

  it('DOS-EPS mit TIFF-Vorschau: nur der PostScript-Teil', () => {
    const ps = enc('%!PS-Adobe-3.0 EPSF-3.0\n%%BoundingBox: 0 0 1 1\n');
    const head = new Uint8Array(30 + ps.length), v = new DataView(head.buffer);
    head.set([0xc5, 0xd0, 0xd3, 0xc6]); v.setUint32(4, 30, true); v.setUint32(8, ps.length, true); head.set(ps, 30);
    expect(epsText(head).startsWith('%!PS-Adobe-3.0')).toBe(true);
  });

  it('ohne Zeichnung: Fehler statt leerem Logo', () => {
    expect(() => epsToPdf(enc('%!PS-Adobe-3.0 EPSF-3.0\n%%BoundingBox: 0 0 1 1\n%%EndSetup\n%%PageTrailer\n'))).toThrow(/keine Zeichnung/);
  });
});

describe('ZIP lesen', () => {
  it('stored-Einträge aus project/zip.ts, Ordnereinträge übergangen', async () => {
    const zip = zipStore([{ path: 'a/b.tex', data: enc('\\section{Ä}') }, { path: 'c.bin', data: new Uint8Array([0, 255]) }]);
    const e = await unzip(zip);
    expect(e.map(x => x.path)).toEqual(['a/b.tex', 'c.bin']);
    expect(new TextDecoder().decode(e[0].data)).toBe('\\section{Ä}');
    expect([...e[1].data]).toEqual([0, 255]);
  });
});

const template = join(import.meta.dirname, '../../Latex_Template_2027.zip');
describe.runIf(existsSync(template))('AALE-Vorlage 2027 (lokal)', () => {
  it('alle Lizenz-Logos werden zu PDF', async () => {
    const files = await unzip(new Uint8Array(readFileSync(template)));
    const eps = files.filter(f => f.path.endsWith('.eps'));
    expect(eps.length).toBe(7);
    const out = process.env.PAPER_EPS_OUT;
    if (out) mkdirSync(out, { recursive: true });
    for (const f of eps) {
      const r = epsToPdf(f.data);
      expect(r.warnings, f.path).toEqual([]);
      expect(content(r.pdf).split('\n').length, f.path).toBeGreaterThan(50);
      if (out) writeFileSync(join(out, f.path.split('/').pop()!.replace(/\.eps$/, '.pdf')), r.pdf);
    }
  });
});
