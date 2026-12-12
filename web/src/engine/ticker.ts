// Regelmäßiger Aufruf, der auch im Hintergrund weiterläuft (Takt aus clock-worker.ts); ohne Worker mit setInterval.
export type StopTicker = () => void;

// Je laufendem Takt ein Worker (Echtzeitlauf und CAN-Sendeliste können gleichzeitig laufen); angehaltene werden wiederverwendet
const idle: Worker[] = [];
const clock = () => {
  if (typeof Worker === 'undefined') return null;
  try { return idle.pop() ?? new Worker(new URL('./clock-worker.ts', import.meta.url), { type: 'module' }); } catch { return null; }
};

/** Ruft f alle ms Millisekunden auf, bis zum Aufruf der Rückgabe. */
export function startTicker(f: () => void, ms: number, useWorker = true): StopTicker {
  const w = useWorker ? clock() : null;
  if (!w) { const id = setInterval(f, ms); return () => clearInterval(id); }
  const on = () => f();
  let running = true;
  w.addEventListener('message', on);
  w.postMessage(ms);
  return () => { if (!running) return; running = false; w.removeEventListener('message', on); w.postMessage(0); idle.push(w); };
}
