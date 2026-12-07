// Kopiert die gebaute Firmware des Arduino Mega 2560 nach web/public/firmware/mega2560/<Kennung>/ und schreibt manifest.json dazu.
// Die App flasht sie über Web Serial und den Arduino-Bootloader (src/hw/stk500.ts, Dialog „Firmware installieren“).
// Kennung = die ersten 4 Byte des SHA-256 über die Quellen, wie die Firmware sie in INFO meldet (firmware/mega2560/version.py).
// Vorher: pio run im Ordner firmware/mega2560. Aufruf: npm run copy:firmware:mega
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const build = resolve(import.meta.dirname, '../../firmware/mega2560/.pio/build/mega');
const hex = join(build, 'firmware.hex'), txt = join(build, 'firmware.txt');
if (!existsSync(hex) || !existsSync(txt)) { console.error(`${hex} fehlt. Zuerst im Ordner firmware/mega2560 "pio run" ausführen.`); process.exit(1); }
const firmware = readFileSync(txt, 'utf8').trim(), [version, id] = firmware.split(' ');
if (!/^[0-9a-f]{8}$/.test(id)) { console.error(`Fassung unlesbar: ${firmware}`); process.exit(1); }

const root = resolve(import.meta.dirname, '../public/firmware/mega2560'), dir = join(root, id);
rmSync(root, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
const data = readFileSync(hex);
copyFileSync(hex, join(dir, 'firmware.hex'));
const manifest = { chip: 'ATmega2560', version, id, firmware, files: [{ offset: 0, name: 'firmware.hex', size: data.length, md5: createHash('md5').update(data).digest('hex') }] };
writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(`Firmware ${firmware}: firmware.hex (${data.length} Byte) nach ${dir}`);
