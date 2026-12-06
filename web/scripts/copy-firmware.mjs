// Kopiert die gebaute ESP32-S3-Firmware nach web/public/firmware/esp32s3/<Kennung>/ und schreibt manifest.json dazu.
// Die App flasht sie über Web Serial (src/hw/esp-flasher.ts, Dialog „Firmware installieren“). Kennung = die ersten
// 4 Byte des ELF-SHA-256 aus dem App-Bild, wie die Firmware sie in INFO meldet: Jede neue Fassung bekommt einen neuen
// Ordner, der Service Worker lädt sie dann neu. Die Bilder sind eingecheckt (der Web-Build braucht kein ESP-IDF).
// Vorher: idf.py build im Ordner firmware/esp32s3. Aufruf: npm run copy:firmware
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';

const build = resolve(import.meta.dirname, '../../firmware/esp32s3/build');
const args = join(build, 'flash_args');
if (!existsSync(args)) { console.error(`${args} fehlt. Zuerst im Ordner firmware/esp32s3 "idf.py build" ausführen.`); process.exit(1); }
const files = readFileSync(args, 'utf8').split(/\r?\n/).map(l => /^(0x[0-9a-f]+)\s+(\S+)$/i.exec(l.trim())).filter(Boolean)
  .map(m => ({ offset: parseInt(m[1], 16), path: join(build, m[2]) }));
const app = files.find(f => f.offset === 0x10000);
if (!app) { console.error('Kein App-Bild bei 0x10000 in flash_args'); process.exit(1); }

// esp_app_desc_t nach Bildkopf (24 Byte) und Segmentkopf (8 Byte): Version bei +16, ELF-SHA-256 bei +144
const bin = readFileSync(app.path), o = 32;
if (bin.readUInt32LE(o) !== 0xabcd5432) { console.error('App-Bild ohne esp_app_desc_t'); process.exit(1); }
const version = bin.subarray(o + 16, o + 48).toString('utf8').replace(/\0.*$/s, ''), id = bin.subarray(o + 144, o + 148).toString('hex');

const root = resolve(import.meta.dirname, '../public/firmware/esp32s3'), dir = join(root, id);
rmSync(root, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
const manifest = { chip: 'ESP32-S3', version, id, firmware: `${version} ${id}`, files: files.map(f => {
  const data = readFileSync(f.path), name = basename(f.path);
  copyFileSync(f.path, join(dir, name));
  return { offset: f.offset, name, size: data.length, md5: createHash('md5').update(data).digest('hex') };
}) };
writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(`Firmware ${manifest.firmware}: ${manifest.files.map(f => `${f.name} (${f.size} Byte @0x${f.offset.toString(16)})`).join(', ')} nach ${dir}`);
