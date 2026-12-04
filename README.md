# MatPerfekt

Web-basierte, Simulink-artige Modellierungs- und Simulationsumgebung als Single Page Application.
C# statt MATLAB als Programmiersprache (Roslyn im Browser via WebAssembly, geplant),
Monaco als Editor und Monitor & Tune echter Hardware (ESP32-S3, STM32) über WebUSB.

## Aufbau

| Ordner | Inhalt |
|---|---|
| `web/` | SPA (TypeScript + Vite): Blockdiagramm-Editor, Solver, Scope, Monaco, Monitor & Tune über WebUSB |
| `firmware/` | Gerätefirmware (ESP32-S3) und transportunabhängige Protokoll-Bibliothek, siehe [firmware/README.md](firmware/README.md) |
| `docs/` | [Binärprotokoll für Monitor & Tune](docs/protocol.md) |

## Entwicklung

```bash
cd web
npm install
npm run dev
npm test     # prüft das Protokoll gegen die C-Firmware-Implementierung (braucht cc)
```

WebUSB funktioniert nur in Chromium-Browsern (Chrome, Edge) und nur über `https://` oder `localhost`.

## Lizenz

MIT, siehe [LICENSE](LICENSE).
