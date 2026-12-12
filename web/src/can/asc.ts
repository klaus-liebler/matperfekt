// Mitschnitte im Format Vector ASC (.asc): lesen und schreiben. Aufbau der Zeilen nach den Angaben in python-can
// (can/io/asc.py), eigener Code. Gegenstück in C#: CanLog (Api/Can.cs).
import { FD_LENGTHS, isFd, type CanFrame } from '../hw/can';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const two = (n: number, w = 2) => String(n).padStart(w, '0');
const dateText = (d: Date) => `${DAYS[d.getDay()]} ${MONTHS[d.getMonth()]} ${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}.${two(d.getMilliseconds(), 3)} ${d.getFullYear()}`;
const hex = (n: number, w = 2) => n.toString(16).toUpperCase().padStart(w, '0');

/** Kanäle heißen in ASC 1, 2, …: in der Reihenfolge von channels, weitere dahinter. Zeiten ab der ersten Botschaft */
export function ascText(frames: CanFrame[], channels: readonly string[] = [], date = new Date()): string {
  const names = [...channels], d = dateText(date), t0 = frames.reduce((a, f) => Math.min(a, f.t), frames[0]?.t ?? 0);
  const number = (ch: string) => { let i = names.indexOf(ch); if (i < 0) i = names.push(ch) - 1; return i + 1; };
  const lines = frames.map(f => {
    const time = (f.t - t0).toFixed(6).padStart(11), ch = number(f.ch ?? ''), id = `${f.id.toString(16).toUpperCase()}${f.ext ? 'x' : ''}`, dir = f.tx ? 'Tx' : 'Rx';
    if (f.err) return `${time} ${ch}  ErrorFrame`;
    if (f.rtr) return `${time} ${ch}  ${id.padEnd(15)} ${dir}   r`;
    const data = Array.from(f.data, b => hex(b)).join(' ');
    if (!isFd(f)) return `${time} ${ch}  ${id.padEnd(15)} ${dir}   d ${f.data.length} ${data}`.trimEnd();
    // Merker: Bit 12 FD, Bit 13 BRS; Dauer, Länge, CRC und Bit-Timing sind unbekannt (0)
    return `${time} CANFD ${String(ch).padStart(3)} ${dir}   ${id.padStart(8)}  ${f.brs ? 1 : 0} 0 ${Math.max(0, FD_LENGTHS.indexOf(f.data.length)).toString(16)} ${String(f.data.length).padStart(2)} ${data} 0 0 ${hex(0x1000 | (f.brs ? 0x2000 : 0), 4)} 0 0 0 0 0`;
  });
  return [`date ${d}`, 'base hex  timestamps absolute', 'no internal events logged', `Begin TriggerBlock ${d}`, '   0.000000 Start of measurement', ...lines, 'End TriggerBlock', ''].join('\n');
}
