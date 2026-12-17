// ZIP lesen (Vorlage Latex_Template_2027.zip, Paper aus Overleaf): Verfahren „stored“ und „deflate“, über das zentrale
// Verzeichnis, Dateinamen in UTF-8 oder CP437. Entpackt mit DecompressionStream('deflate-raw') des Browsers (auch in Node).

export interface UnzipEntry { path: string; data: Uint8Array }

const CP437 = 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■ ';
const name = (b: Uint8Array, utf8: boolean) => utf8 ? new TextDecoder().decode(b) : [...b].map(c => (c < 128 ? String.fromCharCode(c) : CP437[c - 128])).join('');

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const out = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(out).arrayBuffer());
}

/** Alle Dateien (ohne Ordnereinträge); wirft bei kaputten oder verschlüsselten Archiven */
export async function unzip(zip: Uint8Array): Promise<UnzipEntry[]> {
  const v = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  let eocd = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 22 - 65535); i--) if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('Keine ZIP-Datei');
  const count = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  const entries: UnzipEntry[] = [];
  for (let n = 0; n < count; n++) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error('ZIP-Verzeichnis beschädigt');
    const flags = v.getUint16(p + 8, true), method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true);
    const nameLen = v.getUint16(p + 28, true), extraLen = v.getUint16(p + 30, true), commentLen = v.getUint16(p + 32, true), local = v.getUint32(p + 42, true);
    const path = name(zip.subarray(p + 46, p + 46 + nameLen), !!(flags & 0x800)).replace(/\\/g, '/');
    p += 46 + nameLen + extraLen + commentLen;
    if (path.endsWith('/')) continue;
    if (flags & 1) throw new Error(`„${path}“ ist verschlüsselt`);
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true), raw = zip.subarray(start, start + size);
    if (method === 0) entries.push({ path, data: raw.slice() });
    else if (method === 8) entries.push({ path, data: await inflate(raw) });
    else throw new Error(`„${path}“: Kompressionsverfahren ${method} wird nicht unterstützt`);
  }
  return entries;
}
