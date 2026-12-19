// Warn- und Alarmton. Browser erlauben Ton erst nach einer Bedienung der Seite: unlockSound() in einem Klick-Handler aufrufen.
let ctx: AudioContext | undefined;

export function unlockSound() {
  try { ctx ??= new AudioContext(); if (ctx.state === 'suspended') void ctx.resume().catch(() => {}); } catch { /* kein Ton verfügbar */ }
}

/** 1 Warnung: ein tiefer Ton; 2 Alarm: zwei hohe */
export function beep(level: 1 | 2) {
  if (!ctx || ctx.state !== 'running') return;
  const c = ctx;
  (level === 2 ? [[0, 980], [0.18, 1320]] : [[0, 560]]).forEach(([at, hz]) => {
    const o = c.createOscillator(), g = c.createGain(), t = c.currentTime + at, len = level === 2 ? 0.15 : 0.25;
    o.type = level === 2 ? 'square' : 'sine'; o.frequency.value = hz;
    // weich ein- und ausblenden, sonst knackt es
    const v = level === 2 ? 0.12 : 0.25;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + 0.01); g.gain.setValueAtTime(v, t + len - 0.03); g.gain.linearRampToValueAtTime(0, t + len);
    o.connect(g).connect(c.destination); o.start(t); o.stop(t + len);
  });
}
