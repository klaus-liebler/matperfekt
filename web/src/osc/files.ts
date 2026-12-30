// Dateien des Oszilloskops: letzter Block als CSV
import type { Frame } from './oscilloscope';

/** Eine Zeile je Abtastwert, Zeit ab dem Trigger; Punkt als Dezimalzeichen und Strichpunkt wie beim Logikanalysator (Readtable liest beides von selbst) */
export function writeCsv(f: Frame, names: string[]): { text: string; rows: number } {
  const on = f.ch.flatMap((d, k) => (d ? [{ d, name: names[k].replace(/[;\r\n"]/g, '_') }] : [])), rows = on[0]?.d.length ?? 0;
  const out = [`t_s;${on.map(c => `${c.name}_V`).join(';')}`];
  for (let i = 0; i < rows; i++) out.push(`${+((i - f.at) / f.rate).toPrecision(10)};${on.map(c => +c.d[i].toPrecision(6)).join(';')}`);
  return { text: out.join('\n') + '\n', rows };
}
