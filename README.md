# MatPerfekt

Web-basierte, Simulink-artige Modellierungs- und Simulationsumgebung als Single Page Application.
C# statt MATLAB als Programmiersprache (Roslyn im Browser via WebAssembly),
Monaco als Editor und Monitor & Tune echter Hardware: ESP32-S3 und STM32G431 über WebUSB, Arduino Mega 2560 über Web Serial.

Ausrollen auf einen eigenen Server: [deploy/server/README.md](deploy/server/README.md) (`.\deploy\server\deploy.ps1`,
`-OhneBauen` rollt `web\dist` aus, wie es liegt).

## Startfenster

Beim Start zeigt die App ein Startfenster mit sechs Knöpfen: **RT-Labor öffnen** und **AT-Labor öffnen** (Tutorials in neuem Tab), **Lernprogramme**
(Kursübersicht), **Direkt zur Oberfläche** (Esc), **Beispielordner öffnen** (die Beispiele aus `examples/` schreibgeschützt;
Speichern kopiert sie erst in einen Arbeitsordner) und **Beispiele zum Bearbeiten** (alle Beispiele in einen Ordner deiner
Wahl kopieren, vorhandene Dateien nur nach Rückfrage überschreiben, dann den Ordner öffnen). Ohne Häkchen „Beim nächsten
Start wieder anzeigen“ merkt sich der Browser, es nicht mehr zu zeigen; wieder aufrufbar über **Ansicht ▸ Startseite**.
Nicht gezeigt wird es bei Deep-Links (geteilter Link `#/teilen…`, Rücksprung aus einem Tutorial, `?openAndShow=…`).
Ein zuletzt geöffneter Ordner wird trotzdem wieder geöffnet und liegt hinter dem Fenster. Pfeiltasten wählen, Enter öffnet.
Test: `web/test/e2e-start-window.mjs`.

## Aufbau

| Ordner | Inhalt |
|---|---|
| `web/` | SPA (TypeScript + Vite): Blockdiagramm-Editor, Scope, Monaco, Monitor & Tune über WebUSB |
| `deploy/server/` | Ausrollen als statische Seite unter `/matperfekt/` (nginx), Aufruf `.\deploy\server\deploy.ps1` |
| `dotnet/` | C#-Teil: Simulationskern für Blockdiagramme und Roslyn-Blockcompiler (`MatPerfekt.Compiler`), WebAssembly-Host (`MatPerfekt.Wasm`), Tests |
| `firmware/` | Gerätefirmware (ESP32-S3, Arduino Mega 2560, STM32G431 auf rto5s) und transportunabhängige Protokoll-Bibliothek, siehe [firmware/README.md](firmware/README.md) |
| `tools/g431-treiber/` | Treiberhelfer für Windows: WinUSB für den DFU-Bootloader des STM32G431, siehe [tools/g431-treiber/README.md](tools/g431-treiber/README.md) |
| `examples/` | Beispielmodelle und -skripte, siehe [examples/README.md](examples/README.md) |
| `docs/` | [Binärprotokoll für Monitor & Tune](docs/protocol.md), [Roadmap](docs/roadmap.md), [MATLAB-Produkte der Hochschule und ihr Stand](docs/hs-toolboxen.md), [Lernsystem und eigene Kurse](docs/lernsystem.md), [Entscheidungen](docs/entscheidungen.md); Themen siehe unten |

### Themen in `docs/`

| Thema | Datei |
|---|---|
| Skript-API mit MATLAB-Entsprechungen | [docs/script-api.md](docs/script-api.md) |
| Physikalische Modellierung (Elektrik, Mechanik, Mehrkörper 3D, Hydraulik, Antriebsstrang) | [docs/physik.md](docs/physik.md) |
| Systemidentifikation | [docs/systemidentifikation.md](docs/systemidentifikation.md) |
| Modellprädiktive Regelung (MPC) | [docs/mpc.md](docs/mpc.md) |
| Zustandsschätzung und Sensorfusion | [docs/zustandsschaetzung.md](docs/zustandsschaetzung.md) |
| Fuzzy-Regler | [docs/fuzzy.md](docs/fuzzy.md) |
| Schaltungssimulation (SPICE, wie LTspice) | [docs/schaltung.md](docs/schaltung.md) |
| LaTeX-Editor (App „LaTeX“, Vorlage AALE 2027, pdfLaTeX und BibTeX im Browser) | [docs/latex-editor.md](docs/latex-editor.md) |
| Block „Zustandsautomat“ (Stateflow-Teilmenge) | [docs/zustandsautomat.md](docs/zustandsautomat.md) |
| Block „C#-Funktion“ | [docs/csharp-funktion.md](docs/csharp-funktion.md) |
| CAN und DBC (Blöcke, CANable, CAN-Messung mit Trace und CANopen) | [docs/can.md](docs/can.md) |
| CANopen (App CANopen, EDS/DCF, SDO, virtuelle Factory Control Unit) | [docs/canopen.md](docs/canopen.md) |
| CAN-Diagnoseschicht (ISO-TP, J1939, virtuelle Steuergeräte) | [docs/can-diagnose.md](docs/can-diagnose.md) |
| OBD-2 und UDS: Fehlerspeicher, Live-Daten, Fahrzeugscan | [docs/can-obd.md](docs/can-obd.md) |
| ISOBUS: Teilnehmer, Fehler, Task Controller, Virtual Terminal | [docs/can-isobus.md](docs/can-isobus.md) |
| CAN: Sendeliste, Signale, Graphen, Buslast | [docs/can-signale.md](docs/can-signale.md) |
| CAN in C#-Skripten: senden, empfangen, CANopen, OBD-2, ISOBUS | [docs/can-skripte.md](docs/can-skripte.md) |
| USB-Leistungsmesser ALIENTEK C2 (App mit Filtern, Grenz-, Warn- und Alarmlinien, Block, Protokoll) | [docs/alientek-c2.md](docs/alientek-c2.md) |
| Nordic Power Profiler Kit II (PPK2): Strom mit 100 kS/s, Energie je Ereignis an D0…D7, Filter und Alarmlinien (HW-Test ausstehend) | [docs/ppk2.md](docs/ppk2.md) |
| Logikanalysator (Saleae-Nachbau FX2LP): 8 Kanäle bis 24 MHz, Trigger, Protokoll-Decoder, sigrok-Dateien (HW-Test im Browser ausstehend) | [docs/logikanalysator.md](docs/logikanalysator.md) |
| Oszilloskop: zwei Kanäle, Trigger, Messwerte, Messlinien, 3D-Spektrum; Hantek 6022BE über WebUSB (mit 1 kHz an CH1 geprüft, Abgleich noch offen) oder nachgebildete Signale | [docs/oszilloskop.md](docs/oszilloskop.md) |
| Factory in a Box: Sensoren und Aktuatoren der Anlage als Blöcke, über WebUSB (HW-Test ausstehend) | [docs/fiab.md](docs/fiab.md) |
| `.m`-Import (MATLAB → C#) | [docs/m-import.md](docs/m-import.md) |
| Tutorials (Regelungstechnik- und Automatisierungstechnik-Labor) und Animation | [docs/tutorial.md](docs/tutorial.md), [docs/animation.md](docs/animation.md) |
| Modelle und eigene C#-Blöcke auf dem Gerät | [docs/codeerzeugung.md](docs/codeerzeugung.md) |
| Arduino Mega 2560 (Pins, Anschlusspläne) | [docs/arduino-mega.md](docs/arduino-mega.md) |

## Entwicklung

Die Oberfläche nutzt das Anwendungsfenster `@klaus-liebler/ui-shell` (Ribbon, Statusleiste) wie
Factory-in-a-Box und sensact. Es liegt in npm-packages (`@klaus-liebler/ui-shell`) und wird per `file:`-Link aus dem Nachbarordner eingebunden, also neben diesem Repo
[npm-packages](https://github.com/klaus-liebler/npm-packages) klonen:

```
repos/
  matperfekt/
  npm-packages/      # git clone https://github.com/klaus-liebler/npm-packages
```

```bash
(cd ../npm-packages/@klaus-liebler/ui-shell && npm install)
cd web
npm install
npm run dev
npm test     # braucht vorher npm run build:dotnet (Simulationskern in C#) und cc (Firmware-Tests)
```

### Welche Tests wann

| Befehl | Dauer | Wann |
|---|---|---|
| `npm run test:quick` | wenige Sekunden | bei jeder kleinen Korrektur: Unit-Tests ohne .NET, C-Compiler und Browser. Dazu die direkt betroffenen Tests als Argument, z. B. `npm run test:quick -- test/measure.test.ts` oder ein einzelner e2e-Lauf `node test/e2e-hardware.mjs` |
| `npm test` | etwa 1 Minute | Änderungen am Simulationskern, an der Firmware oder an Skripten |
| `npm run test:full` | etwa 15 Minuten | nur auf Wunsch und vor größeren Releases: Vitest, Doku-Beispiele, .NET-Tests, Produktionsbuild, alle e2e-Läufe |
| Firmware-Tests (protocol, device-model, vm) | in `npm test` | brauchen einen C-Compiler: `MT_CC`, cc/gcc/clang oder, ohne Installation, emcc aus dem .NET-Workload wasm-tools (`web/test/host-cc.ts`) |
| `npm run test:hw` | 1 Minute | mit angeschlossenem ESP32-S3, nach Firmware-Änderungen |
| `npm run test:hw:mega` | 1 Minute | mit angeschlossenem Arduino Mega (Windows), nach Änderungen an dessen Firmware oder an Web Serial; `node test/hw-mega.mjs flash` schreibt vorher die Firmware |

### C#-Blöcke (Roslyn im Browser)

Voraussetzung: .NET 10 SDK und `dotnet workload install wasm-tools`.

```bash
cd web
npm run build:dotnet   # veröffentlicht dotnet/MatPerfekt.Wasm und kopiert _framework nach web/public/dotnet
npm run dev            # Tab „C#-Editor“ → Kompilieren
npm run test:e2e       # nach npm run build: echter Browser-Test (Playwright-Chromium, sonst Edge; PW_CHANNEL wählt fest)
dotnet test ../dotnet/MatPerfekt.Tests
```

Ein C#-Block ist eine Klasse mit `[Block("Name")]`, die von `Block` erbt. Ports, Parameter und Zustände sind
`double`-Felder mit `[Input]`, `[Output]`, `[Param]`, `[State]`/`[Derivative]`. Die API steht in
[dotnet/MatPerfekt.Compiler/Api/BlockApi.cs](dotnet/MatPerfekt.Compiler/Api/BlockApi.cs), Beispiele im Editor.
Ohne `build:dotnet` fehlt die .NET-Laufzeit: Dann lassen sich Modelle bearbeiten, aber nicht simulieren.

Auch die Standardblöcke rechnen in C#: Der Simulationskern (`dotnet/MatPerfekt.Compiler/Simulation`) läuft im Browser in einem
eigenen Web Worker (`web/src/engine/sim-core.ts`, `sim-worker.ts`), die Oberfläche bleibt dabei bedienbar. Neue Blöcke werden
in `Simulation/Library.cs` gerechnet; Ports, Parameter und Hilfetexte für den Editor stehen in `web/src/engine/library.ts`.

Eigene Blöcke laufen auch auf dem Gerät (ESP32-S3, STM32G431; nicht auf dem Arduino Mega): Beim Kompilieren entsteht zusätzlich Bytecode für die VM der Firmware. Das geht mit
Zahlen, `bool`, Feldern, `if`, `switch`, Schleifen, eigenen Methoden und `Math`, höchstens 3 Eingängen und einem Ausgang. Was nicht geht
(Texte, Arrays, neue Objekte), nennt die Meldung beim Laden aufs Gerät. Einzelheiten: [docs/codeerzeugung.md](docs/codeerzeugung.md).

WebUSB und Web Serial funktionieren nur in Chromium-Browsern (Chrome, Edge) und nur über `https://` oder `localhost`.

### C#-Skripte (statt MATLAB-Skripten)

In einem **Skript** laufen C#-Top-Level-Anweisungen, übersetzt mit Roslyn im Browser (F5).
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

Nach einem Lauf zeigt das Panel unter dem Editor alle Variablen mit Typ, Größe und Wert; Doppelklick öffnet die Details.

Skripte laufen in einem Web Worker mit eigener .NET-Laufzeit (`web/src/script/worker.ts`): die Seite bleibt bedienbar, „Stopp“ (Umschalt+F5) bricht ein hängendes Skript ab.

### Projektdateien

Zuerst wird ein Ordner auf dem eigenen Rechner geöffnet (Chrome, Edge). Darin liegen Modelle (`.mpm.json`), Skripte (`.cs`) und
C#-Blöcke (`.blocks.cs`); der Projekt-Explorer links zeigt sie. Auch neue Dateien und Beispiele entstehen dort. Browser ohne
Zugriff auf lokale Ordner (Firefox, Safari) arbeiten in **Arbeitsordnern im Browser-Speicher** (Origin Private File System);
erkannt wird das am fehlenden `showDirectoryPicker`, nicht am Browsernamen:

- **Ordner öffnen** zeigt die Arbeitsordner (öffnen, löschen), legt einen neuen an oder **importiert einen Ordner vom
  Rechner** (Ordnerauswahl, nur lesend: die Dateien werden in einen gleichnamigen Arbeitsordner kopiert).
- **Beispiele zum Bearbeiten** (Startfenster) kopiert alle Beispiele in den Arbeitsordner „Beispiele“.
- Im Projekt-Explorer: Dateien vom Rechner hinzufügen (Knopf oder Drag & Drop auf die Liste), eine Datei herunterladen (⤓),
  den ganzen Ordner als **ZIP** herunterladen. Bei vorhandenen Dateien fragt der Import: behalten oder überschreiben.
  Import, Download und ZIP gibt es auch in Chrome und Edge.
- Die Dateien liegen nur in diesem Browser; ein Hinweis im Explorer erinnert an die ZIP-Sicherung, und die App bittet den
  Browser, den Speicher dauerhaft zu behalten (`navigator.storage.persist`). Ein früherer Ordner „projekt“ im
  Browser-Speicher wird einmalig zum Arbeitsordner „Projekt“.
- Hardware (WebUSB, Web Serial, Firmware flashen) geht nur in Chrome und Edge; in Firefox zeigen die Knöpfe im Reiter
  „Hardware“ einen Hinweis statt eines Fehlers. Modelle, Skripte, Simulation und Diagramme laufen auch in Firefox.

Tests: `web/test/browser-folders.test.ts` (OPFS im Speicher, ZIP), `web/test/e2e-firefox-folders.mjs` (Chromium ohne
`showDirectoryPicker`, WebUSB und Web Serial).

Geöffnete Dateien sind Tabs, je mit eigenem Rückgängig-Verlauf. Die Menüs richten sich nach der sichtbaren Datei. `*` heißt
ungespeichert, Strg+S speichert. Nach dem Neuladen sind die Tabs wieder da, sobald der Ordner wieder freigegeben ist.

### Modelle

- **Leitungen** suchen sich rechtwinklig ihren Weg. Anklicken markiert, Ziehen verschiebt ein Stück, „…“ an der Leitung ändert den Signalnamen.
- **Block in eine Leitung einfügen:** einen unverbundenen Block (aus der Bibliothek oder im Diagramm) auf eine Leitung ziehen.
- **Offene Eingänge** (außer am Scope) sind orange markiert und rechnen mit 0; die Simulation meldet sie als Warnung.
- **Eigenschaften:** Ein Klick auf einen Block dockt rechts das Eigenschaftenfenster an; die Zeichenfläche wird schmaler und
  verschiebt sich, falls der Block sonst verdeckt wäre. Es öffnet erst, wenn kein zweiter Klick folgt, ein Doppelklick trifft also
  immer den Block. Breite am linken Rand ziehen (wird gemerkt), Doppelklick dort: Standardbreite. Test: `e2e-model`.
- **Blöcke umbenennen:** Doppelklick auf die Beschriftung unter dem Block, oder Feld „Name“ in den Eigenschaften.
- **Menü Simulation:** Stoppzeit, Schrittweite, Solver und schrittweises Simulieren. Neben Runge-Kutta, Heun und Euler mit fester Schrittweite gibt es ode45 (Dormand-Prince) mit variabler Schrittweite, einstellbarer Toleranz und größter Schrittweite („Max. Schritt“); die Schrittweite ist dann das Raster der Ausgaben. Stoppzeit `inf` (auch `Inf` oder `∞`) lässt einen Lauf in Echtzeit, auf dem Gerät oder beim Aufzeichnen weiterlaufen, bis Stopp gedrückt wird; erhalten bleiben die letzten Sekunden laut Feld „Speicher“ (Ringpuffer, Vorgabe 60 s). **Aufzeichnen** mit Stoppzeit inf misst im Speicher des Geräts als Ringpuffer weiter, bis Stopp; danach rechnet das Modell mit den neuesten Werten (der älteste gilt als t = 0). Mit fester Stoppzeit beendet Stopp das Aufzeichnen vorzeitig.
- **Einzelschritt und Haltepunkte:** „Schritt vor/zurück“ zeigt an jedem Ausgang den Wert des Schritts. Rechtsklick auf eine Leitung ▸ „Haltepunkt …“ setzt eine Bedingung wie `> 0,5` oder `<= -1` (roter Punkt am Ausgang, wird mit dem Modell gespeichert). „Bis Haltepunkt“ rechnet weiter, bis eine Bedingung wahr wird (vorher falsch, jetzt wahr), und zeigt diesen Schritt; die Meldungen nennen Signal und Zeit.
- **Vektorsignale:** Mux fasst Signale zu einem Vektor zusammen, Demux teilt ihn wieder auf. Alle anderen Blöcke rechnen elementweise (ein Skalar am zweiten Eingang gilt für alle Elemente), ein Scope zeigt jedes Element als eigenen Kanal. Breite Leitungen sind dicker gezeichnet und tragen ihre Breite. Anzeigen, To Workspace und Hardware-Blöcke nehmen nur Skalare; auf dem Gerät laufen Vektoren noch nicht. Beispiel: `examples/modelle/vektorsignale`.
- **Scopes:** Ein Doppelklick öffnet das Anzeigefenster mit Achsen und Messlinien. „Abdocken“ macht daraus ein eigenes Browserfenster. Offene Fenster merkt sich das Modell.
- **Daten-Inspektor** (Reiter unten neben dem Command Window, Vorbild Simulink Data Inspector): Jeder Modelllauf landet mit allen
  Scope- und To-Workspace-Signalen und seinen Blockparametern in einer Liste (die letzten 20). Die Liste zeigt, was sich gegenüber
  dem vorigen Lauf geändert hat („Verstärkung.K 2 → 4“). Läufe überlagern oder zwei vergleichen: Differenz mit absoluter und
  relativer Toleranz, Ergebnis mit der größten Abweichung. „CSV“ exportiert die markierten Läufe. Läufe desselben Modells im
  Abstand unter 1 s (Parameter am Slider) gelten als einer.
- **Blockparameter** sind Zahlen, Vektoren oder Ausdrücke mit Variablen aus dem Workspace: `2*c1`, `[1 2*w0 w0^2]`. Fehlt eine Variable, ist der Block rot umrandet.
- **To Workspace** legt ein Signal als Variable ab (`h.T`, `h.Y`), **From Workspace** speist eine Zeitreihe oder eine Matrix `[t y]` ein.
- **Submodelle:** Block „Submodell“, innen Submodelleingang und -ausgang. Doppelklick öffnet, „▲ Nach außen“ führt zurück.
- **Signalverlauf** (Bibliothek ▸ Quellen, Vorbild Simulink Signal Editor): Sollwertprofile aus Punkten, im
  Eigenschaftenfenster mit der Maus gezeichnet (Klick setzt, Ziehen verschiebt, Doppelklick löscht), linear oder als Treppe,
  danach halten, wiederholen oder 0. Läuft auch auf dem Gerät.
- **Apps** (Ribbon-Reiter „Apps“, wie in MATLAB): PID Tuner und SISO-Tool fragen nach der Strecke (Tf/Ss-Variable im
  Workspace oder Reglerblock des offenen Modells) und starten `PidTuner(…)`/`SisoTool(…)` im Versuchsbereich;
  „System-Analysator“ vergleicht Systeme aus dem Workspace (Linear System Analyzer); „Systemidentifikation“ schätzt
  Modelle aus Messdaten ([docs/systemidentifikation.md](docs/systemidentifikation.md)); „MPC Designer“ stellt einen
  modellprädiktiven Regler ein ([docs/mpc.md](docs/mpc.md)); „Kennlinie erstellen“ misst eine statische Kennlinie am Gerät
  ([docs/kennlinie.md](docs/kennlinie.md)); „Signal Editor“ wählt oder fügt einen Block „Signalverlauf“ ein.
  „Lernen“ bündelt Kurse, Lernpanel, Fortschritt, das „Regelungstechnik-Labor“ und das „Automatisierungstechnik-Labor“ (öffnen das Tutorial in einem neuen
  Tab); „LaTeX“ bearbeitet Paper ([docs/latex-editor.md](docs/latex-editor.md)); „.m-Import“ steht unter
  Start ▸ Importieren. Neue Apps sind ein Eintrag in `web/src/workspaces/apps.ts`. Aufteilung aller Reiter:
  [docs/ribbon-vorschlag.md](docs/ribbon-vorschlag.md).
- **.m-Import** (MATLAB → C#, [docs/m-import.md](docs/m-import.md)): Knopf im Projekt-Explorer, Drag & Drop von `.m`-Dateien
  auf die Dateiliste oder Start ▸ Importieren ▸ .m-Import. Je Datei entsteht `<name>.cs`; unsichere Stellen als `#warning` (Compilerwarnung),
  nicht übersetzbare als `#error` mit dem MATLAB-Text als Kommentar (das Skript kompiliert dann absichtlich nicht).
- **Tutorial → MatPerfekt**: „Workspace konservieren und zurück zu MatPerfekt“ im Tutorial übernimmt Skript und
  Variablen des Versuchs ([docs/tutorial.md](docs/tutorial.md)).
- **Physikalische Modellierung** (Simscape-artig): Netze aus Bauteilen für Elektrik, Mechanik, Mehrkörper 3D, Hydraulik
  und Antriebsstrang, siehe [docs/physik.md](docs/physik.md). Beispiele: `motor-drehzahl-physik`, `doppelpendel-3d`,
  `hydraulik-hubwerk`, `traktor-anfahren`.
- **Zustandsautomat** (Logik, Stateflow-Teilmenge, [docs/zustandsautomat.md](docs/zustandsautomat.md)), **Fuzzy-Regler**
  ([docs/fuzzy.md](docs/fuzzy.md)), **C#-Funktion** (Code direkt im Block wie MATLAB Function,
  [docs/csharp-funktion.md](docs/csharp-funktion.md)), **MPC-Regler** ([docs/mpc.md](docs/mpc.md)), **Kalman-Filter** und
  **Beobachter** ([docs/zustandsschaetzung.md](docs/zustandsschaetzung.md)), **Online-Identifikation (RLS)**
  ([docs/systemidentifikation.md](docs/systemidentifikation.md)).
- **Platz für große Modelle**: Dateiliste und Blockbibliothek lassen sich mit ◂ im Kopf, im Ribbon (Start ▸ Datei:
  „Dateiliste“, Modellieren: „Bibliothek“) oder mit **Strg+B** bzw. **Strg+Umschalt+B** ausblenden; eine schmale Leiste am Rand blendet sie
  wieder ein. Der Zustand bleibt gemerkt.
- **Grafik** (Bibliothek ▸ Grafik): Text, Linie und Rechteck zum Beschriften; Zoom mit Strg+Plus/Minus/0, Raster im Menü Simulation.
  Ein Rechteck mit **Titel** wird zum farbigen **Bereich** hinter den Blöcken: Im Eigenschaftenfenster setzen die Knöpfe
  „Eingabe“ (grün), „Regler“ (blau), „Regelstrecke“ (orange) und „Ausgabe“ (lila) Titel und Farben, der Titel lässt sich frei ändern.
  Verschieben, Größe, Mehrfachauswahl und Rückgängig wie bei jeder Grafik. Beispiele: `schwebekoerper-mega`, `praktikum-dfrs-strecke`.
- **Kennlinie** (Unstetigkeiten): Stützpunkte als Tabelle, Einfügen aus Excel mit Strg+V, CSV-Import und -Export (Trennzeichen `;`, `,` oder Tab,
  Dezimalkomma geht). Interpolation linear, Stufe oder Spline, außerhalb halten oder linear verlängern.
- **PTn (T_E, T_B)** (Kontinuierlich): Strecke aus Ersatztotzeit T_E und Ausgleichszeit T_B der Wendetangente. Nach Strejc werden daraus n gleiche
  PT1-Glieder mit der Zeitkonstante T und eine Rest-Totzeit T_t, sodass T_E und T_B genau stimmen; die Eigenschaften zeigen n, T und T_t.
  Wahlweise n und T direkt. Genauer als die Küpfmüller-Näherung (Totzeit + PT1), siehe Beispiel `schwebekoerper`.
- **Strecken wie in BORIS:** PT1T2 (zwei Zeitkonstanten) und PT2 mit Dämpfung D und Kennkreisfrequenz ω0, ohne Umweg über die Übertragungsfunktion.
- **Schaltglieder:** Relais (Zweipunktglied mit Hysterese), Dreipunktglied mit Hysterese (Ausgang −Wert, 0, +Wert), Vorlast y = u + c·sign(u).
- **Stellglieder:** Typ I folgt dem Eingang mit begrenzter Geschwindigkeit (Max − Min)/Stellzeit, Typ II ist ein Stellmotor: Eingang −1 … +1
  (z. B. vom Dreipunktglied) fährt mit konstanter Geschwindigkeit bis zum Anschlag. **Vergleichsglied** w − x mit festen Vorzeichen.
- **Weitere BORIS-Blöcke** (nur Simulation, nicht auf dem Gerät): Lead-/Lag-Glied K·(1 + T1·s)/(1 + T2·s), Allpass 1. und 2. Ordnung,
  PT1 asymmetrisch (T_auf, T_ab, z. B. Heizen und Abkühlen), **Industrie-PID-Regler** wie ein Kompaktregler (Sollwert als Parameter,
  Hand/Automatik stoßfrei, Anti-Windup, D-Anteil am Istwert, Wirkungssinn); in der Logik RS-, D- und JK-Flip-Flop (Ausgänge Q, Q̄),
  Monoflop, Zähler und Wahrheitstabelle; gesteuertes Abtast-/Halteglied, Statistik (Mittelwert, Effektivwert, σ, σ²) und Extremwert
  (Maximum, Minimum, Spitze-Spitze), beide rücksetzbar. Eine Fahrkurve ist der Block „Signalverlauf“.
- **SPS-Bausteine nach IEC 61131-3** (Logik, nur Simulation): Zeitglieder TON, TOF und TP (Eingang IN, Ausgänge Q und ET, Zeit PT in s),
  Flankenerkennung (R_TRIG, F_TRIG oder beide, genau einen Grundschritt lang 1) und Zähler CTU, CTD, CTUD (Vorgabe PV, Zählerstand CV).
  Ein Grundschritt entspricht einem SPS-Zyklus. Im Skript: `var t = m.Add("TON", new { PT = 3 });`, Q ist `t.Out(0)`, ET ist `t.Out(1)`.
- **Anzeigen** (Senken): Anzeige (Zahl mit Einheit), Bargraph und Lampe (LED). Sie zeigen den Endwert, beim schrittweisen Simulieren den
  Wert des Schritts und in Echtzeit oder auf dem Gerät laufend den aktuellen Wert.
- **Trigger Start / Trigger Stop** (Senken): reagieren auf eine Flanke am Eingang (steigend, fallend oder beide; Schwelle und Hysterese wie beim Schmitt-Trigger). Trigger Start lässt den Lauf „scharf“ warten und behält nur den Vorlauf vor der Flanke, Trigger Stop beendet den Lauf nach dem Nachlauf. Das geht offline (dann auch mit Stoppzeit inf), in Echtzeit, beim Aufzeichnen und mit dem Modell auf dem Gerät.
- **FFT (Spektrum)** (Senken): Doppelklick zeigt das Amplitudenspektrum des Eingangs (einseitig, auf die Sinusamplitude normiert), wahlweise
  mit Hann-Fenster, in dB und erst ab einer Startzeit. Läuft auch in Echtzeit und mit dem Gerät mit.
- **Integrator (begrenzt)** hält an Min und Max an, z. B. für einen Füllstand zwischen leer und voll.
- **Variable Value** (Quellen): Slider und Eingabefeld im Block, auf Wunsch mit Tasten für Auf und Ab. Wirkt sofort, auch in Echtzeit.
- **Hardware-Blöcke:** digitaler Ein- und Ausgang, analoger Eingang (0 bis 4095), PWM-Ausgang (0 bis 4095, Frequenz einstellbar), „On Board RGB LED“ (WS2812 auf der Platine, GPIO 48 oder 38 beim ESP32-S3 DevKit, beim Einschalten blitzt sie rot an 48 bzw. grün an 38, „LED testen“ prüft den Pin; Eingänge R, G, B je 0 bis 255, Farbfolge GRB/RGB und größte Helligkeit einstellbar, ohne Board zeigt der Block die Farbe), Modellbau-Servo (Winkel 0 bis 180° → Pulsbreite 1,0 bis 2,0 ms, einstellbar 0,4 bis 2,6 ms, 50 Hz), Inkrementalgeber (nur ESP32-S3),
  „Drehzahl (Pulszähler)“ (nur Arduino Mega), „CAN empfangen“ und „CAN senden“ (im Browser, mit CANable-Adapter, [docs/can.md](docs/can.md)), „CANopen PDO empfangen/senden“ und „CANopen SDO lesen“ ([docs/canopen.md](docs/canopen.md)), „OBD-PID lesen“ ([docs/can-obd.md](docs/can-obd.md)), „USB-Leistungsmesser“ (ALIENTEK C2 am Rechner, [docs/alientek-c2.md](docs/alientek-c2.md)).
- **Boards:** ESP32-S3 (WebUSB, Modelle auch auf dem Gerät), STM32G431 auf HSOS_MiniG431 und WeAct G431 Core (WebUSB,
  Modelle auch auf dem Gerät) und Arduino Mega 2560 (Web Serial, Ein- und Ausgänge für Echtzeit, Aufzeichnen). Das Board
  steht im Reiter „Hardware“ unter „Zielhardware“; ein verbundenes Gerät meldet seins selbst. Firmware für
  alle flasht die App (Hardware ▸ Firmware installieren; STM32G431 per WebDFU, unter Windows einmal WinUSB für den
  Bootloader, [firmware/README.md](firmware/README.md)). Anschlussplan Schwebekörper: [docs/arduino-mega.md](docs/arduino-mega.md).
  Passt ein Pin oder eine Frequenz nicht zum Gerät, ist der Block rot umrandet. Der ESP32-S3 kann vier verschiedene PWM-Frequenzen gleichzeitig.
- **Factory in a Box:** 36 Blöcke für die einzelnen Sensoren und Aktuatoren der Anlage (Ventile, Förderband, Stepper, Roboter, Umrichter, Waage …), über WebUSB auf dem Registermodell der FCU: [docs/fiab.md](docs/fiab.md).
- **Jeder Ausgang nur einmal:** Ein zweiter Block für denselben Pin (digitaler Ausgang, PWM, Servo, RGB-LED, auch in Submodellen) oder denselben Aktuator der Factory in a Box wird beim Einfügen, Duplizieren und Ändern des Pins abgelehnt: „Modell enthält bereits eine Instanz dieses Ausgangs!“, gegebenenfalls mit dem Submodell. Für einen zweiten Ausgang also erst den Pin des ersten einstellen. Ein geöffnetes Modell mit doppeltem Ausgang wird gemeldet und bleibt zum Reparieren offen.
- **Echtzeit** (Reiter „Hardware“) rechnet das Modell im Takt der Uhr und verbindet die Hardware-Blöcke mit dem Gerät.
  Der Regler läuft im Browser, alle 10 ms oder seltener: nur für langsame Strecken. Beim Stopp gehen die Ausgänge aus,
  ebenso 0,5 s nach einem Absturz oder abgezogenem Kabel. Wird MatPerfekt unsichtbar, endet der Lauf.
- **Aufzeichnen** (Reiter „Hardware“) ist für hohe Abtastraten: Das Gerät misst die analogen Eingänge in seinen Speicher, danach rechnet das Modell
  mit diesen Werten. Die Schrittweite bestimmt die Abtastrate (ESP32-S3 bis 83 kHz, höchstens 100000 Werte; STM32G431 bis
  1 kHz, 6000 Werte; Arduino Mega bis 1 kHz, 1500 Werte). Ausgänge sind dabei aus.
- Ohne Gerät liefern die Eingänge ihren Testwert, und die Ausgänge werden nur aufgezeichnet.

### Command Window und Skripte

Unten im Command Window laufen einzelne C#-Befehle. Sie teilen sich die Variablen mit den Skripten. Im Menü **Skript** gibt es
Abschnitte (`//%%`), Run and Time (Zeit je Zeile), Live-Skripte (Kommentare als Text mit Formeln, Ausgaben und Diagramme je Abschnitt) und Publish (HTML-Bericht nach `html/`, Drucken/PDF). Einzelheiten: [docs/script-api.md](docs/script-api.md).
Beispiele zum Ausprobieren liegen in [examples](examples/README.md).

### Hardware

Der Reiter **Hardware** ist immer da. Ohne Modell verbindet **WebUSB verbinden** (ESP32-S3, STM32G431 mit aufgespielter MatPerfekt-Firmware) bzw. **USB CDC verbinden** (Arduino Mega mit Arduino-Bootloader, Web Serial), mit offenem Modell **Verbinden** das Board unter „Zielhardware“; das offene Modell bleibt vorn, die Statusleiste zeigt das Gerät. **Hardware ▸ Gerätemonitor** (oder ein Klick auf die Verbindung in der Statusleiste) öffnet Monitor & Tune als eigenen Tab „Gerät“, dann zeigt der Reiter Hardware auch die Gruppe CAN; nur solange er zu sehen ist, streamt das Gerät seine Signale. Ohne geladenes Modell rechnet die Firmware nichts (das frühere PI-Demo ist entfallen). Beim ESP32-S3 gehört das Kabel an die native USB-Buchse des Boards („USB“/„OTG“), nicht an „COM“/„UART“.

Im Tab „Gerät“ zeigt der **IO-Monitor** ohne Modell einzelne Pins (analog ein, digital ein, digital aus, PWM) als Verlauf und schaltet Ausgänge ([docs/protocol.md](docs/protocol.md#io-monitor-im-tab-gerät)). Dort verbindet die Gruppe **CAN** einen CANable-Adapter; Trace, Senden und Mitschnitt stehen in der App **CAN-Analyse** ([docs/can.md](docs/can.md)).

Der **BOOT-Taster** des ESP32-S3 (GPIO 0) geht als digitaler Eingang (Pull-up immer an, gedrückt = 0); mit „Invertiert: ja (low-aktiv)“ liefert er gedrückt 1, z. B. für **Trigger Start** mit steigender Flanke.

## Lizenz

[EUPL-1.2](LICENSE) (European Union Public Licence 1.2, seit 7.12.2026; vorher MIT). Die EUPL gilt in allen Amtssprachen
der EU gleichermaßen; die amtliche deutsche Fassung liegt als [LICENSE.de.txt](LICENSE.de.txt) bei (Quelle: Europäische
Kommission, https://interoperable-europe.ec.europa.eu/collection/eupl/eupl-text-eupl-12), gleichermaßen verbindlich.
Mitgelieferte Bibliotheken und ihre Lizenzen (alle mit der EUPL verträglich): [THIRD-PARTY.md](THIRD-PARTY.md).
