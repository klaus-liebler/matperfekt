// PDF anzeigen mit pdf.js (Mozilla, Apache-2.0): Seiten der Vorschau und Vorschaubilder von PDF-Grafiken im Editor.
import type { PDFDocumentProxy } from 'pdfjs-dist';
import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

let lib: Promise<typeof import('pdfjs-dist')> | undefined;
const pdfjs = () => lib ??= import('pdfjs-dist').then(m => { m.GlobalWorkerOptions.workerSrc = workerSrc; return m; });

/** PDF öffnen (die Daten werden kopiert: pdf.js übernimmt den Puffer in seinen Worker) */
export async function openPdf(data: Uint8Array): Promise<PDFDocumentProxy> {
  return (await pdfjs()).getDocument({ data: data.slice() }).promise;
}

/** Eine Seite in ein Canvas der Breite cssWidth zeichnen (scharf auch bei hoher Pixeldichte) */
export async function renderPage(doc: PDFDocumentProxy, n: number, canvas: HTMLCanvasElement, cssWidth: number): Promise<void> {
  const page = await doc.getPage(n), base = page.getViewport({ scale: 1 });
  const scale = cssWidth / base.width, dpr = Math.min(devicePixelRatio || 1, 3), vp = page.getViewport({ scale: scale * dpr });
  canvas.width = Math.round(vp.width);
  canvas.height = Math.round(vp.height);
  canvas.style.width = `${cssWidth}px`;
  canvas.style.height = `${Math.round(vp.height / dpr)}px`;
  await page.render({ canvas, viewport: vp }).promise;
}

/** Erste Seite eines PDF als Bild-URL (Vorschau einer Grafik im Editor) */
export async function pdfThumbnail(data: Uint8Array, cssWidth = 400): Promise<string> {
  const doc = await openPdf(data);
  try {
    const c = document.createElement('canvas');
    await renderPage(doc, 1, c, cssWidth);
    return c.toDataURL('image/png');
  } finally { void doc.loadingTask.destroy(); }
}
