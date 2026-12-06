// Regelmäßiger Aufruf, der auch im Hintergrund weiterläuft (Takt aus clock-worker.ts); ohne Worker mit setInterval.
export type StopTicker = () => void;

let worker: Worker | undefined | null;
const clock = () => {
  if (worker === undefined) {
    try { worker = typeof Worker === 'undefined' ? null : new Worker(new URL('./clock-worker.ts', import.meta.url), { type: 'module' }); } catch { worker = null; }
  }
  return worker;
};

/** Ruft f alle ms Millisekunden auf, bis zum Aufruf der Rückgabe. Es läuft höchstens ein Takt aus dem Worker zur Zeit. */
export function startTicker(f: () => void, ms: number, useWorker = true): StopTicker {
  const w = useWorker ? clock() : null;
  if (!w) { const id = setInterval(f, ms); return () => clearInterval(id); }
  const on = () => f();
  w.addEventListener('message', on);
  w.postMessage(ms);
  return () => { w.removeEventListener('message', on); w.postMessage(0); };
}
