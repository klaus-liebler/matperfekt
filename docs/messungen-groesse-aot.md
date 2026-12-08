# Größe, Ladezeit, Cache und AOT – Messung vom 6.12.2026

Stand: Commit e5497eb, Release-Build (`npm run build:dotnet && npm run build`). Gemessen auf dem Entwicklungsrechner mit Edge/Chromium (Playwright) gegen `vite preview`. Die Dateigrößen stammen aus `web/dist`. Die gzip-Spalte zeigt, was nginx heute ausliefert (`gzip_static` bzw. `gzip on`). Die brotli-Spalte zeigt, was mit vorkomprimierten `.br`-Dateien ginge.

„Heute“ meint in den Abschnitten 1 bis 4 den Stand vor dem Umbau am 6.12.2026. Was danach umgesetzt wurde, steht ab „Nachher“. Die Zahlen sind ein Protokoll dieses Tages und werden nicht nachgeführt; ein späterer Stand der Größen steht am Ende.

## 1. Was beim ersten Öffnen geladen wird

Die Webseite lädt zuerst Vite-Bundle, Monaco und die Oberfläche. Sobald ein Projekt geöffnet wird, startet die .NET-Laufzeit mit allen Assemblies, auch wenn noch kein Skript übersetzt wird.

| Teil | Dateien | roh | gzip (heute) | brotli |
|---|---:|---:|---:|---:|
| Web-App gesamt (`index-*.js`, CSS, Schrift, Worker) | 7 | 4,4 MB | 1,2 MB | 0,9 MB |
| davon Monaco (Schätzung aus Modulgrößen vor dem Minifizieren: 5,7 MB von 6,1 MB) | – | ≈ 3,3 MB | ≈ 0,85 MB | ≈ 0,7 MB |
| davon eigener Code (src/, ui-shell, lit) | – | ≈ 0,4 MB | ≈ 0,1 MB | ≈ 0,1 MB |
| .NET-Laufzeit (`dotnet.js`, `dotnet.native.wasm`, `dotnet.runtime.js`) | 4 | 3,3 MB | 1,3 MB | 1,0 MB |
| BCL (172 × `System.*`, ungetrimmt) | 172 | 19,3 MB | 7,4 MB | 5,7 MB |
| Roslyn (`Microsoft.CodeAnalysis*`) | 2 | 9,4 MB | 3,4 MB | 2,6 MB |
| Referenz-Assemblies für Roslyn (`Basic.Reference.Assemblies.Net100`) | 1 | 6,0 MB | 2,1 MB | 1,1 MB |
| MatPerfekt (Compiler, Skript-API, Simulationskern, Math.NET eingebettet) | 2 | 2,0 MB | 0,7 MB | 0,6 MB |
| **Summe** | **188** | **≈ 44 MB** | **≈ 16 MB** | **≈ 12 MB** |

Bei 50 Mbit/s (6,25 MB/s) sind das rechnerisch etwa 2,6 s mit gzip und 1,9 s mit brotli, dazu kommt der Start der Laufzeit.

Auf localhost, also ohne Netzbremse, gemessen:

| Schritt | Zeit |
|---|---:|
| Startseite bereit (networkidle) | 0,7 s |
| Projekt öffnen bis zur ersten Simulation (PID-Regelkreis, .NET startet in Haupt-Thread und Worker) | 0,9 s |
| erstes Skript (`01-matrizen.cs`): übersetzen / ausführen | 434 ms / 119 ms |
| `03-regelungstechnik.cs` (Control Toolbox), zweiter Lauf: übersetzen / ausführen | 254 ms / 123 ms |

**Auffällig:** Die .NET-Laufzeit startet zweimal, einmal im Haupt-Thread (Roslyn, Skripte) und einmal im Simulations-Worker. Die Dateien kommen beim zweiten Mal aus dem HTTP-Cache. Arbeitsspeicher und Startzeit fallen aber doppelt an, und der Worker lädt Roslyn und die Referenz-Assemblies mit, obwohl er sie nie braucht.

## 2. Geschwindigkeit: Interpreter (heute) und AOT

Interpreter, `test/e2e-simcore.mjs`, jeweils der beste von drei Läufen:

| Modell | Schritte | Gesamt | davon im Worker | längste Bildpause |
|---|---:|---:|---:|---:|
| pid-regelkreis | 200 001 | 3,3 s | 3,3 s | 31 ms |
| schwebekoerper | 200 001 | 11,7 s | 11,6 s | 41 ms |
| eigener-csharp-block | 20 001 | 3,9 s | 3,9 s | 18 ms |

**AOT konnte ich nicht messen.** Auf dem Rechner ist das .NET SDK 11.0.100 mit der Workload `wasm-tools` für net11 installiert. Das Projekt zielt auf net10.0 und braucht dafür `wasm-tools-net10`. Deren Installation (`dotnet workload install wasm-tools-net10`, Download von Microsoft, einige hundert MB, Administratorrechte) wurde in meiner Sitzung nicht freigegeben. Der Build meldet deshalb heute „Publishing without optimizations“. Das heißt, auch die Interpreter-Variante läuft ohne die Optimierungen, die wasm-tools mitbringt, etwa das Verkleinern von `dotnet.native.wasm`.

Erwartung ohne Messung, aus der Erfahrung mit Mono-WASM, bitte am echten Build prüfen:
- Rechenintensive Schleifen wie im Simulationskern werden mit AOT typischerweise um ein Vielfaches schneller, grob 3- bis 10-mal.
- Jede AOT-übersetzte Assembly wird als nativer Code mehrfach so groß wie ihre IL. Roslyn mit AOT würde den Download sprengen (Roslyn allein 9,4 MB IL). Sinnvoll wäre AOT nur für Simulationskern und Math.NET, Roslyn bliebe im Interpreter. Ob und wie sich das je Assembly auswählen lässt, muss am konkreten SDK geprüft werden.
- Weil der Simulationskern ohnehin im Worker läuft, ließe sich auch eine eigene, kleine Worker-Laufzeit (ohne Roslyn, mit AOT) neben der Haupt-Laufzeit (Interpreter, mit Roslyn) bauen.
- Wichtig für Klaus' Frage: AOT ist **nur auf dem Entwicklungsrechner** nötig, der baut. Wer MatPerfekt im Browser nutzt, installiert nichts. Die Nutzer laden nur andere, eventuell größere Dateien.

## 3. Cache heute

- nginx (damals `deploy/liebler/server.sh`, heute `deploy/server/server.sh`) setzt `Cache-Control: no-cache`. Der Browser behält die Dateien, fragt aber bei jedem Laden per ETag nach. Unveränderte Dateien kommen als 304 ohne Inhalt.
- Beim zweiten Laden fallen also etwa 190 bedingte Anfragen an, fast ohne Daten. Mit HTTP/2 geht das in Bruchteilen einer Sekunde, mit hoher Latenz (Mobilfunk) merklich länger. Dafür ist nach dem Ausrollen alles sofort aktuell.
- Die .NET-Dateien haben feste Namen (`WasmFingerprintAssets=false`, damit `dotnet.js` direkt geladen werden kann). Lange `max-age` ist deshalb heute nicht sicher.
- Die Vite-Dateien unter `assets/` haben schon einen Hash im Namen und könnten sofort `immutable` bekommen.
- Es gibt keinen Service Worker, also auch keinen Offline-Betrieb.
- `.br`-Dateien werden nicht ausgeliefert. Mit `brotli_static` (nginx-Modul) wären es etwa 4 MB weniger beim ersten Laden.

## 4. Was sich zur Laufzeit nachladen ließe

| Teil | heute | nachladen wann | spart beim ersten Bild (gzip) |
|---|---|---|---:|
| Monaco | im Haupt-Bundle | erst wenn ein Code-Editor aufgeht (`import()`) | ≈ 0,85 MB |
| .NET insgesamt | beim Öffnen eines Projekts | erst bei der ersten Simulation oder dem ersten Skript | ≈ 15 MB |
| Roslyn + Referenz-Assemblies | immer, auch im Worker | erst beim ersten Übersetzen; im Worker nie | ≈ 5,5 MB |
| BCL | alle 172 Assemblies | Trimmen (vorsichtig, Skripte rufen beliebige BCL-APIs) oder bedarfsweise laden | mehrere MB |
| Math.NET | in MatPerfekt.Compiler eingebettet, immer | getrennte Assembly, nachgeladen bei Control/LinAlg | ≈ 0,5 MB |
| Lernpfad, Hardware (WebUSB) | im Haupt-Bundle | per `import()` beim Öffnen | < 0,1 MB |

.NET kann Assemblies nachladen: Blazor bietet „lazy loading“ für Assemblies, und die Laufzeit-API in `dotnet.js` hat dafür eine Funktion. Ob das mit dem reinen WebAssembly-SDK (`Microsoft.NET.Sdk.WebAssembly`, ohne Blazor) in .NET 10 so nutzbar ist, muss ich vor einem Umbau prüfen.

## Empfehlung (Reihenfolge nach Nutzen und Risiko)

1. **Cache:** Fingerprints einschalten oder einen eigenen Versionsordner je Ausrollen verwenden (`dotnet/<hash>/_framework`). Dann `Cache-Control: public, max-age=31536000, immutable` für alles außer `index.html`, die bleibt `no-cache`. Ein zweiter Besuch kostet dann eine Anfrage statt 190.
2. **brotli:** `.br`-Dateien mit ausliefern (`brotli_static on`, falls das Modul da ist). Das spart etwa 25 %.
3. **Worker schlank machen:** Der Simulations-Worker braucht Roslyn und die Referenz-Assemblies nicht. Am einfachsten ist eine zweite Boot-Konfiguration ohne sie, oder Roslyn wird erst beim ersten `Compile` nachgeladen.
4. **Monaco und .NET später laden:** Die Startseite und der Modelleditor ohne C# kämen mit etwa 0,3 MB aus.
5. **Service Worker:** Er speichert die Dateien und macht MatPerfekt offline nutzbar. Das passt zu Punkt 1 und ist erst mit festen Versionen sinnvoll.
6. **AOT:** erst messen, wenn `wasm-tools-net10` installiert ist oder das Projekt auf net11 umgestellt wird. Dann nur für den Simulationskern im Worker, nicht für Roslyn.

## Nachher: Punkte 1 bis 5 umgesetzt (6.12.2026)

Gleiche Messung (`vite preview`, Edge/Chromium), Größen mit brotli wie von nginx ausgeliefert:

| | vorher | nachher |
|---|---:|---:|
| Startseite | 7 Dateien, 0,9 MB (Monaco im Haupt-Bundle) | 3 Dateien, 0,11 MB |
| Haupt-Bundle `index-*.js` | 3,7 MB roh | 0,39 MB roh (Monaco eigener Chunk, 3,3 MB, erst beim ersten Code-Editor) |
| .NET beim Öffnen eines Projekts | immer, zweimal gestartet (Haupt-Thread und Worker) | erst bei der ersten Simulation, einmal je Worker |
| Simulations-Worker | mit Roslyn und Referenz-Assemblies | ohne (≈ 7 MB statt ≈ 11 MB), Roslyn nur für eigene C#-Blöcke |
| zweites Laden | ≈ 190 bedingte Anfragen (304) | 0 Anfragen (Service Worker), nur der Browser fragt nach `sw.js` |
| offline | nein | ja, nach dem ersten Besuch (Service Worker legt im Hintergrund ≈ 12 MB ab) |

Während etwas nachgeladen wird, zeigt eine modale Anzeige, was gerade kommt („C#-Laufzeit wird geladen …“, mit Zahl der
Dateien), bei Fehlern mit „Erneut versuchen“. Laden im Hintergrund (Code-Analyse, To Workspace) sperrt die Oberfläche nicht.

## AOT gemessen (6.12.2026, Laptop am Netzteil, BatteryStatus=2)

Nachdem `wasm-tools-net10` installiert war, habe ich in einem eigenen Arbeitsordner (git worktree, eigene Ausgabeordner)
vier Varianten gebaut. Der normale Build und das Deployment sind unverändert. Alle Geschwindigkeiten im Browser (Edge,
`vite preview`), jeweils der beste von drei Läufen. Die Werte in Abschnitt 2 entstanden im Akkubetrieb und sind
deshalb nicht direkt vergleichbar.

Wie gebaut wurde:
- Mono-AOT (`RunAOTCompilation=true`) verlangt `PublishTrimmed=true`. Mit Trimmen fehlen aber Teile der BCL, die Math.NET
  braucht. Math.NET wird zur Laufzeit per `Assembly.Load(byte[])` geladen, das sieht der Trimmer nicht. Mit Trimmen laufen
  deshalb keine Skripte. Abhilfe: `TrimMode=copy` für alle Assemblies, also AOT ohne wirkliches Trimmen.
- Selektives AOT geht über die Item-Gruppe `_AOT_InternalForceInterpretAssemblies` (intern, nicht dokumentiert).
  - „Kern“: nur MatPerfekt.Compiler, MatPerfekt.Wasm, CoreLib, Linq, Collections, Runtime, Memory und Text.Json.
  - „ohne Roslyn“: alles außer Roslyn und den Referenz-Assemblies.
  - „voll“: alles.

### Größe (brotli, wie nginx ausliefert) und Bauzeit

| Variante | Bauzeit | .NET gesamt | davon `dotnet.native.wasm` | Skripte/C#-Blöcke |
|---|---:|---:|---:|---|
| Interpreter (heute) | 44 s | 12,4 MB | 0,9 MB | laufen |
| AOT Kern, getrimmt | 114 s | 9,2 MB | 2,2 MB | defekt (Trimmen) |
| AOT ohne Roslyn, getrimmt | 183 s | 10,1 MB | 3,3 MB | defekt (Trimmen) |
| AOT voll, getrimmt | 393 s | 14,9 MB | 8,9 MB | defekt (Trimmen) |
| AOT Kern, ungetrimmt | 242 s | 16,2 MB | 5,1 MB (27,7 MB roh) | Absturz, siehe unten |

Aufteilung im Interpreter: BCL 5,7 MB, Roslyn 2,6 MB, Referenz-Assemblies 1,1 MB, MatPerfekt mit Math.NET 0,55 MB,
Sprachressourcen 1,3 MB (lädt der Browser nur für Deutsch). Volles AOT einschließlich Roslyn bläht vor allem
`dotnet.native.wasm` auf. Roslyn gehört in jedem Fall in den Interpreter.

### Geschwindigkeit

| Messung | Interpreter | AOT Kern | Faktor |
|---|---:|---:|---:|
| PID-Regelkreis, 200 001 Schritte | 909 ms | 141 ms | 6,4 |
| Schwebekörper mit Totzeiten, 200 001 Schritte | 2696 ms | 502 ms | 5,4 |
| eigener C#-Block, 20 001 Schritte | 826 ms | – (Absturz) | |
| erste Simulation inkl. Laufzeitstart | 653 ms | 1226 ms | 0,5 |
| erstes Skript inkl. Laufzeit und Roslyn | 7,8 s | – (Absturz) | |
| Skript übersetzen / ausführen (01-matrizen, 2. Lauf) | 146 / 31 ms | – | |
| Control-Toolbox-Skript 03-regelungstechnik (2. Lauf) | 207 / 76 ms | – | |

Der Start dauert mit AOT länger: Der Browser muss 27,7 MB nativen Code übersetzen statt 2 MB. Das sind bei jedem Start
etwa 0,6 s mehr, auch wenn die Dateien aus dem Cache kommen.

### Warum Skripte unter AOT abstürzen

Sobald im selben Laufzeit-Exemplar dynamisch geladene, interpretierte Assemblies (Math.NET per `Assembly.Load`,
die Ausgabe von Roslyn) in AOT-Code aufrufen, bricht Mono ab:

    [MONO] * Assertion at .../interp.c:3420 … Program terminated with exit(1)

Betroffen sind Skripte, Ausdrücke im Workspace und eigene C#-Blöcke. Reine Modelle ohne eigenen C#-Code laufen.
Das ist eine Grenze des gemischten Betriebs (AOT plus Interpreter für nachgeladenen Code) in Mono-WASM .NET 10,
kein Fehler in MatPerfekt.

### Empfehlung

- **Haupt-Laufzeit und Skript-Worker bleiben im Interpreter.** Roslyn, Math.NET und der Code der Nutzer brauchen ihn.
- **AOT lohnt nur für eine eigene Laufzeit des Simulations-Workers**, gebaut als zweites Projekt ohne Roslyn und ohne
  `Assembly.Load`. Math.NET müsste dort normal referenziert sein, damit der Trimmer es sieht. Dann sinken auch die Größen
  wieder auf etwa die getrimmte Variante (≈ 9 MB). Gewinn: Faktor 5 bis 6 beim Rechnen.
- Modelle mit eigenen C#-Blöcken oder Ausdrücken müssten weiter auf die Interpreter-Laufzeit ausweichen. Der Simulator
  wählt dann je Modell.
- Preis: zweiter Build (≈ 4 min statt 44 s), eine zweite .NET-Laufzeit im Cache (zusätzlich ≈ 9 MB) und etwa 0,6 s
  längerer Start der ersten Simulation.
- Bei 200 000 Schritten in unter einer Sekunde im Interpreter lohnt sich das erst bei großen Modellen oder Parameterstudien
  (`Sim(...)` in Schleifen). Deshalb erst einmal zurückstellen und wieder ansehen, wenn Parameterstudien zu langsam werden.

## Nachtrag 8.12.2026: Größe der .NET-Dateien

Ausgezählt im Build-Ordner `web/public/dotnet/c93467df020a/_framework` (Stand 8.12.2026, 17:28), roh und als `.br`.
Geschwindigkeit und Ladezeiten sind nicht neu gemessen.

| Teil | Dateien | roh | brotli |
|---|---:|---:|---:|
| .NET-Laufzeit (`dotnet.*`) | 4 | 3,6 MB | 1,1 MB |
| BCL (`System.*` und Verwandte) | 167 | 19,5 MB | 5,7 MB |
| Roslyn (`Microsoft.CodeAnalysis*`) | 2 | 9,9 MB | 2,7 MB |
| Referenz-Assemblies für Roslyn | 1 | 6,3 MB | 1,2 MB |
| MatPerfekt (Compiler mit Skript-API und Simulationskern, Wasm) | 2 | 3,2 MB | 0,9 MB |
| **Summe** (mit `Microsoft.CSharp`, `Microsoft.VisualBasic*`, `Microsoft.Win32*`; ohne die Sprachordner) | **181** | **≈ 43 MB** | **≈ 12 MB** |

Gewachsen ist vor allem MatPerfekt selbst (2,0 → 3,2 MB roh) durch die neuen Teile der Skript-API und des Simulationskerns.
