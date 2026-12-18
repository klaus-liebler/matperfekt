// Fortschritt beim Laden von TeX Live: Siglum lädt Wasm, Bündel und Pakete selbst (Hauptthread und Worker). Wir hängen uns in
// fetch ein (nur Adressen unter tex/<Kennung>/) und zählen die Bytes, die tatsächlich ankommen (Stream), gegen Content-Length.
// Im Worker läuft dieselbe Funktion (als Quelltext eingesetzt); er meldet über einen BroadcastChannel.

export interface DownloadEvent { id: string; url: string; loaded: number; total: number; done?: boolean; failed?: string }

/** fetch, das Downloads unter prefix meldet. Muss für sich allein lauffähig sein (wird im Worker als Text eingesetzt). */
export function trackedFetch(orig: typeof fetch, prefix: string, post: (e: DownloadEvent) => void, low: () => boolean): typeof fetch {
  let n = 0;
  return async function (input: RequestInfo | URL, init?: RequestInit) {
    let abs = '';
    try { abs = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, typeof location === 'undefined' ? undefined : location.href).href; } catch { /* keine Adresse */ }
    if (!abs.startsWith(prefix) || (init?.method && init.method !== 'GET')) return orig(input, init);
    const id = `${Date.now().toString(36)}-${++n}-${Math.random().toString(36).slice(2, 6)}`;
    let r: Response;
    try { r = await orig(input, low() ? { ...init, priority: 'low' } as RequestInit : init); } catch (e) { post({ id, url: abs, loaded: 0, total: 0, done: true, failed: String((e as Error)?.message ?? e) }); throw e; }
    if (!r.ok || !r.body) { post({ id, url: abs, loaded: 0, total: 0, done: true, failed: r.ok ? undefined : `HTTP ${r.status}` }); return r; }
    // Mit Content-Encoding zählt der Stream die entpackten Bytes: dann ist die Länge unbekannt
    const enc = r.headers.get('Content-Encoding'), len = Number(r.headers.get('Content-Length')) || 0;
    const total = enc && enc !== 'identity' ? 0 : len;
    let loaded = 0, last = 0;
    post({ id, url: abs, loaded, total });
    const body = r.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, c) {
        loaded += chunk.byteLength;
        const now = Date.now();
        if (now - last > 100) { last = now; post({ id, url: abs, loaded, total }); }
        c.enqueue(chunk);
      },
      flush() { post({ id, url: abs, loaded, total: Math.max(total, loaded), done: true }); },
    }));
    return new Response(body, { status: r.status, statusText: r.statusText, headers: r.headers });
  } as typeof fetch;
}

/** Summe aller Downloads; Pakete, die der Paketproxy nicht kennt (404 unter api/), sind kein Fehler, ebenso Bündel, die wir
 *  absichtlich nicht ausliefern (skipBundles in scripts/tex-runtime.json, z. B. dvips: Siglum fragt es an, pdfLaTeX braucht es nicht) */
export class DownloadSum {
  private files = new Map<string, DownloadEvent>();
  failed: string[] = [];
  constructor(private skipped: readonly string[] = []) {}
  add(e: DownloadEvent) {
    this.files.set(e.id, e);
    const name = e.url.replace(/.*\/tex\/[^/]+\//, '');
    const skipped = this.skipped.some(b => name === `${b}.data.gz` || name.startsWith(`${b}.meta.json`));
    if (e.failed && !/\/api\//.test(e.url) && !(skipped && /^HTTP 404$/.test(e.failed))) this.failed.push(`${name}: ${e.failed}`);
  }
  get loaded() { let s = 0; for (const f of this.files.values()) s += f.loaded; return s; }
  get total() { let s = 0; for (const f of this.files.values()) s += Math.max(f.total, f.loaded); return s; }
  get running() { let k = 0; for (const f of this.files.values()) if (!f.done) k++; return k; }
  clear() { this.files.clear(); this.failed = []; }
}

/** 23 / 60 MB */
export const mb = (b: number) => (b / 1e6).toFixed(b < 10e6 ? 1 : 0).replace('.', ',');
