# MatPerfekt

Web-basierte, Simulink-artige Modellierungs- und Simulationsumgebung als Single Page Application.
C# statt MATLAB als Programmiersprache (Roslyn im Browser via WebAssembly, geplant),
Monaco als Editor und Monitor & Tune echter Hardware (ESP32-S3, STM32) über WebUSB.

## Aufbau

| Ordner | Inhalt |
|---|---|
| `web/` | SPA (TypeScript + Vite): Blockdiagramm-Editor, Solver, Scope, Monaco, Monitor & Tune über WebUSB |
| `dotnet/` | C#-Teil: Roslyn-Blockcompiler (`MatPerfekt.Compiler`), WebAssembly-Host (`MatPerfekt.Wasm`), Tests |
| `firmware/` | Gerätefirmware (ESP32-S3) und transportunabhängige Protokoll-Bibliothek, siehe [firmware/README.md](firmware/README.md) |
| `docs/` | [Binärprotokoll für Monitor & Tune](docs/protocol.md) |

## Entwicklung

Die Oberfläche nutzt das Anwendungsfenster `@klaus-liebler/ui-shell` (Ribbon, Arbeitsbereiche, Statusleiste) wie
Factory-in-a-Box und sensact. Es wird per `file:`-Link aus dem Nachbarordner eingebunden, also neben diesem Repo
[npm-packages](https://github.com/klaus-liebler/npm-packages) klonen:

```
repos/
  matperfekt/
  npm-packages/      # git clone https://github.com/klaus-liebler/npm-packages
```

```bash
cd ../npm-packages/@klaus-liebler/ui-shell && npm install && cd -
cd web
npm install
npm run dev
npm test     # prüft das Protokoll gegen die C-Firmware-Implementierung (braucht cc)
```

### C#-Blöcke (Roslyn im Browser)

Voraussetzung: .NET 10 SDK und `dotnet workload install wasm-tools`.

```bash
cd web
npm run build:dotnet   # veröffentlicht dotnet/MatPerfekt.Wasm und kopiert _framework nach web/public/dotnet
npm run dev            # Tab „C#-Editor“ → Kompilieren
npm run test:e2e       # nach npm run build: echter Chromium-Test (npx playwright install chromium)
dotnet test ../dotnet/MatPerfekt.Tests
```

Ein C#-Block ist eine Klasse mit `[Block("Name")]`, die von `Block` erbt. Ports, Parameter und Zustände sind
`double`-Felder mit `[Input]`, `[Output]`, `[Param]`, `[State]`/`[Derivative]`. Die API steht in
[dotnet/MatPerfekt.Compiler/Api/BlockApi.cs](dotnet/MatPerfekt.Compiler/Api/BlockApi.cs), Beispiele im Editor.
Ohne `build:dotnet` läuft die App normal, nur das Kompilieren meldet dann, dass die Laufzeit fehlt.

WebUSB funktioniert nur in Chromium-Browsern (Chrome, Edge) und nur über `https://` oder `localhost`.

## Lizenz

MIT, siehe [LICENSE](LICENSE).
