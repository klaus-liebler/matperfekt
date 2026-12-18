// Fortschritt beim Laden von TeX Live: Bytes aus dem Stream gegen Content-Length (paper/tex-download.ts)
import { describe, expect, it } from 'vitest';
import { DownloadSum, mb, trackedFetch, type DownloadEvent } from '../src/paper/tex-download';

const body = (n: number, chunk = 1000) => new ReadableStream<Uint8Array>({
  start(c) { for (let i = 0; i < n; i += chunk) c.enqueue(new Uint8Array(Math.min(chunk, n - i))); c.close(); },
});

describe('TeX-Download', () => {
  const prefix = 'http://x/tex/tl/';
  it('zählt Bytes unter der Laufzeit, lässt andere Adressen in Ruhe', async () => {
    const events: DownloadEvent[] = [], seen: string[] = [];
    const f = trackedFetch(async (input, init) => { seen.push(String(input) + ((init as any)?.priority ?? '')); return new Response(body(5000), { headers: { 'Content-Length': '5000' } }); }, prefix, e => events.push({ ...e }), () => true);
    const r = await f('http://x/tex/tl/releases/tl/../../core.data.gz');
    expect((await r.arrayBuffer()).byteLength).toBe(5000);
    expect(seen[0]).toMatch(/low$/);
    const last = events.at(-1)!;
    expect(last).toMatchObject({ loaded: 5000, total: 5000, done: true, url: 'http://x/tex/tl/core.data.gz' });
    await f('http://x/anderes.js');
    expect(events.filter(e => e.url.includes('anderes')).length).toBe(0);
    expect(seen[1]).toBe('http://x/anderes.js');
  });
  it('Summe, Fehler, unbekannte Pakete', () => {
    const s = new DownloadSum();
    s.add({ id: 'a', url: prefix + 'wasm/busytex.wasm', loaded: 23e6, total: 32e6 });
    s.add({ id: 'b', url: prefix + 'core.data.gz', loaded: 1e6, total: 0, done: true });
    s.add({ id: 'c', url: prefix + 'api/texlive/gibtsnicht', loaded: 0, total: 0, done: true, failed: 'HTTP 404' });
    expect([s.loaded, s.total, s.running, s.failed.length]).toEqual([24e6, 33e6, 1, 0]);
    s.add({ id: 'd', url: prefix + 'fonts-cm.data.gz', loaded: 0, total: 0, done: true, failed: 'HTTP 500' });
    expect(s.failed).toEqual(['fonts-cm.data.gz: HTTP 500']);
    expect(`${mb(s.loaded)} / ${mb(s.total)} MB`).toBe('24 / 33 MB');
    expect(mb(2.46e6)).toBe('2,5');
  });
  it('absichtlich nicht ausgelieferte Bündel (skipBundles) sind kein Fehler', () => {
    // liebler, 18.12.2026: Siglum fragt dvips.data.gz an, das wir weglassen → „TeX Live ließ sich nicht laden: dvips.data.gz: HTTP 404“
    const s = new DownloadSum(['dvips']);
    s.add({ id: 'a', url: prefix + 'dvips.data.gz', loaded: 0, total: 0, done: true, failed: 'HTTP 404' });
    s.add({ id: 'b', url: prefix + 'dvips.meta.json', loaded: 0, total: 0, done: true, failed: 'HTTP 404' });
    expect(s.failed).toEqual([]);
    s.add({ id: 'c', url: prefix + 'dvips.data.gz', loaded: 0, total: 0, done: true, failed: 'HTTP 500' });
    s.add({ id: 'd', url: prefix + 'dvipsx.data.gz', loaded: 0, total: 0, done: true, failed: 'HTTP 404' });
    expect(s.failed).toEqual(['dvips.data.gz: HTTP 500', 'dvipsx.data.gz: HTTP 404']);
  });
});
