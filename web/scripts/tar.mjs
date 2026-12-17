// Kleiner TAR-Leser und -Schreiber (ustar, nur Dateien) für scripts/fetch-tex.mjs.

/** Pfad → Inhalt aller Dateien (pax-Kopfzeilen mit langen Pfaden werden beachtet) */
export function parseTar(buf) {
  const files = new Map();
  let off = 0, longName;
  const str = (o, n) => buf.toString('utf8', o, o + n).replace(/\0.*$/s, '');
  while (off + 512 <= buf.length) {
    if (buf[off] === 0) break;
    const name = str(off, 100), size = parseInt(str(off + 124, 12).trim() || '0', 8), type = String.fromCharCode(buf[off + 156] || 48);
    const prefix = str(off + 345, 155), data = buf.subarray(off + 512, off + 512 + size);
    if (type === 'x') {
      const m = data.toString('utf8').match(/\d+ path=([^\n]*)\n/);
      if (m) longName = m[1];
    } else if (type === 'L') longName = data.toString('utf8').replace(/\0.*$/s, '');
    else {
      const path = (longName ?? (prefix ? `${prefix}/${name}` : name)).replace(/^\.\//, '');
      if (type === '0' || type === '\0') files.set(path, Buffer.from(data));
      longName = undefined;
    }
    off += 512 + Math.ceil(size / 512) * 512;
  }
  return files;
}

/** TAR aus Pfad → Inhalt (Pfade bis 255 Zeichen über das ustar-Präfix) */
export function writeTar(files) {
  const parts = [];
  for (const [path, data] of files) {
    const h = Buffer.alloc(512);
    let name = path, prefix = '';
    if (Buffer.byteLength(name) > 100) { const i = path.lastIndexOf('/', path.length - 1); prefix = path.slice(0, i); name = path.slice(i + 1); }
    h.write(name, 0, 100); h.write('0000644\0', 100); h.write('0000000\0', 108); h.write('0000000\0', 116);
    h.write(data.length.toString(8).padStart(11, '0') + '\0', 124); h.write('00000000000\0', 136);
    h.write('        ', 148); h.write('0', 156); h.write('ustar\0', 257); h.write('00', 263); h.write(prefix, 345, 155);
    let sum = 0; for (const b of h) sum += b;
    h.write(sum.toString(8).padStart(6, '0') + '\0 ', 148);
    parts.push(h, data, Buffer.alloc((512 - (data.length % 512)) % 512));
  }
  parts.push(Buffer.alloc(1024));
  return Buffer.concat(parts);
}
