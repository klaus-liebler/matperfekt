// Diagramme als Bild speichern: PNG (Canvas, doppelte Pixeldichte), SVG (SvgContext) und PDF (PdfContext) aus derselben Zeichenfunktion,
// gemeinsam für Scope-Fenster und Skript-Bilder. Der Grund ist immer weiß, auch beim dunklen Scope (für Berichte).
import type { Ctx2D } from './scope';
import { SvgContext } from './svg-context';
import { PdfContext } from './pdf-context';

export function download(blob: Blob, name: string) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** Dateiname aus einem Titel: nur Buchstaben, Ziffern, _ und - */
export const fileName = (title: string, kind: string) => (title.trim() || 'diagramm').replace(/[^\p{L}\p{N}_-]+/gu, '_') + '.' + kind;

/** Bild w × h (CSS-Pixel) zeichnen und als Datei anbieten; gibt den Inhalt zurück (SVG-Text bzw. PNG-Blob, für Tests) */
export async function saveImage(kind: 'png' | 'svg' | 'pdf', title: string, w: number, h: number, paint: (g: Ctx2D) => void): Promise<Blob> {
  w = Math.round(w); h = Math.round(h);
  let blob: Blob;
  if (kind === 'pdf') {
    const g = new PdfContext(w, h);
    paint(g);
    blob = new Blob([g.toBytes() as BlobPart], { type: 'application/pdf' });
  } else if (kind === 'svg') {
    const g = new SvgContext();
    paint(g);
    blob = new Blob([g.toString(w, h)], { type: 'image/svg+xml' });
  } else {
    const scale = 2, c = document.createElement('canvas');
    c.width = w * scale; c.height = h * scale;
    const g = c.getContext('2d')!;
    g.fillStyle = 'white'; g.fillRect(0, 0, c.width, c.height); g.scale(scale, scale);
    paint(g);
    blob = await new Promise<Blob>((ok, fail) => c.toBlob(b => (b ? ok(b) : fail(new Error('PNG geht nicht'))), 'image/png'));
  }
  download(blob, fileName(title, kind));
  return blob;
}
