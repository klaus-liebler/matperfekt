// Alle Boards gleich: Die App setzt die mitgelieferte Firmware voraus. Ältere oder andere Fassung → Aufforderung
// „Firmware aktualisieren“ (Dialog mit dem Flash-Weg des Boards), aktuelle → nichts. Keine Rückfälle für alte Firmware.
import { describe, expect, it } from 'vitest';
import { firmwareProblem } from '../src/hw/firmware-check';

const shipped = { esp32s3: { firmware: '2026.12.8 11879640' }, mega2560: { firmware: '2026.12.8 267ba2a3' }, stm32g431: { firmware: '2026.12.7 6b4ad6f0' } };
const boards = [['esp32s3', 'ESP32-S3', 'esp32s3'], ['mega2560', 'Arduino Mega 2560', 'mega2560'],
  ['stm32g431-mini', 'HSOS MiniG431', 'stm32g431'], ['stm32g431-weact', 'WeAct G431 Core', 'stm32g431']] as const;

describe('Firmware-Prüfung', () => {
  for (const [board, name, dir] of boards) {
    it(`${name}: alte Fassung → Update, aktuelle → kein Dialog`, () => {
      const want = shipped[dir].firmware;
      expect(firmwareProblem({ board, firmware: want }, shipped)).toBeUndefined();
      const old = firmwareProblem({ board, firmware: '2026.12.1 aaaaaaaa' }, shipped)!;
      expect(old).toContain(name);
      expect(old).toContain(`ist nicht die aktuelle (${want})`);
      expect(old).toContain('„Firmware aktualisieren“');
      // gleiche Fassung, andere Kennung (anders gebaut) zählt auch als veraltet
      expect(firmwareProblem({ board, firmware: want.replace(/ .*/, ' ffffffff') }, shipped)).toBeDefined();
      // neuer als mitgeliefert (Entwicklung): erlaubt
      expect(firmwareProblem({ board, firmware: '2027.1.1 bbbbbbbb' }, shipped)).toBeUndefined();
    });
  }

  it('Firmware ohne Fassung und ohne Board (ganz alt) gilt als ESP32-S3 und muss aktualisiert werden', () => {
    expect(firmwareProblem({}, shipped)).toMatch(/^ESP32-S3: Die Firmware auf dem Gerät \(ältere Fassung ohne Kennung\)/);
  });

  it('Ohne mitgelieferte Firmware (Entwicklung) keine Prüfung', () => {
    expect(firmwareProblem({ board: 'mega2560', firmware: '2026.1.1 aaaaaaaa' }, {})).toBeUndefined();
  });
});
