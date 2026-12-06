// Neubau der .NET-Laufzeit oder Firmware bei laufendem Entwicklungsserver: alte Kennungen werden auf die aktuelle umgeleitet,
// und ein Ladefehler einer älteren Fassung wird als „Neue Version – neu laden“ erkannt.
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error: .mjs ohne Typen (Hilfsskript für vite.config.ts)
import { redirectStale } from '../scripts/versioned-dirs.mjs';
import { StaleVersionError, staleImport } from '../src/csharp/dotnet';

describe('Versionierte Ordner im Entwicklungsserver', () => {
  const pub = mkdtempSync(join(tmpdir(), 'mp-pub-'));
  mkdirSync(join(pub, 'dotnet/68354f42a1e5/_framework'), { recursive: true });
  mkdirSync(join(pub, 'firmware/esp32s3/2376d231'), { recursive: true });

  it('leitet eine alte Kennung auf die aktuelle um, die aktuelle bleibt', () => {
    expect(redirectStale('/dotnet/4e9d27c405f9/_framework/dotnet.js', pub)).toBe('/dotnet/68354f42a1e5/_framework/dotnet.js');
    expect(redirectStale('/dotnet/68354f42a1e5/_framework/dotnet.js', pub)).toBeUndefined();
    expect(redirectStale('/firmware/esp32s3/a4a225b1/manifest.json', pub)).toBe('/firmware/esp32s3/2376d231/manifest.json');
    expect(redirectStale('/src/app.ts', pub)).toBeUndefined();
    expect(redirectStale('/dotnet/kurz/_framework/dotnet.js', pub)).toBeUndefined();
  });

  it('erkennt Ladefehler einer älteren Fassung', () => {
    expect(staleImport(new TypeError('Failed to fetch dynamically imported module: http://localhost:5199/dotnet/4e9d27c405f9/_framework/dotnet.js'))).toBe(true);
    expect(staleImport(new TypeError('error loading dynamically imported module'))).toBe(true);
    expect(staleImport(new Error('Division durch null'))).toBe(false);
    expect(new StaleVersionError().message).toMatch(/neu laden/);
  });
});
