// Auswertung für das Oszilloskop: Trigger in Software, Messwerte, Spektrum
export type Slope = 'r' | 'f';

/** Erster Durchgang durch level in [from, to), auf Bruchteile eines Abtastwerts genau; vorher muss das Signal um hyst auf der anderen Seite gewesen sein */
export function findTrigger(d: Float32Array, level: number, slope: Slope, hyst: number, from: number, to: number): number | undefined {
  const s = slope === 'r' ? 1 : -1;
  let armed = false;
  // Schon vor from scharf werden, sonst fehlt eine Flanke kurz dahinter
  for (let i = 0; i < Math.min(to, d.length); i++) {
    const v = s * (d[i] - level);
    if (v < -hyst) armed = true;
    else if (armed && v >= 0) {
      armed = false;
      const p = s * (d[i - 1] - level), x = i - (v > p ? v / (v - p) : 0);
      if (x >= from) return x;
    }
  }
  return undefined;
}

export interface Measures { vpp: number; mean: number; rms: number; min: number; max: number; freq?: number; duty?: number; /** mindestens ein Wert am Anschlag des Wandlers */ clipped: boolean }
/** Messwerte über alle Werte; Frequenz und Tastgrad aus den Durchgängen durch die Mitte */
export function measure(d: Float32Array, rate: number, limit = Infinity): Measures {
  let min = Infinity, max = -Infinity, sum = 0, sq = 0;
  for (const v of d) { if (v < min) min = v; if (v > max) max = v; sum += v; sq += v * v; }
  const n = d.length, vpp = max - min, m: Measures = { vpp, min, max, mean: sum / n, rms: Math.sqrt(sq / n), clipped: min <= -limit || max >= limit * 127 / 128 };
  const mid = (min + max) / 2, h = Math.max(vpp * 0.15, Number.isFinite(limit) ? limit * 3 / 128 : 0); // mindestens 3 Stufen des Wandlers, sonst zählt Rauschen mit
  const up: number[] = [], down: number[] = [];
  let side = 0, last = 0;
  for (let i = 0; i < n; i++) {
    const v = d[i] - mid;
    if (i && (d[i - 1] - mid) * v <= 0 && d[i - 1] !== d[i]) last = i - v / (d[i] - d[i - 1]);
    if (v > h) { if (side < 0) up.push(last); side = 1; } else if (v < -h) { if (side > 0) down.push(last); side = -1; }
  }
  if (up.length > 1) {
    const span = up[up.length - 1] - up[0];
    m.freq = (up.length - 1) * rate / span;
    let high = 0;
    for (let k = 0; k + 1 < up.length; k++) { const e = down.find(x => x > up[k]); if (e !== undefined) high += e - up[k]; }
    m.duty = high / span;
  }
  return m;
}

/** FFT an Ort und Stelle, Länge Zweierpotenz */
export function fft(re: Float64Array, im: Float64Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let b = n >> 1;
    for (; j & b; b >>= 1) j ^= b;
    j ^= b;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  const { cos, sin } = tables(n);
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1, step = n / len;
    for (let i = 0; i < n; i += len) for (let k = 0, w = 0; k < half; k++, w += step) {
      const a = i + k, b = a + half, xr = re[b] * cos[w] + im[b] * sin[w], xi = im[b] * cos[w] - re[b] * sin[w];
      re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
    }
  }
}
let table = { n: 0, cos: new Float64Array(), sin: new Float64Array(), hann: new Float64Array() };
function tables(n: number) {
  if (table.n !== n) {
    const f = (g: (x: number) => number, len: number) => Float64Array.from({ length: len }, (_, k) => g(2 * Math.PI * k / n));
    table = { n, cos: f(Math.cos, n / 2), sin: f(Math.sin, n / 2), hann: f(x => 0.5 - 0.5 * Math.cos(x), n) };
  }
  return table;
}

/** Pegel in dBV (Effektivwert) je Linie bis zur halben Abtastrate, Hann-Fenster, ohne Gleichanteil */
export function spectrum(d: Float32Array): Float32Array {
  const n = d.length, { hann } = tables(n), re = new Float64Array(n), im = new Float64Array(n);
  let mean = 0;
  for (let i = 0; i < n; i++) mean += d[i] * hann[i] * 2 / n; // mit dem Fenster gewichtet, sonst bleibt ein Rest bei 0 Hz
  for (let i = 0; i < n; i++) re[i] = (d[i] - mean) * hann[i];
  fft(re, im);
  const out = new Float32Array(n / 2), scale = 8 / (n * n); // (2 · 2/n / √2)², die 2 gleicht das Fenster aus
  for (let k = 0; k < out.length; k++) out[k] = 10 * Math.log10((re[k] * re[k] + im[k] * im[k]) * scale + 1e-20);
  return out;
}

/** Linien 0 … span auf cols Spalten: je Spalte der höchste Wert, bei weniger Linien als Spalten dazwischen linear */
export function toColumns(db: Float32Array, df: number, span: number, cols: number): Float32Array {
  const out = new Float32Array(cols), w = span / (cols - 1) / df, at = (x: number) => { const i = Math.max(0, Math.min(db.length - 2, Math.floor(x))), f = Math.min(1, x - i); return db[i] * (1 - f) + db[i + 1] * f; };
  for (let c = 0; c < cols; c++) {
    let v = at(c * w);
    for (let i = Math.max(0, Math.ceil((c - 0.5) * w)); i <= (c + 0.5) * w && i < db.length; i++) if (db[i] > v) v = db[i];
    out[c] = v;
  }
  return out;
}

/** Höchste Linie bis span, durch eine Parabel zwischen den Linien verfeinert */
export function peak(db: Float32Array, df: number, span: number): { f: number; db: number } {
  let k = 2;
  for (let i = 3; i < db.length - 1 && i * df <= span; i++) if (db[i] > db[k]) k = i;
  const a = db[k - 1], b = db[k], c = db[k + 1], q = a - 2 * b + c, x = q < 0 ? (a - c) / (2 * q) : 0;
  return { f: (k + x) * df, db: b - (a - c) * x / 4 };
}
