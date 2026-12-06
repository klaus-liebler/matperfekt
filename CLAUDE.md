# MatPerfekt – Hinweise für Claude

## Tests
- Bei kleinen Korrekturen nur `npm run test:quick` (im Ordner `web`, wenige Sekunden) plus die direkt betroffenen Tests
  (einzelne Vitest-Dateien als Argument, höchstens der eine betroffene e2e-Lauf). Nicht die ganze Suite.
- `npm test` bei Änderungen an Simulationskern, Firmware oder Skript-API; `npm run test:full` nur auf Wunsch von Klaus
  oder vor größeren Releases. Übersicht in README.md, Abschnitt „Welche Tests wann“.
