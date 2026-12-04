import { SERIES } from '@klaus-liebler/ui-shell/ui/colors.ts';
const COLORS = SERIES;
export function drawScope(canvas: HTMLCanvasElement, t: number[], series: number[][], names: string[]) {
  const dpr = devicePixelRatio || 1, w = canvas.clientWidth, h = canvas.clientHeight;
  canvas.width = w * dpr; canvas.height = h * dpr;
  const g = canvas.getContext('2d')!; g.scale(dpr, dpr); g.clearRect(0, 0, w, h);
  if (!t.length) return;
  const L = 50, R = 10, T = 10, B = 24;
  let lo = Infinity, hi = -Infinity;
  for (const s of series) for (const v of s) { if (v < lo) lo = v; if (v > hi) hi = v; }
  if (lo === hi) { lo -= 1; hi += 1; } const pad = (hi - lo) * 0.08; lo -= pad; hi += pad;
  const t0 = t[0], t1 = t[t.length - 1] || 1;
  const X = (v: number) => L + ((v - t0) / (t1 - t0)) * (w - L - R), Y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (h - T - B);
  g.strokeStyle = '#e3e6ec'; g.fillStyle = '#667'; g.font = '11px system-ui'; g.lineWidth = 1;
  for (let i = 0; i <= 5; i++) {
    const v = lo + ((hi - lo) * i) / 5, y = Y(v); g.beginPath(); g.moveTo(L, y); g.lineTo(w - R, y); g.stroke(); g.fillText(v.toFixed(2), 4, y + 4);
    const tv = t0 + ((t1 - t0) * i) / 5, x = X(tv); g.beginPath(); g.moveTo(x, T); g.lineTo(x, h - B); g.stroke(); g.fillText(tv.toFixed(1) + ' s', x - 10, h - 6);
  }
  series.forEach((s, k) => {
    g.strokeStyle = COLORS[k % COLORS.length]; g.lineWidth = 2; g.beginPath();
    s.forEach((v, i) => (i ? g.lineTo(X(t[i]), Y(v)) : g.moveTo(X(t[i]), Y(v)))); g.stroke();
    g.fillStyle = COLORS[k % COLORS.length]; g.fillText(names[k] ?? `u${k + 1}`, w - R - 120, T + 14 + 14 * k);
  });
}
