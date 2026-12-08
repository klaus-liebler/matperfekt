// Runder Summierer (Block „Summe (rund)“, Typ SumRound): Eingänge auf dem Kreisumfang, Ausgang rechts.
// Winkel in Grad, 0° oben, gegen den Uhrzeigersinn positiv: 90° links, 180° unten, 270° rechts (Ausgang).
// Die Vorgaben (Start 90°, gegen den Uhrzeigersinn, Schritt 90°, „+ -“) ergeben den Standard-Regelkreis:
// Sollwert von links (+), Rückführung von unten (−). Gerechnet wird wie beim Summierer (Simulation/Library.cs).
import type { ParamValue } from './block';

/** Lage des Ausgangs */
export const OUTPUT_ANGLE = 270;

/** Vorzeichen aus der Operatorenfolge („+ -“, „++-“, Leerzeichen egal; auch „−“) */
export function sumSigns(text: ParamValue): number[] {
  const s = String(text ?? '').replace(/\s+/g, '');
  if (!s) throw new Error('Operatoren fehlen: z. B. „+ -“');
  return [...s].map(c => {
    if (c === '+') return 1;
    if (c === '-' || c === '−') return -1;
    throw new Error(`Operator „${c}“ gibt es nicht: nur + und -`);
  });
}

const num = (v: ParamValue | undefined, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const norm = (a: number) => ((a % 360) + 360) % 360;

/** Winkel der Eingänge in Grad (0…360) */
export function sumAngles(p: Record<string, ParamValue>, n: number): number[] {
  const start = num(p.Startwinkel, 90), step = num(p.Schrittwinkel, 90), dir = num(p.Drehrichtung, 0) === 1 ? -1 : 1;
  return Array.from({ length: n }, (_, i) => norm(start + dir * i * step));
}

/** Punkt auf dem Kreis (Mitte c, Radius r) zum Winkel; Bildschirm: y nach unten */
export function onCircle(angle: number, c: number, r: number) {
  const a = (angle * Math.PI) / 180;
  return { x: +(c - r * Math.sin(a)).toFixed(3), y: +(c - r * Math.cos(a)).toFixed(3), dx: -Math.sin(a), dy: -Math.cos(a) };
}

/** Port in Koordinaten des Symbols (Größe d × d): Lage auf dem Kreis und Richtung nach außen. Leitungen laufen
 *  waagerecht oder senkrecht an: Richtung ist die näher liegende Achse (bei 0°, 90° … genau radial). */
export function sumPorts(p: Record<string, ParamValue>, n: number, d = 40) {
  const port = (angle: number) => {
    const q = onCircle(angle, d / 2, d / 2), horizontal = Math.abs(q.dx) >= Math.abs(q.dy);
    return { u: q.x, v: q.y, du: horizontal ? Math.sign(q.dx) : 0, dv: horizontal ? 0 : Math.sign(q.dy) };
  };
  return { in: sumAngles(p, n).map(port), out: [port(OUTPUT_ANGLE)] };
}

/** Hinweis bei ungünstiger Lage: Eingang auf dem Ausgang oder zwei Eingänge an derselben Stelle */
export function sumRoundProblem(p: Record<string, ParamValue>): string | undefined {
  let signs: number[];
  try { signs = sumSigns(p.Operatoren ?? '+ -'); } catch (e) { return (e as Error).message; }
  const a = sumAngles(p, signs.length), same = (x: number, y: number) => Math.abs(norm(x - y + 180) - 180) < 1;
  const hit = a.findIndex(x => same(x, OUTPUT_ANGLE));
  if (hit >= 0) return `Eingang ${hit + 1} liegt auf dem Ausgang (rechts, ${OUTPUT_ANGLE}°): Startwinkel, Drehrichtung oder Schrittwinkel ändern`;
  for (let i = 0; i < a.length; i++) for (let j = i + 1; j < a.length; j++)
    if (same(a[i], a[j])) return `Eingang ${i + 1} und ${j + 1} liegen an derselben Stelle (${Math.round(a[i])}°)`;
  return undefined;
}
