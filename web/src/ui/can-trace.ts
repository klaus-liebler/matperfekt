// Eingabe einer Botschaft wie candump (Senden-Zeile der App „CAN-Analyse“). Der Trace selbst steht in can/trace.ts.
import { FD_LENGTHS, type CanFrame } from '../hw/can';

/** Gesendete Botschaft aus einer Eingabe wie candump: „123#DEADBEEF“, „1ABCDEF0#01“ (mehr als 3 Ziffern: 29 Bit), „123#R“,
 *  CAN FD „123##1“ + bis 64 Byte (Ziffer nach ##: 1 = mit Umschaltung auf die Datenbitrate, 0 = ohne) */
export function parseFrameText(s: string): Omit<CanFrame, 't'> {
  const m = /^\s*([0-9A-Fa-f]{1,8})#(R|[0-9A-Fa-f]*|#[0-9A-Fa-f][0-9A-Fa-f]*)\s*$/.exec(s);
  if (!m) throw new Error('Format: Kennung#Daten in Hex, z. B. 123#DEADBEEF (29 Bit: 8 Ziffern), 123#R für eine Anfrage, 123##1DEADBEEF für CAN FD');
  const ext = m[1].length > 3, id = parseInt(m[1], 16);
  if (id > (ext ? 0x1fffffff : 0x7ff)) throw new Error(`Kennung ${m[1]} ist zu groß`);
  if (m[2] === 'R') return { id, ext, rtr: true, data: new Uint8Array() };
  const fd = m[2].startsWith('#'), text = fd ? m[2].slice(2) : m[2];
  if (text.length % 2 || text.length > (fd ? 128 : 16)) throw new Error(`Daten: ganze Bytes, höchstens ${fd ? 64 : 8}`);
  const data = Uint8Array.from(text.match(/../g) ?? [], x => parseInt(x, 16));
  if (!fd) return { id, ext, data };
  if (!FD_LENGTHS.includes(data.length)) throw new Error(`CAN FD: ${data.length} Byte geht nicht. Möglich: ${FD_LENGTHS.join(', ')}`);
  return { id, ext, data, fd: true, brs: (parseInt(m[2][1], 16) & 1) === 1 };
}
