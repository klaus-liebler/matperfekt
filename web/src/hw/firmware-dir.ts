// Mitgelieferte Firmware (vite.config.ts, scripts/copy-firmware.mjs, copy-firmware-mega.mjs): Pfad des Manifests und Fassung
declare const __FIRMWARE_MANIFEST__: string;
declare const __FIRMWARE__: string;
declare const __FIRMWARES__: Record<'esp32s3' | 'mega2560', { manifest: string; firmware: string }>;
/** ESP32-S3: relativ zur App, leer: keine Firmware mitgeliefert */
export const FIRMWARE_MANIFEST: string = __FIRMWARE_MANIFEST__;
/** Fassung wie in INFO („2026.12.6 1a2b3c4d“) */
export const FIRMWARE: string = __FIRMWARE__;
/** Je Board (BoardId in engine/boards.ts): Manifest und Fassung, leer: keine mitgeliefert */
export const FIRMWARES = __FIRMWARES__;
