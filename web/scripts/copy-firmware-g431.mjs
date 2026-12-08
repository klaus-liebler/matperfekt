// Kopiert die gebaute Firmware des STM32G431 (beide Boards) nach web/public/firmware/stm32g431/<Kennung>/ und schreibt manifest.json dazu.
// Die App flasht sie über WebUSB und den DFU-Bootloader im ROM des Chips (src/hw/dfuse.ts, Dialog „Firmware installieren“).
// Kennung = die ersten 4 Byte des SHA-256 über Quellen und rto5s-Stand, wie die Firmware sie in INFO meldet
// (firmware/stm32g431/cmake/version.cmake). Je Board ein Bild; das Feld board im Manifest sagt, welches.
// Vorher: cmake --build --preset g431 im Ordner firmware/stm32g431. Aufruf: npm run copy:firmware:g431
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const BOARDS = { 'stm32g431-mini': 'matperfekt_mini.bin', 'stm32g431-weact': 'matperfekt_weact.bin' };
const build = resolve(import.meta.dirname, '../../firmware/stm32g431/build'), txt = join(build, 'gen/firmware.txt');
const missing = [txt, ...Object.values(BOARDS).map(b => join(build, b))].find(f => !existsSync(f));
if (missing) { console.error(`${missing} fehlt. Zuerst im Ordner firmware/stm32g431 "cmake --build --preset g431" ausführen.`); process.exit(1); }
const firmware = readFileSync(txt, 'utf8').trim(), [version, id] = firmware.split(' ');
if (!/^[0-9a-f]{8}$/.test(id)) { console.error(`Fassung unlesbar: ${firmware}`); process.exit(1); }

const root = resolve(import.meta.dirname, '../public/firmware/stm32g431'), dir = join(root, id);
rmSync(root, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
const files = Object.entries(BOARDS).map(([board, bin]) => {
  const name = `${board}.bin`, data = readFileSync(join(build, bin));
  copyFileSync(join(build, bin), join(dir, name));
  return { offset: 0x08000000, name, size: data.length, md5: createHash('md5').update(data).digest('hex'), board };
});
const manifest = { chip: 'STM32G431', version, id, firmware, files };
writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(`Firmware ${firmware}: ${files.map(f => `${f.name} (${f.size} Byte)`).join(', ')} nach ${dir}`);
