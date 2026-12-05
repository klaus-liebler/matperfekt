// PTn-Glied aus Verzugszeit T_E (T_u) und Ausgleichszeit T_B (T_g) der Wendetangente, nach Strejc.
//
// n gleiche Zeitkonstanten T: G(s) = K / (1 + T·s)^n. Wendepunkt bei t_w = (n−1)·T, dort
//   h(t_w) = 1 − e^−a · Σ_{k=0..a} a^k/k!   und   T·h'(t_w) = a^a·e^−a / a!   mit a = n − 1.
// Daraus T_B/T = 1 / (T·h'(t_w)) und T_E/T = a − h(t_w)·T_B/T (Nullstelle der Wendetangente).
// Liegt T_E/T_B zwischen zwei Ordnungen, nimmt Strejc die kleinere und gleicht den Rest mit einer
// Totzeit T_t = T_E − T_E,n aus. So stimmen T_E und T_B genau. (Hudzovic trifft beide ohne Totzeit,
// braucht dafür aber verschieden große Zeitkonstanten und eine eigene Tafel; das Verhalten liegt
// zwischen den Ordnungen, Strejc mit Totzeit ist in der Lehre üblich und auf dem Gerät einfacher.)

export const MAX_ORDER = 10;

/** T_E/T und T_B/T einer PTn-Strecke mit n gleichen Zeitkonstanten */
export function ptnShape(n: number): { te: number; tb: number } {
  if (n <= 1) return { te: 0, tb: 1 };
  const a = n - 1;
  let fact = 1, sum = 1, term = 1;
  for (let k = 1; k <= a; k++) { fact *= k; term *= a / k; sum += term; }
  const h = 1 - Math.exp(-a) * sum, slope = a ** a * Math.exp(-a) / fact;
  const tb = 1 / slope;
  return { te: a - h * tb, tb };
}

export interface Ptn { n: number; T: number; Tt: number }

/** Strejc: Ordnung, Zeitkonstante und Rest-Totzeit aus T_E und T_B */
export function strejc(TE: number, TB: number): Ptn {
  if (!(TB > 0)) throw new Error('T_B muss größer als 0 sein');
  if (!(TE >= 0)) throw new Error('T_E darf nicht negativ sein');
  const r = TE / TB;
  let n = 1;
  for (let k = 2; k <= MAX_ORDER; k++) { const s = ptnShape(k); if (s.te / s.tb <= r + 1e-12) n = k; }
  const s = ptnShape(n), T = TB / s.tb;
  return { n, T, Tt: Math.max(0, TE - s.te * T) };
}

/** Parameter des Blocks: Eingabe 0 aus T_E und T_B, 1 direkt n, T und Totzeit */
export function ptnOf(p: Record<string, number>): Ptn {
  if (p.Eingabe !== 1) return strejc(p.T_E, p.T_B);
  if (!(Number.isInteger(p.n) && p.n >= 1 && p.n <= 20)) throw new Error('n: ganze Zahl von 1 bis 20');
  if (!(p.T > 0)) throw new Error('T muss größer als 0 sein');
  if (!(p.Totzeit >= 0)) throw new Error('Totzeit darf nicht negativ sein');
  return { n: p.n, T: p.T, Tt: p.Totzeit };
}
