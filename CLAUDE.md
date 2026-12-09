# MatPerfekt – Hinweise für Claude

## Tests
- Bei kleinen Korrekturen nur `npm run test:quick` (im Ordner `web`, wenige Sekunden) plus die direkt betroffenen Tests
  (einzelne Vitest-Dateien als Argument, höchstens der eine betroffene e2e-Lauf). Nicht die ganze Suite.
- `npm test` bei Änderungen an Simulationskern, Firmware oder Skript-API; `npm run test:full` nur auf Wunsch von Klaus
  oder vor größeren Releases. Übersicht in README.md, Abschnitt „Welche Tests wann“.

## Hardware-Pins
- Pins in Beispielen, Tests und Doku nie ohne Vorlage erfinden (Klaus, 8.12.2026). Vorlage: Klaus' Simulink-Modell,
  Schaltplan oder seine Angabe; Pins fest auf der Platine (LED, Taster) sind belegt. Ohne Vorlage nachfragen.
  Schwebekörper/DFRS am Mega: Pins wie `DFRS_Strecke_26a.slx` (Klaus, 9.12.2026; Ventilator D5 + Relais D4, Servo D9 mit
  Kalibrierung 90°, Höhe A0 · 0,0674). Die .slx liegt ungetrackt im Repo-Wurzelordner, nicht committen. Tabelle in docs/arduino-mega.md.

## Firmware
- Die App setzt auf allen Boards (ESP32-S3, STM32G431, Arduino Mega) die mitgelieferte Firmware voraus (Klaus, 8.12.2026).
  Keine Rückfälle oder Kompatibilitätszweige für ältere Firmware. Prüfung an einer Stelle: `web/src/hw/firmware-check.ts`;
  bei älterer/anderer Fassung Dialog „Firmware aktualisieren“, alles außer Flashen wird abgelehnt.
