// Literaturstil: Auswahl setzt \bibliographystyle; Stile außerhalb der Bündel liegen nach fetch:tex unter public/tex/<Kennung>/bst/
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BIB_STYLES, bibStyleOf, extraBibStyle, setBibStyle } from '../src/paper/bib-styles';
import aale from '../src/paper/templates/aale-2027.json';

const doc = '\\documentclass{article}\n\\usepackage{aale}\n\\begin{document}\nText~\\cite{a}.\n% \\bibliographystyle{alpha}\n\\bibliographystyle{gerunsrt}\n\\bibliography{literatur}\n\\end{document}\n';

describe('Literaturstil', () => {
  it('liest und ersetzt \\bibliographystyle (Kommentare zählen nicht)', () => {
    expect(bibStyleOf(doc)).toBe('gerunsrt');
    const t = setBibStyle(doc, 'IEEEtran')!;
    expect(bibStyleOf(t)).toBe('IEEEtran');
    expect(t).not.toContain('natbib');
  });
  it('fügt vor \\bibliography ein, natbib-Stile laden natbib; ohne \\bibliography nichts', () => {
    const t = setBibStyle(doc.replace(/\\bibliographystyle\{gerunsrt\}\n/, ''), 'natdin')!;
    expect(t).toMatch(/\\bibliographystyle\{natdin\}\n\\bibliography\{literatur\}/);
    expect(t).toMatch(/\\usepackage\{natbib\}[^\n]*\n\\begin\{document\}/);
    expect(setBibStyle(t, 'natdin')!.match(/natbib\}/g)).toHaveLength(1);
    expect(setBibStyle('\\begin{document}\\begin{thebibliography}{9}\\end{thebibliography}\\end{document}', 'plain')).toBeUndefined();
  });
  it('Vorgabe der AALE-Vorlage ist gerunsrt und kommt beim Übersetzen dazu', () => {
    expect(aale.bibStyle).toBe('gerunsrt');
    expect(extraBibStyle(doc)).toBe('gerunsrt');
    expect(extraBibStyle(setBibStyle(doc, 'unsrt')!)).toBeUndefined();
  });
  const tex = join(import.meta.dirname, '../public/tex');
  const runtime = existsSync(tex) ? join(tex, JSON.parse(readFileSync(join(import.meta.dirname, '../scripts/tex-runtime.json'), 'utf8')).servedId) : '';
  it.skipIf(!runtime || !existsSync(runtime))('jeder Stil liegt im Bündel oder unter bst/ (npm run fetch:tex)', () => {
    const manifest = Object.keys(JSON.parse(readFileSync(join(runtime, 'file-manifest.json'), 'utf8')));
    for (const s of BIB_STYLES)
      expect(s.bundled ? manifest.some(p => p.endsWith(`/${s.id}.bst`)) : existsSync(join(runtime, 'bst', `${s.id}.bst`)), s.id).toBe(true);
  });
});
