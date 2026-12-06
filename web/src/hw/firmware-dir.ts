// Mitgelieferte ESP32-S3-Firmware (vite.config.ts, scripts/copy-firmware.mjs): Pfad des Manifests und Fassung
declare const __FIRMWARE_MANIFEST__: string;
declare const __FIRMWARE__: string;
/** Relativ zur App, leer: keine Firmware mitgeliefert */
export const FIRMWARE_MANIFEST: string = __FIRMWARE_MANIFEST__;
/** Fassung wie in INFO („2026.12.6 1a2b3c4d“) */
export const FIRMWARE: string = __FIRMWARE__;
