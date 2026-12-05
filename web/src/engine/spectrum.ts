// Amplitudenspektrum für die FFT-Senke: einseitig, mit Fensterfunktion, auf die Amplitude eines Sinus normiert.
// Ein Sinus u = A·sin(2πft) ergibt bei f einen Wert nahe A (genau A, wenn f auf einer Frequenzstütze liegt).

/** Radix-2-FFT an Ort und Stelle; Länge muss eine Zweierpotenz sein */
export function fft(re: Float64Array, im: Float64Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = -2 * Math.PI / len, wr = Math.cos(a), wi = Math.sin(a);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const p = i + k, q = p + len / 2, tr = re[q] * cr - im[q] * ci, ti = re[q] * ci + im[q] * cr;
        re[q] = re[p] - tr; im[q] = im[p] - ti; re[p] += tr; im[p] += ti;
        [cr, ci] = [cr * wr - ci * wi, cr * wi + ci * wr];
      }
    }
  }
}

export const WINDOWS = ['Rechteck', 'Hann'];
export const SCALES = ['linear', 'dB'];

/**
 * t, y: aufgezeichnetes Signal mit fester Schrittweite. start: erst ab dieser Zeit (Einschwingen weglassen).
 * Liefert Frequenzen in Hz und Amplituden (oder 20·log10 der Amplitude bei dB).
 */
export function spectrum(t: number[], y: number[], start = 0, window = 0, scale = 0): { f: number[]; a: number[] } {
  const from = t.findIndex(s => s >= start - 1e-12), n = from < 0 ? 0 : y.length - from;
  if (n < 4 || t.length < 2) return { f: [], a: [] };
  const h = t[1] - t[0];
  let size = 1; while (size < n) size <<= 1;
  const re = new Float64Array(size), im = new Float64Array(size);
  let gain = 0;
  for (let i = 0; i < n; i++) {
    const w = window === 1 ? 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (n - 1)) : 1;
    re[i] = w * y[from + i]; gain += w;
  }
  fft(re, im);
  const f: number[] = [], a: number[] = [];
  for (let k = 0; k <= size / 2; k++) {
    const amp = Math.hypot(re[k], im[k]) / gain * (k === 0 || k === size / 2 ? 1 : 2);
    f.push(k / (size * h));
    a.push(scale === 1 ? 20 * Math.log10(Math.max(amp, 1e-12)) : amp);
  }
  return { f, a };
}
