# MatPerfekt

Web-basierte, Simulink-artige Modellierungs- und Simulationsumgebung als Single Page Application.
C# statt MATLAB als Programmiersprache (Roslyn im Browser via WebAssembly, geplant),
Monaco als Editor und Monitor & Tune echter Hardware (ESP32-S3, STM32) über WebUSB.

Online: **https://liebler.iui.hs-osnabrueck.de/matperfekt/** (Ausrollen: [deploy/liebler/README.md](deploy/liebler/README.md)).

## Aufbau

| Ordner | Inhalt |
|---|---|
| `web/` | SPA (TypeScript + Vite): Blockdiagramm-Editor, Solver, Scope, Monaco, Monitor & Tune über WebUSB |
| `deploy/liebler/` | Ausrollen als statische Seite nach liebler.iui.hs-osnabrueck.de/matperfekt/ (nginx) |
| `dotnet/` | C#-Teil: Roslyn-Blockcompiler (`MatPerfekt.Compiler`), WebAssembly-Host (`MatPerfekt.Wasm`), Tests |
| `firmware/` | Gerätefirmware (ESP32-S3) und transportunabhängige Protokoll-Bibliothek, siehe [firmware/README.md](firmware/README.md) |
| `docs/` | [Binärprotokoll für Monitor & Tune](docs/protocol.md), [Roadmap](docs/roadmap.md) |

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

### C#-Skripte (statt MATLAB-Skripten)

Im Arbeitsbereich **Skript** laufen C#-Top-Level-Anweisungen, übersetzt mit Roslyn im Browser (F5).
Die API steht in `dotnet/MatPerfekt.Compiler/Api/ScriptApi.cs`; die Gegenseite in der Web-App in `web/src/script/host.ts`.

```csharp
var m = new Model(stopTime: 10, step: 0.01);
var u = m.Add("Step", new { Zeit = 1 });
var g = m.Add("TransferFcn", new { Zaehler = new[] { 1.0 }, Nenner = new[] { 0.5, 1 } });
var s = m.Add("Scope", new { Eingaenge = 1 });
m.Chain(u, g, s);
var r = Simulate(m);
Plot(r.T, r[s][0], "Sprungantwort");
Show(m);   // im Diagramm öffnen
```

Funktionsübersicht mit MATLAB-Entsprechungen (Matrizen, Control System Toolbox): [docs/script-api.md](docs/script-api.md).

Skripte laufen in einem Web Worker mit eigener .NET-Laufzeit (`web/src/script/worker.ts`): die Seite bleibt bedienbar, „Stopp“ (Umschalt+F5) bricht ein hängendes Skript ab.

### Projektdateien

Der Projekt-Explorer links zeigt Modelle (`.mpm.json`), Skripte (`.cs`) und C#-Blöcke (`.blocks.cs`). Die Dateien liegen im
Browser-Speicher oder, in Chrome und Edge, in einem lokalen Ordner. Strg+S speichert das offene Dokument ins Projekt.

## Lizenz

MIT, siehe [LICENSE](LICENSE).
