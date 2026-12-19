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

/** Seite n mit pixelWidth Bildpunkten Breite in ein Canvas zeichnen, dessen Anzeigegröße der Aufrufer setzt. Gezeichnet wird
 *  erst daneben: Das alte Bild bleibt stehen, bis das neue fertig ist (Zoomen ohne Flackern). */
export async function redrawPage(doc: PDFDocumentProxy, n: number, canvas: HTMLCanvasElement, pixelWidth: number): Promise<void> {
  const page = await doc.getPage(n), vp = page.getViewport({ scale: pixelWidth / page.getViewport({ scale: 1 }).width });
  const tmp = document.createElement('canvas');
  tmp.width = Math.round(vp.width);
  tmp.height = Math.round(vp.height);
  await page.render({ canvas: tmp, viewport: vp }).promise;
  canvas.width = tmp.width;
  canvas.height = tmp.height;
  canvas.getContext('2d')!.drawImage(tmp, 0, 0);
  tmp.width = tmp.height = 0; // Speicher gleich freigeben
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
