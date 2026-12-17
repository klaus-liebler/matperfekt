// PDF-Vektorgrafik (src/ui/pdf-context.ts) für den LaTeX-Editor (Stufe E1): gültiges PDF, das pdf.js lesen kann,
// Texte mit Umlauten und griechischen Buchstaben (Schrift Symbol), Linien als Vektoren, Figure wie das SVG.
import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { PdfContext, encodeRuns, fontOf, parseColor } from '../src/ui/pdf-context';
import { drawPlotOn } from '../src/ui/scope';

const FONTS = join(import.meta.dirname, '../node_modules/pdfjs-dist/standard_fonts/').replace(/\\/g, '/');

async function read(bytes: Uint8Array) {
  const task = getDocument({ data: bytes.slice(), standardFontDataUrl: FONTS }), doc = await task.promise;
  const page = await doc.getPage(1), view = page.view;
  const text = (await page.getTextContent()).items.map(i => ('str' in i ? i.str : '')).join('|');
  const ops = (await page.getOperatorList()).fnArray;
  await task.destroy();
  return { view, text, ops };
}

describe('PdfContext', () => {
  it('Linien, Flächen, Text mit Umlauten und ω, gedreht und ausgerichtet', async () => {
    const g = new PdfContext(400, 300);
    g.strokeStyle = '#1d4ed8'; g.lineWidth = 2; g.setLineDash([4, 2]);
    g.beginPath(); g.moveTo(10, 10); g.lineTo(390, 290); g.stroke();
    g.fillStyle = 'rgba(255, 0, 0, 0.5)'; g.fillRect(50, 50, 100, 40);
    g.beginPath(); g.arc(200, 150, 30, 0, 2 * Math.PI); g.stroke();
    g.fillStyle = '#000'; g.font = 'bold 12px system-ui'; g.textAlign = 'center';
    g.fillText('Höhe h in cm', 200, 20);
    g.save(); g.translate(20, 150); g.rotate(-Math.PI / 2); g.font = '11px sans-serif'; g.fillText('ω in rad/s', 0, 0); g.restore();
    const bytes = g.toBytes();
    expect(new TextDecoder().decode(bytes.slice(0, 8))).toBe('%PDF-1.4');
    const r = await read(bytes);
    expect(r.view).toEqual([0, 0, 300, 225]); // 400 × 300 px = 300 × 225 pt
    expect(r.text).toContain('Höhe h in cm');
    expect(r.text).toMatch(/ω/);
    expect(r.text.replace(/\|/g, '')).toContain('ω in rad/s');
    expect(r.ops).toContain(OPS.setGState); // Deckkraft 0,5
    const src = new TextDecoder('latin1').decode(bytes);
    expect(src).toMatch(/\[3 1.5\] 0 d /); // Strichmuster in pt
    expect(src).toMatch(/ 1\.5 w .* S Q/);   // Linie 2 px = 1,5 pt
    expect(src).toContain('/BaseFont /Symbol');
    expect(src).toContain('/BaseFont /Helvetica-Bold');
  });
  it('Plot wie auf dem Bildschirm (drawPlotOn) mit Achsenbeschriftung', async () => {
    const g = new PdfContext(500, 300);
    drawPlotOn(g, 500, 300, [{ label: 'y', x: [0, 1, 2, 3], y: [0, 1, 4, 9], color: '#2563eb' }], { title: 'Sprungantwort', xlabel: 'Zeit in s', ylabel: 'Höhe in cm' });
    const r = await read(g.toBytes());
    for (const t of ['Sprungantwort', 'Zeit in s', 'Höhe in cm']) expect(r.text).toContain(t);
  });
  it('Hilfsfunktionen', () => {
    expect(parseColor('#fff')).toEqual([1, 1, 1, 1]);
    expect(parseColor('rgb(0 128 255 / 50%)')?.map(v => Math.round(v * 100) / 100)).toEqual([0, 0.5, 1, 0.5]);
    expect(parseColor('none')).toBeNull();
    expect(encodeRuns('a−ωb').map(r => [r.symbol, r.bytes])).toEqual([[false, [97, 45]], [true, [119]], [false, [98]]]);
    expect(fontOf('italic bold 13px Inconsolata').index).toBe(11);
    expect(fontOf('600 10px system-ui').index).toBe(1);
  });
});
