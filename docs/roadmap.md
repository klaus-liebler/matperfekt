# Roadmap: MatPerfekt nach dem Vorbild MATLAB/Simulink

Stand: 8. Dezember 2026 (nachgeführt auf den tatsächlichen Stand des Repos). Grundlage sind die öffentlichen Referenzen von MathWorks
([Simulink-Blockbibliotheken](https://www.mathworks.com/help/simulink/block-libraries.html),
[Control System Toolbox](https://www.mathworks.com/help/control/),
[Monitor & Tune / External Mode](https://www.mathworks.com/help/simulink/supportpkg/arduino_ug/external-mode.html))
und der aktuelle Stand dieses Repos.
Welche MathWorks-Produkte die Hochschule lizenziert hat und wie weit MatPerfekt sie abdeckt: [hs-toolboxen.md](hs-toolboxen.md).
Zweites Vorbild ist WinFACT BORIS (siehe Abschnitt „Zweites Vorbild: WinFACT BORIS“).

## Leitlinien

- **Zielgruppe ist die Lehre Regelungstechnik** (Bachelor, Labor). Ein Feature kommt früh, wenn es in einer typischen
  Vorlesung oder Laborübung gebraucht wird: Modell aufstellen, Systemantwort ansehen, Regler entwerfen, am echten
  Aufbau einstellen.
- **C# statt MATLAB-Sprache.** Funktionsnamen folgen MATLAB in PascalCase (`Step`, `Bode`, `Lqr`), Indizes sind 0-basiert,
  Matrizen kommen aus Math.NET Numerics. Ein MATLAB-Interpreter ist ausdrücklich nicht geplant.
- **Jede Funktion wird getestet**, möglichst mit dem Beispiel aus der MATLAB-Dokumentation (`MatlabDocTests.cs`).
  **Seit 6.12.2026** sind die Beispiele der Doku selbst Tests: Blöcke ` ```csharp test ` mit Ausgabeblock in `docs/*.md`
  führt `web/test/doc-examples.test.ts` aus (`npm run test:docs`), der Editor zeigt sie im Hover und bei den Vorschlägen.
- **Läuft im Browser**, ohne Server. Was nur mit Server ginge (Codegenerierung mit Compiler), wird durch die generische
  Firmware ersetzt.
- **Kleine, einzeln nutzbare Schritte**: jede Zeile unten ist ein eigener PR.

Prioritäten: **P1** = für den Lehrbetrieb nötig, **P2** = deutlich besser mit, **P3** = später/optional.
Aufwand: **S** ≤ 1 Tag, **M** einige Tage, **L** mehr als eine Woche.

## Entscheidungen

- **Diagramm-Simulation läuft in C#** (Klaus, 5.12.2026). Der TypeScript-Simulator wird abgelöst, neue Blöcke werden nur noch in C# implementiert. Der Diagramm-Editor bleibt in TypeScript.
- **Lehrstrecken im Labor** (Klaus, 5.12.2026): eine **Schwebekörper-Strecke** und eine **Füllstandsstrecke**.
  Die Schwebekörper-Strecke zeigt PTn-Verhalten und wird vereinfacht als **Totzeit + PT1 nach Küpfmüller** modelliert
  (Ersatztotzeit T_E als Totzeit, Ausgleichszeit T_B als Zeitkonstante). Ein fertiges Vorbild dafür hat MATLAB nicht.
  Für die Füllstandsstrecke wird ein **Kennlinienglied** gebraucht.

## Was schon da ist

| Bereich | Bestand |
|---|---|
| Oberfläche | Ribbon-Shell, Projekt-Explorer (Browser-Speicher, lokaler Ordner), Monaco, Speichern/Laden `.mpm.json`, Undo |
| Simulation | Kern in C# im Web Worker, fester Schritt RK4 und ode45, Sortierung mit Erkennung algebraischer Schleifen, über 100 Blöcke (Quellen, PT1/PT2/PT1T2/PTn/DT1/PID, Transfer Fcn, diskrete Blöcke mit Abtastzeit, Unstetigkeiten, Kennlinie, BORIS-Blöcke, Anzeigen, FFT-Senke, Mux/Demux, Trigger, Submodelle), Workspace-Parameter, To/From Workspace, Stoppzeit inf mit Ringpuffer; physikalische Netze (Phase 8) |
| C# | Roslyn im Browser, eigene Blöcke (`[Block]`), Skripte im Web Worker, `Simulate(model)` und schrittweise Simulation (`Start`/`Advance`) aus Skripten, IntelliSense, interaktive Skripte (`Slider`, `Interact`, `Live`, `Scene`) |
| Mathematik | Matrix/Poly-Grundfunktionen, lineare Algebra (Eig, Schur, Expm, Lyap/Dlyap, Care/Dare, Lqr), Ode45, Fft/Ifft, Conv, Trapz, Interp1, Polyfit, Statistik (Mean, Std, Var, Median), Control Toolbox SISO (Tf/Zpk/Ss, Feedback, Step/Impulse/Lsim, Bode/Margin/Nyquist/Pzmap/Rlocus, StepInfo, Damp, C2d, Acker, Ctrb/Obsv, Minreal, Totzeit mit Pade, Pidstd, InflectionTangent) |
| Grafik | Figure/Subplot/Plot/Semilogx/Stairs, Titel, Achsen, Messlinien mit Statistik, Animationsfläche |
| Hardware | ESP32-S3 (auch DevKit) über WebUSB, Arduino Mega 2560 über Web Serial (nur Ein-/Ausgabe), STM32G431 über WebUSB (Flashen per WebDFU), CAN über CANable, Binärprotokoll, Remote-IO und Buffered, generische Firmware mit den Standardblöcken, Bytecode-VM für eigene C#-Blöcke, Hardware-Blöcke Analog In, PWM Out, Digital In/Out, RGB-LED |
| Laden und Cache | Versionsordner mit langem Cache, brotli, Monaco und .NET erst bei Bedarf (modale Ladeanzeige), Roslyn nachladbar, Service Worker: offline nach dem ersten Besuch, Hinweis „Neue Version verfügbar“ (Messung: `docs/messungen-groesse-aot.md`) |
| Lernen | Lernsystem mit fünf Kursen, Tutorials „Regelungstechnik-Labor“ mit 35 und „Automatisierungstechnik-Labor“ mit 47 Versuchen (`?openAndShow`) |
| Blöcke: Parameter als Eingang | **Erledigt 6.12.2026:** Drei Arten von Werten: Eingänge, im Betrieb einstellbare Parameter (auf Wunsch mit ⇥ als zusätzlicher Eingang herausgeführt, Konstante mit dem alten Wert davor, Feld gesperrt) und feste Parameter. Gespeichert als `ports` am Block; gilt in Simulation, Echtzeit, auf dem Gerät und für eigene C#-Blöcke (`[Param(Tunable = true)]`); Monitor & Tune lässt herausgeführte aus |
| Modelleditor: Mehrfachauswahl | **Erledigt 6.12.2026:** Rahmen auf leerer Fläche aufziehen, Strg/Umschalt + Klick, Strg+A; gemeinsam ziehen (innere Leitungen behalten ihren Verlauf), Pfeiltasten, Entf, Strg+C/X/V/D, je ein Rückgängig-Schritt. Ansicht verschieben jetzt mit mittlerer/rechter Maustaste oder Leertaste + Ziehen |
| Modelleditor: Blöcke vergrößern, drehen, spiegeln (Klaus, 8.12.2026) | **Erledigt 8.12.2026:** Eckgriffe am markierten Block (Raster, Mindestgröße, Ports verteilen sich), Strg+R / Strg+Umschalt+R drehen um 90°, Strg+I spiegelt, auch für mehrere Blöcke, je ein Rückgängig-Schritt; Ribbon „Drehen“, „Spiegeln“. Lage in `BlockInstance.size/rot/flip` (alte Modelle unverändert), Geometrie in `ui/block-frame.ts`, Leitungen verlassen und erreichen Ports in deren Richtung (`routing.ts`). Tests `block-frame.test.ts`, `e2e-block-frame.mjs`, Hilfe im Kurs Modelleditor |
| Früher „in Arbeit (anderer Thread)“ | IntelliSense, Zoom/Raster, Grafikelemente, Submodelle: erledigt. Erweiterte PID-Blöcke (2-DOF, diskret mit Anti-Windup): **erledigt 6.12.2026** (siehe Blockbibliothek) |

## Phase 1: Simulink-Kern vervollständigen (P1)

Ziel: Jede Standard-Übung „Regelkreis aufbauen und simulieren“ lässt sich ohne Umwege abbilden.

| Feature | Vorbild | Prio | Aufwand | Anmerkung |
|---|---|---|---|---|
| Parameter als Ausdrücke mit Workspace-Variablen | Block-Parameter wie `Kp`, `[1 2]`, Model/Base Workspace | P1 | M | Skript setzt `Kp = 2`, Modell nutzt `Kp`; Grundlage für Parameterstudien. **Erledigt:** Parameter als Ausdrücke über den Workspace, auch für eigene C#-Blöcke |
| `To Workspace`, `From Workspace`, `Outport`-Logging | Sinks/Sources | P1 | S | Ergebnisse direkt als Variablen im Skript. **To Workspace und From Workspace erledigt.** **Outport-Logging erledigt 6.12.2026:** Ein Ausgang (Outport) im obersten Modell zeichnet sein Signal auf, nach dem Lauf als Variable mit dem Blocknamen im Workspace, in `Sim`/`Simulate` unter `r.Out[…]`, auch auf dem Gerät |
| Vektorsignale: Mux, Demux, Selector, Bus-light | Signal Routing | P1 | M | Signalbreite an Leitungen anzeigen. **Mux, Demux und Signalbreiten erledigt 5.12.2026:** Breiten im C#-Kern (auch durch Rückführungen), alle anderen Blöcke rechnen elementweise mit eigenem Speicher je Element, ein Skalar gilt für alle Elemente, Scope zeigt je Element einen Kanal, breite Leitungen dick mit Zahl. Offen: Selector, Bus, Vektoren in Anzeigen, To Workspace und auf dem Gerät, Vektor-Parameter (z. B. K = [1 2 3] elementweise) |
| Variable Schrittweite mit Fehlerschätzung (ode45 Dormand-Prince, ode23) | Solver `ode45`, `ode23` | P1 | M | Fester Schritt bleibt Standard für Hardware. **ode45 erledigt 5.12.2026:** Dormand-Prince 5(4) im C#-Kern mit Schrittweitensteuerung (relative Toleranz im Ribbon, Vorgabe 1e-3). Die Schrittweite bleibt das Raster für Ausgaben, Scopes, diskrete Blöcke und Echtzeit, dazwischen wählt ode45 die Rechenschritte selbst. Statuszeile zeigt Rechenschritte, verworfene und kleinste Schrittweite. Auf dem Gerät nur feste Schrittweite. 6.12.2026: größte Schrittweite (MaxStep, Ribbon „Max. Schritt“, Skript `m.MaxStep`), Vergleich am van-der-Pol-Oszillator (μ = 1) mit feinem RK4 und `Script.Ode45`. Sprünge und Flanken von Step, Ramp und Puls sind Haltepunkte (ode45 endet einen Schritt genau dort, linker Grenzwert davor). Diskrete Blöcke und Abtastzeiten laufen auf dem Raster der Schrittweite. Offen im Modell: ode23, steife Löser. Unstetigkeiten aus Signalen: seit 8.12.2026 Nulldurchgangserkennung (siehe unten) |
| **Ringpuffer, Stoppzeit inf, Trigger Start/Stop** (Klaus, 5.12.2026) — **erledigt** | Oszilloskop-Trigger, External Mode „Trigger“ | P1 | M | Stoppzeit `inf` in Echtzeit, auf dem Gerät und beim Aufzeichnen (bis Stopp, Ringpuffer „Speicher“); Aufzeichnen im Gerät als Ringpuffer (CAPTURE_END); Blöcke Trigger Start (Vorlauf) und Trigger Stop (Nachlauf) mit Flanke, Schwelle, Hysterese, auch in der Firmware (Typ 40, 41). Offen: Trigger direkt in der Firmware beim Aufzeichnen (heute wird danach zugeschnitten) |
| Nulldurchgangserkennung | Zero-Crossing Detection | P2 | M | Für Relay, Saturation, Switch genaue Schaltzeitpunkte. **Erledigt 8.12.2026:** mit ode45 (Ribbon „Nulldurchgänge“, Vorgabe an; Skript `m.ZeroCrossing`). Relais, Schalter, Sättigung und Dreipunktglied melden Schaltfunktionen; ode45 sucht den Durchgang (Sekante mit Bisektion) und beginnt dort einen neuen Schritt. Statuszeile zählt die Nulldurchgänge. Feste Schrittweite unverändert |
| Mehrere Abtastzeiten, Abtastzeit-Farben, Rate Transition | Sample Time Colors, Rate Transition | P1 | M | Wichtig für digitale Regelung (Regler diskret, Strecke kontinuierlich). **Erledigt 6.12.2026:** diskrete Blöcke mit eigener Abtastzeit auf dem Raster der Schrittweite; Abtastzeit-Farben (Ansicht ▸ Abtastzeiten: schwarz kontinuierlich, D1 rot, D2 grün, D3 blau … schnellste zuerst, magenta konstant, gelb gemischt, mit Legende; Blöcke ohne eigene Abtastzeit erben sie, auch durch Schleifen und Submodelle; `engine/sample-times.ts`); Block Rate Transition (Abtastzeit des Ausgangs, rechnet wie das Halteglied, auch auf dem Gerät) |
| **Simulationskern in C#** (WASM, im Web Worker) | – | P1 | L | **Erledigt 5.12.2026** (`dotnet/MatPerfekt.Compiler/Simulation`, Anbindung `web/src/engine/sim-core.ts`): hat `web/src/engine/simulator.ts` ersetzt, gleiche Ergebnisse wie vorher (448 eingefrorene Läufe, `SimulationParityTests.cs`). Entschieden 5.12.2026: Ein Kern für Standardblöcke, eigene C#-Blöcke, ode45, Linearisierung und `Sim()` aus Skripten. Oberfläche bleibt bedienbar, Stopp-Knopf wie bei Skripten. Der Editor bleibt in TypeScript und schickt nur das Modell (`.mpm.json`) |
| Spätere Optimierungen: AOT für .NET-WASM via `wasm-tools-net10` | – | P3 | S | Kern läuft bisher im Interpreter, das reicht (Klaus, 5.12.2026). Ausgangswerte im Interpreter (Browser, bester von drei Läufen, 200.000 Schritte): PID-Regelkreis 836 ms (vorher TypeScript 1010 ms), Schwebekörper mit Totzeiten 2858 ms (TypeScript 2355 ms), eigener C#-Block mit 20.000 Schritten 922 ms (TypeScript 1290 ms). Messung mit `web/test/e2e-simcore.mjs`. **AOT gemessen 6.12.2026** (`docs/messungen-groesse-aot.md`): Simulationskern 5- bis 6-mal schneller (PID 909 → 141 ms, Schwebekörper 2696 → 502 ms), aber Skripte, Workspace-Ausdrücke und C#-Blöcke stürzen unter AOT ab (Mono, gemischter Betrieb mit `Assembly.Load`/Roslyn). Sinnvoll nur als eigene AOT-Laufzeit für den Simulations-Worker ohne Roslyn; zurückgestellt |
| Display-Block, Scope mit mehreren Achsen, Cursor, Messwerte | Display, Scope (Cursor Measurements) | P1 | M | Überschwingen/Anstiegszeit direkt im Scope ablesen. **Teilweise erledigt:** Display (Zahl, Bargraph, Lampe), Scope-Messlinien mit Min, Max, Mittel und Effektivwert. **Mehrere Achsen erledigt 6.12.2026:** Scope-Parameter „Achsen: je Eingang“ zeigt jeden Eingang in einem eigenen Diagramm untereinander, gleiche Zeitachse, Messlinien und Zoom wie sonst. **Zeitfenster erledigt 6.12.2026:** nur die letzten N s zeigen, rollend (Parameter `Zeitfenster`, Auswahl im Scope-Fenster, bei Stoppzeit inf 10 s) |
| XY Graph | Sinks | P2 | S | Phasenporträts. **Erledigt 8.12.2026:** Block „XY-Graph“ (Senken, Eingänge x und y), Doppelklick öffnet y über x im Scope-Fenster (Achsen nach den Leitungen benannt, „Gleich_skaliert“ hält Kreise rund). Im Kern ein Scope mit zwei skalaren Kanälen, im Skript `r["XY"][0]`, `r["XY"][1]`. Auf dem Gerät wie ein Scope |
| Masken für Subsysteme (Parameterdialog, Bild) | Mask Editor | P2 | M | Nach den Subsystemen des anderen Threads. **Erledigt 8.12.2026:** Eigenschaften eines Submodells → „Maske anlegen“: Parameter mit Name und Beschriftung, Wert als Zahl, Vektor oder Ausdruck; die Blöcke darin benutzen die Namen wie Variablen. Text auf dem Block statt der Portnamen (`{K}` zeigt den Wert). Skript: `Sim("maske-strecke", ("Strecke.K", 4))`. Beispielmodell `maske-strecke`. Offen: Bild (Icon-Zeichnung), Parameterarten wie Auswahlliste |
| Algebraische Schleifen lösen (Newton) statt nur melden | Algebraic Loop Solver | P3 | M | Bisher Fehlermeldung mit Hinweis, das reicht vorerst |

## Phase 2: Control System Toolbox für die Lehre (P1)

Ziel: Alles, was in „Regelungstechnik 1 und 2“ gerechnet wird, geht im Skript.

| Feature | MATLAB-Funktionen | Prio | Aufwand | Anmerkung |
|---|---|---|---|---|
| PID-Objekte und -Entwurf | `pid`, `pidstd`, `pidtune`, `pidTuner` | P1 | M | `pidtune` mit Zielbandbreite/Phasenreserve; Ergebnis direkt in PID-Block. **`Pidtune` erledigt 6.12.2026:** Typen P, I, PI, PD, PID, PIDF, wc vorgegeben oder automatisch (größtes Ki bei voller Phasenreserve, stabil, ein Durchtritt, höchstens 1,1- bzw. mit D-Anteil 2-mal die Bandbreite der Strecke), Totzeit-Strecken, `r.For("Regler")` für `Sim`. Geprüft gegen die MATLAB-Doku (1/(s+1)³: PI automatisch Kp 1,15/1,14, Ki 0,4542/0,454; PI bei wc = 1 Kp 2,83, Ki 0,0494, PM 44°; PIDF bei wc = 1 innerhalb 5 %). Beispiel `skripte/12-pidtune`. Abweichend von MATLAB: PID automatisch wird schneller (wc 1,03 statt etwa 0,83), PIDF-Filter fest T<sub>f</sub> = T<sub>D</sub>/10. **`PidTuner` erledigt 6.12.2026:** interaktiv neben dem Skript (Reglertyp, ω<sub>D</sub>, Phasenreserve, Führungs- und Störsprung, Kennwerte), Strecke auch aus dem offenen Modell, Taster „In Block übernehmen“ mit Rückgängig. Beispiel `skripte/13-pidtuner`. **2-DOF und diskret als Blöcke erledigt 6.12.2026** (PID/PIDT1 mit Parameter `Eingang`, Block `DiscretePID`); Pidtune selbst entwirft weiter einschleifig |
| Totzeit | `InputDelay`/`OutputDelay`, `pade`, Totzeit in `bode`/`margin` | P1 | M | Exakt im Frequenzbereich, Padé nur für Zeitbereich und Pole. **InputDelay erledigt 6.12.2026:** `Exp(-T*s)`, `G.InputDelay`, `Pade`, exakt in Bode/Margin/Freqresp/Step/Lsim, `C2d` bei ganzen Abtastschritten, `Model.Add(G)` legt einen TransportDelay davor. Dazu `Pidstd` und `InflectionTangent` (T_E/T_B). `Pidtune` auch mit Totzeit (6.12.2026). Offen: `OutputDelay` |
| Weitere Kennwerte und Diagramme | `allmargin`, `nichols`, `stepplot`-Optionen, `bandwidth`, `sigma` | P1 | S | **Erledigt 6.12.2026:** `Allmargin` (alle Durchtritte, Totzeitreserve, auch zeitdiskret mit Durchgang bei der Nyquist-Frequenz), `Bandwidth`, `Nichols`, `Sigma` (SISO; Mehrgrößen mit MIMO). `Margin` nutzt jetzt `Allmargin`. Optionen für die Sprungantwort: `Step(tFinal, …)`, Linienarten über `Plot` |
| Zustandsregelung | `place`, `lqr`, `dlqr`, `lqe`/`kalman`, `care`, `dare`, `lyap`, `dlyap`, `gram` | P1 | M | Riccati über Schur-Methode, Tests gegen Doku-Beispiele. **Teilweise erledigt 6.12.2026:** `Lqr`, `Care`, `Dare`, `Lyap`, `Dlyap`, `Acker` (mit SciPy-Testfällen). `Dlqr` gab es schon. **Rest erledigt 6.12.2026:** `Place` (mehrere Eingänge robust nach Kautsky/Nichols/Van Dooren, komplexe Paare, mehrfache Pole), `Lqe`, `Dlqe`, `Gram`. `Kalman` als Schätzer: **erledigt 8.12.2026** (siehe Sensorfusion & Zustandsschätzung) |
| Zustandsraum-Werkzeuge | `ss2ss`, `canon`, `balreal`, `minreal` für Ss, `initial` | P2 | S | **Erledigt 8.12.2026** (`Api/StateSpaceTools.cs`): `Ss2ss`, `Canon` (modal, companion), `Minreal` für `Ss` (Krylov-Basen), `Balreal`, `Hsvd`, `Balred`, `Initial`/`InitialResponse`; geprüft gegen SciPy und von Hand |
| Zeitdiskrete Systeme vollständig | `d2c`, `d2d`, `c2d` mit `foh`/`matched`/`prewarp` | P2 | S | **Erledigt 8.12.2026:** `C2d(G, Ts, "foh" / "matched" / "prewarp", ω)`, `D2d`; `D2c` gab es schon |
| MIMO | Tf/Ss als Matrizen, `G(i,j)`, `connect`, `sumblk`, `append` | P2 | L | Für Mehrgrößenregelung; vorher SISO-Fälle stabil halten. **Erledigt 8.12.2026** (`Api/Mimo.cs`): `Append`, `Series`/`Parallel`/`Feedback` für `Ss` mit mehreren Ein-/Ausgängen, `Named`, `Sumblk`, `Connect`, `Ss(Lti[,])`, `TfMatrix`, `DcGainMatrix`, `Step`/`Impulse` als Raster je Kanal; 19 Aufgaben im MATLAB-Vergleich gleich |
| Interaktiver Reglerentwurf | `controlSystemDesigner` (sisotool) | P1 | L | Wurzelortskurve und Bode mit ziehbaren Polen/Nullstellen, Sprungantwort live. Didaktisch das wertvollste Einzelwerkzeug. **Grundlage seit 6.12.2026:** `Interact` mit Schiebern, Tastern, Messwerten und ziehbaren Griffen läuft jetzt auch im Skript-Editor (vorher nur in Tutorials), darauf `PidTuner`. **`SisoTool` erledigt 6.12.2026:** Wurzelortskurve mit ziehbarem Pol des Regelkreises, Reglerpolen und -nullstellen (reell/Paar), Integrator, Vorgaben als schraffierte Bereiche, Bode, Sprungantwort, Übernehmen als PID oder Transfer Fcn; `RlocusData`, `Rlocfind`, `Breakaway`, `PidOf`. Beispiel `skripte/14-sisotool` |
| System-Analysator | `linearSystemAnalyzer` (ltiview) | P2 | M | Mehrere Systeme und Diagrammtypen nebeneinander. **Erledigt 8.12.2026** (`Api/Analyzer.cs`): `LinearSystemAnalyzer(G1, G2, …)` mit bis zu vier Feldern (Sprung, Impuls, Bode-Betrag/-Phase, Nyquist, Nichols, Pol-Nullstellen), Schaltern je System und Kennwerten; App „System-Analysator“ im Reiter Apps (Workspace-Variablen, „Alle“ zum Vergleich). Beispiel `skripte/17-systemanalysator` |
| Robustheit | `norm` (H2/H∞), `loopsens`, `ureal`-light | P3 | M | **Erledigt 8.12.2026** (`Api/Robust.cs`): `Norm(G)` (H2 über Lyapunov), `Norm(G, "inf")`/`PeakGain` und `Hinfnorm` mit Spitzenfrequenz (Bruinsma–Steinbuch, auch zeitdiskret und mehrere Kanäle), `Loopsens` mit `Ms`/`Mt`, `Ureal` mit `Samples`/`Random`, `Usample` für Systemfamilien; 26 Aufgaben im MATLAB-Vergleich gleich (dort mit `norm(sys, inf, 1e-12)`, ohne Toleranz rechnet MATLAB nur auf 1 %), `RobustTests` gegen geschlossene Formeln |

## Phase 3: Modell und Skript verbinden (P1)

Ziel: Simulink-Modelle aus dem Skript analysieren, wie `linearize` und `sim` in MATLAB.

| Feature | Vorbild | Prio | Aufwand | Anmerkung |
|---|---|---|---|---|
| `Sim("modell.mpm.json", params)` mit Parameter-Overrides | `sim`, `Simulink.SimulationInput` | P1 | S | Parameterstudien in einer Schleife. **Erledigt 6.12.2026:** `Sim("modell", ("Regler.Kp", 3), ("c1", 0.5), ("StopTime", 20))` mit Blockparametern, Workspace-Variablen und Einstellungen nur für den Lauf, Modell aus dem Projekt (offenes im aktuellen Stand) oder aus dem Skript, Beispiel `skripte/10-sim-parameterstudie` |
| Linearisieren eines Modells zwischen Ein- und Ausgängen | `linmod`, `linearize`, Linear Analysis Points | P1 | M | Ergebnis ist ein `Ss`, danach `Bode`, `Margin`, … **Erledigt 6.12.2026:** `Linearize(modell, eingang, ausgang, t, openInput, pade)` und `Linmod` (mehrere Ein- und Ausgänge). Numerische Jacobi-Matrizen im C#-Kern um den Zustand der Simulation zur Zeit t, Blockreduktion auf die Zustände zwischen Ein- und Ausgang, minimale Realisierung. Totzeiten außerhalb von Schleifen exakt (InputDelay), in Schleifen Padé. Geprüft gegen analytische Übertragungsfunktionen (Tank um verschiedene Arbeitspunkte, PID-Regelkreis offen und geschlossen, Küpfmüller, PTn, Schwebekörper-Regelkreis mit Padé). Beispiel `skripte/11-linearisieren`. Offen: diskrete Blöcke (bleiben eingefroren). Arbeitspunkt per `Findop`: **erledigt 8.12.2026** (nächste Zeile) |
| Arbeitspunkt bestimmen | `trim`, `findop` | P2 | M | Für nichtlineare Strecken (Tank, Pendel). **Erledigt 8.12.2026:** `Findop(modell, Operspec().FreeInput(…).Input(…).Output(…))` im Simulationskern (`Simulation/Findop.cs`): Levenberg-Marquardt auf x' = 0, Zielwerte und stationäre Totzeiten; meldet Zustände ohne Ruhelage. `Linearize`/`Linmod` mit `op:` linearisieren genau dort. Tests gegen den Tank von Hand (`FindopTests`, `findop-script.test.ts`) |
| Simulation Data Inspector light | Simulation Data Inspector | P2 | M | Läufe vergleichen, überlagern, exportieren. **Erledigt 8.12.2026:** Reiter „Daten-Inspektor“ im Ausgabebereich (`workspaces/data-inspector.ts`, Läufe in `engine/runs.ts`, höchstens 20). Jeder Modelllauf wird mit Scope- und Workspace-Signalen und den Blockparametern abgelegt; die Liste zeigt die geänderten Parameter („Verstärkung.K 2 → 4“). Überlagern oder Vergleichen zweier Läufe (Differenz mit absoluter/relativer Toleranz, Verdikt mit größter Abweichung), CSV-Export. Läufe desselben Modells innerhalb 1 s (Parameter-Tuning) werden zusammengefasst. Tests `runs.test.ts`, `e2e-model.mjs` |
| Regler aus dem Entwurf ins Modell übernehmen | Control System Designer → Simulink | P2 | S | Knopf „In Block übernehmen“. **Erledigt 6.12.2026** in `PidTuner` und `SisoTool` (PID-Parameter oder Transfer Fcn, Rückgängig geht) |

## Phase 4: MATLAB-Grundfunktionen und Grafik (P1/P2)

| Feature | MATLAB-Funktionen | Prio | Aufwand | Anmerkung |
|---|---|---|---|---|
| ODE-Löser im Skript | `ode45`, `ode23`, `ode15s` | P1 | M | Gleicher Kern wie der Solver aus Phase 1. **`Ode45` erledigt** (`Script.Ode45`). **`Ode23`, `Ode23s`, `Ode15s` erledigt 6.12.2026** (`Api/Ode.cs`; Ode15s als NDF Ordnung 1–5 nach Shampine/Reichelt, geprüft an exakten Lösungen und am Robertson-Problem; Ode45 mit Refine = 4 wie MATLAB). Offen (MATLAB-Abgleich 6.12.2026, P2, S): `Ode15s` braucht deutlich mehr Schritte als MATLAB (Robertson auf [0 40] mit Standardtoleranz 269 statt 51 Ausgabepunkte, Lösung stimmt); Schrittweiten- und Ordnungswahl an MATLAB angleichen, danach `ode15s.robertson.standard.anzahl` in `MatlabVergleichTests` von Info auf Prüfung stellen |
| Signalverarbeitung | `fft`, `ifft`, `filter`, `conv`, `xcorr`, `pwelch` | P1 | M | Messdaten von der Hardware auswerten. **`Fft`, `Ifft`, `Conv` erledigt.** **`Filter` (mit Zustand), `Xcorr`, `Pwelch`, `Hamming`, `Hann` erledigt 6.12.2026** (`Api/Signal.cs`) |
| Numerik | `fzero`, `fminsearch`, `integral`, `trapz`, `cumtrapz`, `diff`, `spline` | P2 | M | **Erledigt 8.12.2026:** `Fzero` (Startwert oder Intervall), `Fminbnd`, `Fminsearch` (auch eine Variable, `tolX`/`tolFun`), `Integral` (auch ±∞), `Cumtrapz`, `Diff` (auch Matrix, n-te Differenz), `Gradient`, `Spline` (not-a-knot, eingespannt) und `Interp1(…, "spline")` (`Api/Optim.cs`). Gleiche Algorithmen wie MATLAB: fzero/fminbnd/fminsearch bitgleich. Tests `NumerikTests`, 24 Aufgaben `num.*` im MATLAB-Vergleich, Doku-Beispiele (Parameteroptimierung eines PI-Reglers nach ISE mit `Fminsearch`) |
| Statistik und Zufall | `mean`, `std`, `var`, `max`/`min` mit Index, `rand`, `randn`, `histogram` | P2 | S | **`Mean`, `Std`, `Var`, `Median`, `Max`/`Min` erledigt.** **Rest erledigt 8.12.2026:** `Rand`, `Randn`, `Randi`, `Rng` (gab es schon, jetzt dokumentiert), `Histcounts` mit MATLABs Klasseneinteilung (Scott, ganze Zahlen, nbins, Kanten, `HistcountsWidth`, sieben Normierungen), `Histogram` (Balken von Kante zu Kante), `Cov`, `Corrcoef`, `Prctile`, `Quantile`, `Mode` (`Api/Statistik.cs`). Tests `StatistikTests`, 28 Aufgaben `stat.*` im MATLAB-Vergleich (Kanten und Zählungen genau gleich), Doku-Beispiel |
| Dateien | `readmatrix`/`writematrix` (CSV) | P1 | M | Laborprotokolle einlesen. `.mat` wird nicht gebraucht, CSV reicht (Klaus, 5.12.2026). **Erledigt 6.12.2026:** `Readmatrix`, `Readtable`, `Writematrix`, `Writetable`, `Readlines`, `Writelines` im Projektordner (`Api/Files.cs`, `script/data-files.ts`); Trenner, Dezimalkomma und Kopfzeilen werden erkannt |
| Grafik | `hold`, `legend`, `grid`, `yyaxis`, `errorbar`, `bar`, `text`, Export als PNG/SVG | P1 | M | **Erledigt 6.12.2026:** `Hold`, `Legend` (Namen, aus, Ecke), `Grid`, `Xlim`/`Ylim`, `Yyaxis`, `Errorbar`, `Bar`, `Text`, `Exportgraphics("x.svg")` ins Projekt; Knöpfe PNG und SVG am Diagramm. Zeichnen über einen Kontext (Canvas oder `SvgContext`), damit Bildschirm und Export gleich aussehen |
| 3D-Grafik | `plot3`, `surf`, `mesh`, `contour` | P3 | L | Für Regelung selten nötig. **Erledigt 8.12.2026** (`Api/Graphics3D.cs`, `src/ui/plot3d.ts`): `Meshgrid`, `Map2`, `Peaks`, `Surf`, `Mesh`, `Plot3`, `View`, `ZLabel`, `Zlim`, `Colormap` (parula, jet, turbo, viridis, hot, cool, gray), `Colorbar`, `Contour`/`Contourc` (Marching Squares, Linienzüge über Kantennummern). Parallelprojektion wie `viewmtx`, Maleralgorithmus, Drehen mit der Maus; auch im SVG-Export und Live-Skript. 11 Aufgaben im MATLAB-Vergleich gleich (Schnittpunkte, Zahl der Linienzüge, Höhen von `contourc(Z, n)`), `test/plot3d.test.ts`. Offen: `contourf`, `clabel`, Beleuchtung |
| Symbolisches Rechnen | Symbolic Math Toolbox | P3 | L | Nicht geplant, höchstens einfache Ableitungen |

### Import von MATLAB-Skripten (`.m` → C#)

Einmalige Konvertierung beim Import, kein MATLAB-Interpreter zur Laufzeit. Das Ergebnis ist normales C# auf Basis der Skript-API,
das man danach weiterbearbeitet. Prio **P2**, Aufwand **L**, sinnvoll erst nach Phase 2 und 4, weil der Konverter nur das abbilden kann, was die API kann.

- **Ansatz:** Parser für MATLAB-Syntax in C# (Lexer + rekursiver Abstieg), leichte Typableitung (Skalar, Matrix, System, Text),
  Ausgabe als C#-Top-Level-Skript. Eine Zuordnungstabelle MATLAB-Funktion → API (`tf` → `Tf`, `step` → `Step`, `plot` → `Plot` …)
  ist die gleiche wie in `docs/script-api.md` und wird daraus gepflegt. Ansicht nebeneinander: links `.m`, rechts C#, Hinweise pro Zeile.
- **Gut machbar (typische Übungsskripte):** Zuweisungen, Matrix-Literale `[1 2; 3 4]`, Bereiche `a:h:b`, `'`, `.*`, `./`, `.^`, `\`,
  `for`/`while`/`if`/`switch`, Indizes 1-basiert → 0-basiert inkl. `end`, `A(:,2)`, Kommentare `%`, `disp`/`fprintf`,
  lokale Funktionen und Funktionsdateien → C#-Methoden, alle Funktionen, die die Skript-API kennt.
- **Mit Einschränkungen:** Mehrfachrückgabe `[y,t] = step(G)` → Tupel/Ergebnisobjekt, Strukturen mit festen Feldern,
  Implizite Erweiterung (Matrix + Zeilenvektor), `hold on`/`figure`-Zustand.
- **Nicht automatisch:** `eval`, dynamische Feldnamen, Cell-Arrays mit gemischten Typen, `global`, `nargin`/`varargout`-Tricks,
  Funktionen ohne Gegenstück in der API. Diese Stellen werden als `// TODO (MATLAB): …` mit der Originalzeile ausgegeben, sodass der Code
  trotzdem kompiliert oder die Fehlermeldung direkt auf die Stelle zeigt.
- **Tests:** Beispielskripte aus der Control-Toolbox-Doku konvertieren, ausführen und mit den bekannten Ergebnissen vergleichen.
- **Erledigt 8.12.2026** (`dotnet/MatPerfekt.Compiler/MImport`, Doku [m-import.md](m-import.md)): Lexer, Parser mit Fehlererholung,
  Übersetzer mit Typableitung (Zahl, `double[]`, `Matrix`, `Tf`, `Ss`, Text, Ergebnisobjekte), lokale Funktionen mit Tupel-Rückgabe,
  anonyme Funktionen, Mehrfachzuweisung (`step`, `bode`, `margin`, `size`, `max`, `lqr`, `tfdata`). Abweichend vom Plan statt
  `// TODO`: unsichere Stellen `#warning`, nicht übersetzbare `#error` mit dem Original als Kommentar (Klaus 7.12.2026), Folgezeilen
  einer nicht übersetzten Variable ebenfalls `#error`. Laufzeithilfen für MATLAB-Semantik in `Api/Matlab.cs` (elementweise
  Rechnung auf `double[]`, `Mod`/`Rem`, `SetAt` mit Wachsen, `Cat`, `Fprintf`/`Sprintf` mit Formatwiederholung, `Scalar`).
  Import über Projekt-Explorer (Knopf, Drag & Drop) und Apps ▸ .m-Import. Tests: `MImportTests` (Übersetzen, Kompilieren,
  Ausführen, 10 nicht übersetzbare Fälle, Doku-Beispiele), Korpus `tests/m-import` (6 Lehrskripte mit nachgerechneter Ausgabe),
  `e2e-apps.mjs`. Offen: Ansicht nebeneinander (.m links, C# rechts), Strukturen mit festen Feldern, implizite Erweiterung.

## Phase 5: Blockbibliothek ausbauen (P1/P2)

Gegliedert wie die Simulink-Bibliotheken. Fett = P1.

| Bibliothek | Neue Blöcke |
|---|---|
| Sources | **Signal Editor** (stückweise Signale zeichnen; **erledigt 7.12.2026:** Block „Signalverlauf“, mit der Maus im Eigenschaftenfenster gezeichnet, linear/Treppe, halten/wiederholen/0, auf dem Gerät als Wiederholte Folge), **Repeating Sequence** (**erledigt 6.12.2026:** „Wiederholte Folge“, Sprünge über doppelte Zeiten), **Square/PWM** (**erledigt 6.12.2026:** „PWM-Generator“ mit Tastgrad am Eingang; Rechteck fester Breite: Puls), Chirp, Band-Limited White Noise, From File |
| Continuous | **State-Space**, **Zero-Pole** (beide **erledigt 6.12.2026:** ein Ein- und ein Ausgang, A zeilenweise, Anfangszustand; komplexe Pole/Nullstellen über die Imaginärteile als konjugierte Paare), **Derivative** (**erledigt 6.12.2026:** Differenzenquotient zum letzten Hauptschritt wie Simulink), **Integrator mit Begrenzung/Reset** (**erledigt 6.12.2026:** Reset am zweiten Eingang mit steigender/fallender/beiden Flanken oder Pegel; Begrenzung gab es schon), Variable Transport Delay, PID 2-DOF (**erledigt 6.12.2026:** PID und PIDT1 mit `Eingang` = Sollwert w und Istwert y, Gewichte b, c; auch auf dem Gerät, Typ 44) |
| Discrete | **Discrete Transfer Fcn**, **Discrete State-Space** (beide **erledigt 6.12.2026:** Direktform II transponiert bzw. x(k+1) = A·x + B·u, Halten zwischen den Abtastzeitpunkten, auf dem Gerät Typ 58/59), **Discrete PID** (mit Anti-Windup; **erledigt 6.12.2026:** Block `DiscretePID`, Parallelform, Vorwärts-/Rückwärts-Euler/Tustin für I und D-Filter, 2-DOF, Begrenzung mit Clamping oder Back-Calculation, Halten zwischen den Abtastzeitpunkten, Gerät Typ 43; Tests `DiscretePidTests`, Gerätevergleich, Doku-Beispiel in script-api.md), Discrete Filter, Memory, Tapped Delay |
| Discontinuities | **Backlash**, **Quantizer** (beide **erledigt 6.12.2026**: Lose mit Totgang, Quantisierer mit Rundung vom Nullpunkt weg), Coulomb & Viscous Friction, Hit Crossing |
| Math Operations | **Trigonometric/Math Function**, **MinMax**, **Sign**, **Divide** (alle **erledigt 6.12.2026**: Mathematische Funktion mit sign, Minimum/Maximum mit 2–8 Eingängen, Division), Bias, Rounding, Polynomial, Dot Product |
| Logic | **Relational/Logical Operator**, **Compare To Constant** (**erledigt 6.12.2026:** Kategorie „Logik“, 1 = wahr, UND/ODER/XOR/NAND/NOR mit 2–8 Eingängen, NICHT), Detect Rise/Fall, Interval Test |
| Lookup Tables | **1-D Lookup Table als Kennlinienglied** mit tabellarischer Eingabe der Stützpunkte und CSV-Import (**erledigt:** Block „Kennlinie“, CSV in `engine/lookup.ts`), 2-D Lookup Table |
| Signal Routing | **Goto/From** (**erledigt 6.12.2026:** beim Auflösen des Modells durch Leitungen ersetzt, lokal je Ebene oder global; fehlende/doppelte Namen als Fehler am Block), **Multiport Switch**, **Manual Switch** (beide Schalter **erledigt 6.12.2026**: Handschalter per Doppelklick, auch im Lauf; Mehrfachschalter mit 2–7 Dateneingängen, Zählung ab 1 oder 0) |
| Sinks | **Stop Simulation**, **Terminator** (**erledigt 6.12.2026**; Simulation beenden auch auf dem Gerät, schon bei t = 0) |
| Ports & Subsystems | Enabled/Triggered Subsystem, If/Switch Case |
| User-Defined | **C#-Funktionsblock im Modell** (wie MATLAB Function: Code direkt im Block, ohne eigene Datei; **erledigt 8.12.2026:** Block „C#-Funktion“ in „Mathematik“, 0–8 Eingänge u/u1…, 1–8 Ausgänge y/y1…, Zeit t, Math ohne Präfix; der C#-Kern übersetzt den Code mit Roslyn, Fehler mit Zeile am Block; ohne Gedächtnis, nur Simulation. `docs/csharp-funktion.md`, `FunctionBlockTests`, `e2e-model.mjs`) |
| Dashboard | **Slider, Knob, Toggle, Lamp, Gauge, Display** im Diagramm. Wichtig für Monitor & Tune. **Erledigt:** Variable Value (Slider, im Diagramm als Drehknopf), Schalter (Toggle), Lampe, Anzeige, Bargraph. Offen: Zeigerinstrument (Gauge) als Block (gibt es bisher nur in `Scene`) |
| Streckenbibliothek | **Schwebekörper (Totzeit + PT1 nach Küpfmüller) und Füllstand (mit Kennlinienglied)** zuerst, jeweils als Modell und als Hardware-Aufbau. **Modelle erledigt 5.12.2026** (`modelle/schwebekoerper`, `modelle/fuellstand`), Schwebekörper am Arduino Mega (`schwebekoerper-mega`, `praktikum-dfrs-strecke`). Später DC-Motor, Feder-Masse-Dämpfer, Wärmestrecke (DC-Motor und Feder-Masse gehen inzwischen mit den physikalischen Bauteilen aus Phase 8, z. B. `modelle/motor-drehzahl-physik`) |

## Phase 6: Echte Hardware (P1)

Ziel: Monitor & Tune wie im Simulink-External-Mode, mit ESP32-S3; dazu Arduino Mega 2560 (nur Ein-/Ausgabe) und STM32G431.

| Feature | Vorbild | Prio | Aufwand | Anmerkung |
|---|---|---|---|---|
| Hardware-Blöcke: Analog In, PWM Out, Digital In/Out, Encoder | Support-Package-Blöcke | P1 | M | Auflösung 12 Bit, PWM-Frequenz je Timer. **Erledigt** (dazu RGB-LED, BOOT-Taster); Inkrementalgeber über PCNT, **am Board mit echtem Geber geprüft 6.12.2026** (Klaus: „Encoder läuft“); automatisch mit Brücken 6→4, 7→5 (Prüfung `encoder`) oder `node test/hw-board.mjs live-geber` |
| Generische Firmware mit allen Standardblöcken (Modus 2) | External Mode / Deploy to Hardware | P1 | L | Browser schickt Instanzen und Verbindungen, Parameter live änderbar. **Erledigt** (ESP32-S3) |
| Dashboard-Blöcke steuern Parameter auf dem Gerät | External Mode + Dashboard | P1 | S | **Erledigt 6.12.2026:** „Variable Value“ (Slider) und neu „Schalter (Toggle)“ (Klick oder Taste, Werte für Ein/Aus) verstellen das laufende Modell über SET_PARAM, ohne neuen Start. Am Board geprüft (`test:hw`, Prüfung `toggle`). Anzeigen (Zahl, Bargraph, Lampe) bekommen ihre Werte vom Gerät |
| Messwerte als Workspace-Variablen | To Workspace in External Mode | P1 | S | Direkt in Systemidentifikation (Phase 7). **Erledigt 6.12.2026:** Signale der Blöcke „To Workspace“ stehen nach dem Stopp eines Laufs auf dem Gerät im Workspace (`simout.T`, `simout.Y`), geprüft in `e2e-hardware.mjs` |
| Modellbau-Servo (Klaus, 7.12.2026: Störklappe am Schwebekörper) | Servo-Block der Support Packages | P1 | S | **Erledigt 7.12.2026 (ESP32-S3):** Block „Modellbau-Servo“, Winkel 0…180° → 1,0…2,0 ms (MinPuls/MaxPuls einstellbar 400…2600 µs), eigener 50-Hz-Timer, Konflikte mit PWM-Frequenzen werden im Eigenschaftenfenster gemeldet. Am Board: HW-Test ausstehend (`npm run test:hw`, Prüfung `servo`) |
| Arduino Mega 2560 als Hardware (Klaus, 7.12.2026: Schwebekörper im Labor) | Arduino Support Package | P1 | M | **Erledigt 7.12.2026 (ohne Board geprüft):** Firmware `firmware/mega2560` (PlatformIO) als Ein-/Ausgabe für Echtzeit und Aufzeichnen: digital, analog (10 Bit → 0…4095), PWM 1 Hz…40 kHz auf den 16-Bit-Timern (Lüfter 25 kHz), bis 8 Servos über Timer 5. Web Serial mit 500000 Baud, gleiche Nachrichten wie WebUSB plus CRC-16 je Rahmen. Board-Profile (Einstellung „Board“ im Modell, INFO meldet das Board), „Arduino verbinden“, Flashen aus der App über den Arduino-Bootloader. Beispiel `schwebekoerper-mega`, Anschlussplan `docs/arduino-mega.md`. Firmware gebaut 7.12.2026 (6ff09a5b: 12,9 KB Flash, 6,3 von 8 KB RAM, davon 3 KB Aufzeichnungspuffer), liegt in der App zum Flashen. **Am Board geprüft 7.12.2026** (`npm run test:hw:mega`, Mega 2560 mit 16U2): Flashen mit Prüfen 4,7 s, Verbinden, A0…A15, LED Pin 13, PWM Pin 11, Servo Pin 9 ohne Last, Aufzeichnen im Ringpuffer, Echtzeit mit Endzeit unbestimmt bis Stopp (LED „L“ blinkt 1 Hz/5 Hz, von Klaus gesehen). Dabei behoben: Die App sendete gleich nach dem Öffnen HELLO und hielt so den Bootloader fest; jetzt meldet sich die Firmware selbst (4cb58021, 0,95 s nach dem Öffnen). Beispiel `mega-blink` |
| Praktikumsmodell als Beispiel (Klaus, 7.12.2026: Modell.slx) | Simulink-Modell aus dem Praktikum | P1 | S | **Erledigt 7.12.2026:** `examples/modelle/praktikum-pid-pt1` blockgetreu (Step, Sum, Gain ×3, Integrator, Derivative, Add mit drei Eingängen, Transfer Fcn, Scope, To Workspace `x`), Parameter aus dem Workspace über `skripte/15-praktikum-pid-pt1`, Test gegen `Feedback`/`LsimResponse` (`test/praktikum-pid-pt1.test.ts`). Dafür Summe mit drittem Eingang (`Vorzeichen3`) |
| Zwei Ribbons „Simulation“ und „Simulation mit Hardware“ (Klaus, 7.12.2026) | Simulink-Tabs SIMULATION / HARDWARE | P1 | S | **Erledigt 7.12.2026:** Ribbon „Simulation“ nur für die Rechnung im Browser (Simulieren, Schritt, Stopp, Gruppe „Zeit und Solver“), Ribbon „Simulation mit Hardware“ mit Echtzeit, Auf Gerät, Aufzeichnen, Stopp, Verbinden/Trennen/Firmware für das Board unter „Zielhardware“, Häkchen „Endzeit unbestimmt (bis Stopp)“ (Standard an, im Modell als `untilStop: false` gespeichert, wenn aus), Speicher und dieselben Felder Zeit/Solver (Stoppzeit gesperrt, solange die Endzeit unbestimmt ist). Geprüft in `e2e-model.mjs` |
| Praktikum DFRS-Strecke am Arduino Mega (Klaus, 7.12.2026) | Simulink Support Package for Arduino | P1 | M | **Erledigt 7.12.2026 (ohne Aufbau geprüft):** `examples/schwebekörper/praktikum-dfrs-strecke` flach auf einer Ebene, Board Mega, Schritt 0,1 s, bis Stopp; Klappe 0°/30°/60°, Tacho nicht ausgewertet (Klaus). Neu dafür: Block „Drehzahl (Pulszähler)“ (IO-Modus 13, Fähigkeit 128; Mega D2, D3, D18…D21 über externe Interrupts, Firmware 85e687a6), mathematische Funktion floor/ceil/round (Data Type Conversion). Tests `praktikum-dfrs.test.ts`, `PulseInTests.cs`, `boards.test.ts`. Am Mega 7.12.2026: Pulszähler an Pin 2 eingerichtet, ohne Signal 0 (Zählen mit Signal und der Aufbau stehen aus); Pulszähler am ESP32-S3 offen |
| Bildexport und Zeichenwerkzeuge in Diagrammen (Klaus, 7.12.2026) | Data Tips, Annotationen, exportgraphics | P1 | M | **Erledigt 7.12.2026:** Scope-Fenster und Skript-Bilder mit derselben Leiste (`ui/draw-tools.ts`): Gerade (Umschalt waagerecht/senkrecht), Tangente mit Glättungsfenster an Griffen (Ausgleichsgerade), Wendepunkt, Schnittpunkte mit Koordinaten und Δ auf der Tangente (T_B), Entf, Strg+Z; im Scope im Modell gespeichert (`window.drawings`). PNG/SVG mit Zeichnungen, Scope hell auf Weiß. `InflectionTangent(y, t, window: …)` in C# mit demselben Verfahren. Tests `drawings.test.ts`, `ControlDelayTests`, Doku-Beispiel, `e2e-drawings.mjs`, Hinweis im Kurs PID/Schwebekörper |
| Plot-Stile (Klaus, 8.12.2026) | `theme`, Stylesheets, Excel-Diagrammvorlagen | P1 | M | **Erledigt 8.12.2026:** Dateiart `*.mpstyle.json` mit Schema (Farben, Linien, Achsen, Schrift, Legende, sichtbare Elemente), Editor mit Formular, Vorschau und JSON, `Plotstyle("…")` und LineSpec `"r--o"` im Skript, Knopf „Stil“ an Skript-Diagrammen und im Scope (im Modell gespeichert), Export mit Stil, drei Beispielstile. Doku `docs/plot-style.md`, Tests `plot-style.test.ts`, `PlotstyleTests`, `e2e-plot-style.mjs` |
| Kennlinie erstellen an realer Hardware (Klaus, 8.12.2026) | – (in MATLAB von Hand per Skript) | P1 | M | **Erledigt 8.12.2026 (ohne Board geprüft, HW-Test ausstehend):** Block „Kennlinie messen“ zwischen Messglied und Stellglied, Doppelklick oder Apps ▸ Kennlinie erstellen; Stufen mit Rückweg, Wartezeit 5·T_Σ oder intelligent gelernt, Grenzen y_Min/y_Max mit Abstand (nicht weiter erhöhen, jenseits sofort sicherer Stellwert); Export CSV, Workspace, Block „Kennlinie“, Umkehrkennlinie, Skript. Beispiel `kennlinie-schwebekoerper` (9.12. ersetzt durch `schwebekörper/kennlinie-luefter`), Doku `docs/kennlinie.md` |
| Ribbon neu aufteilen (Klaus, 8.12.2026) | MATLAB/Simulink-Reiter (SIMULATION, MODELING, FORMAT, HARDWARE, EDITOR, LIVE EDITOR) | P1 | M | **Erledigt 8.12.2026:** Start · Simulation/Modellieren/Format bzw. Editor/Live und Publizieren · Hardware (immer, mit Gruppe Gerät) · Apps · Lernen; jeder Befehl einmal, höchstens 5 Gruppen, Kürzel im Tooltip, eigene Symbole (`ribbon-icons.ts`). Neu im Ribbon: Kopieren, Einfügen, Duplizieren, Signalname, Haltepunkt, Automatisch verlegen, Daten-Inspektor, Diagramme; F5/Umschalt+F5 im Modell. `docs/ribbon-vorschlag.md` |
| Modelleditor: Scrollleisten und Seitengriffe (Klaus, 8.12.2026) | Simulink-Zeichenfläche | P1 | S | **Erledigt 8.12.2026:** Scrollleisten, sobald das Modell (mit Rand) bei diesem Zoom nicht ganz zu sehen ist; Mausrad scrollt senkrecht, Umschalt+Mausrad waagerecht, Strg+Mausrad zoomt (vorher zoomte das Mausrad); Schieber ziehen, Klick in die Leiste blättert; Block, Leitung oder Rahmen am Rand gehalten scrollt mit. Griffe in der Kantenmitte an Blöcken (auch gedreht) und Rechtecken/Bereichen ändern nur Breite oder Höhe. Tests `e2e-panels.mjs` (schwebekoerper-mega), `e2e-block-frame.mjs` |
| Formelsatz in Diagrammbeschriftungen (Klaus, 8.12.2026) | Interpreter (tex, latex, none) | P1 | M | **Erledigt 8.12.2026:** eigener kleiner Setzer `ui/mathtext.ts` (Boxen mit Breite, Höhe und Tiefe, gezeichnet mit den Befehlen von `Ctx2D`), darum sehen Canvas und SVG-Export gleich aus. TeX als Vorgabe (griechische Buchstaben, Zeichen wie `\cdot`, `\infty`, `\leq`, `x^2`, `x_{max}`, `\bf`, `\it`, `\color`), LaTeX in `$…$` (zusätzlich `\frac`, `\sqrt[n]`, `\dot`, `\ddot`, `\hat`, `\bar`, `\vec`, `\tilde`, `\mathrm`, Funktionsnamen, Abstände, verschachtelte Indizes). `Title`/`XLabel`/`YLabel`/`Text` mit `interpreter:`, `Legend(…, "Interpreter", "latex")`, neu `Sgtitle`. Ränder und Legendenzeilen wachsen mit hohen Beschriftungen; Text ohne Sonderzeichen wird wie vorher gezeichnet. Scope und Daten-Inspektor setzen Signalnamen mit TeX, der Index gilt dort fürs ganze Wort (`q_zu`). Unbekannte Befehle bleiben sichtbar. Tests `mathtext.test.ts`, `plot-render.test.ts`, Doku-Beispiel |
| STM32-Firmware (STM32G431, Klaus 8.12.2026: statt Nucleo-H743) | STM32 Support Package | P2 | L | Protokoll ist transportunabhängig. Ziel ist ein günstiges STM32G431-Board (128 KB Flash, 32 KB RAM, USB-FS ohne Quarz über HSI48 + CRS, FDCAN). Referenz ist Klaus' eigenes Board HSOS_MiniG431 (STM32G431CBU, USB an PA11/PA12, PB8 ist BOOT0 und zugleich FDCAN1_RX, TX an PB9; keine BOOT0-Taste), daneben günstige Boards wie das WeAct G431 Core. Gleicher Kern und Protokoll v1 über WebUSB. **Flashen aus der App** wie bei ESP32 und Mega direkt aus dem Browser: über den ROM-Bootloader des G431 (USB-DFU, DfuSe) per WebUSB. Auf dem MiniG431 kommt die erste Firmware per SWD (STDC14, STM32CubeProgrammer) oder über eine BOOT0-Brücke aufs Board. Danach geht es in den Bootloader per Befehl aus der laufenden Firmware (Option-Bytes nSWBOOT0 = 0 und nBOOT0 setzen bzw. Sprung in den System-Speicher). Boards wie das WeAct G431 Core haben eine BOOT0-Taste. Firmware unter `firmware/stm32g431` (Klaus 8.12.2026). Windows: Der ROM-Bootloader braucht für WebUSB einmalig WinUSB als Treiber (Zadig). **Gebaut 8.12.2026 (ohne Board geprüft):** Firmware für beide Boards auf rto5s (Submodul), Bootloader per Sprung in den System-Speicher nach Neustart, Flashen aus der App über DfuSe (`web/src/hw/dfuse.ts`), Board-Profile in der App. **HW-Test bestanden 8.12.2026 am WeAct G431 Core:** WebDFU aus der App, Bootloader-Sprung per Befehl, Selbst-Neustart nach dem Flashen, LED, ADC, PWM; dazu der IO-Monitor im Tab „Gerät“ (Pins ohne Modell). Offen: HSOS_MiniG431, Servo, Modell auf dem Gerät (`firmware/README.md`) |
| Bytecode-VM für eigene C#-Blöcke auf dem Gerät | – | P2 | L | Nach dem Muster der rto5s-SPS. **Erledigt**, mit eigenen Methoden |
| Ausführungszeit-Messung (Task-Überlauf) | Profiling in External Mode | P2 | S | **Erledigt 6.12.2026:** Statuszeile zeigt die Rechenzeit je Schritt, das Maximum des Laufs und die Auslastung der Schrittweite in Prozent, beim Stopp im Log. Das Gerät hält bei 20 Überläufen (über 90 %) in Folge an |
| Firmware aus der App installieren (Klaus, 6.12.2026) | Thonny, Arduino-IDE | P1 | M | **Erledigt 6.12.2026:** Dialog „Firmware installieren“ flasht über Web Serial und den ROM-Bootloader (eigener kleiner Flasher, `src/hw/esp-flasher.ts`), Fassung im INFO-Rahmen, Hinweis auf neuere Firmware beim Verbinden, Neustart in den Bootloader per Befehl (Update ohne Tasten). Getestet mit nachgebildetem Bootloader (`test/e2e-firmware.mjs`) und am Board (`npm run test:hw:flash`: Erstinstallation 5,6 s, danach Update ohne Tasten; vorher trennt die Firmware USB, damit der Rechner neu aufzählt) |
| Hardware-Test am Board | – | P1 | S | **Erledigt 6.12.2026:** `npm run test:hw` (Info, Pins, IO, Zeitlimit, Aufzeichnung, Ringpuffer, Modell mit Tune und Rechenzeit, Watchdog, C#-Bytecode), ohne Klick |

## Phase 7: Lehrwerkzeuge (P2)

| Feature | Vorbild | Prio | Aufwand | Anmerkung |
|---|---|---|---|---|
| Systemidentifikation aus Messdaten | `tfest`, `procest`, System Identification App | P1 | M | PT1/PT2/PT1Tt aus Sprungantwort anpassen, T_E/T_B per Wendetangente (Küpfmüller) für die Schwebekörper-Strecke; zusammen mit Phase 6 der Laborklassiker. **Erledigt 6.12.2026** (`Api/Ident.cs`): `IdData` (auch aus „To Workspace“, Arbeitspunkt Y0/U0), `Procest` mit P1…P3, D, U, I, Z (Startwerte aus T<sub>E</sub>/T<sub>B</sub>, Levenberg-Marquardt auf den Ausgangsfehler), `Tfest` (Zustandsvariablenfilter als Start, stabil, Totzeit fest oder geschätzt), `Compare` mit Fit in %. Geprüft an simulierten Messungen mit Rauschen (`IdentTests.cs`), Beispiele in `docs/script-api.md`. App mit Oberfläche und zeitdiskrete Modelle (`Arx`, `Oe` …): **erledigt 8.12.2026** (siehe Abschnitt Systemidentifikation unten) |
| Live-Skripte: Text, Formeln, Code und Diagramme in einem Dokument | Live Editor (`.mlx`) | P2 | L | Für Übungsblätter und Laborberichte. **Erledigt 8.12.2026:** reiner Text statt `.mlx`: Kommentare am Abschnittsanfang werden Text (Absätze, Listen, fett/kursiv, `$…$`/`$$…$$` mit dem eigenen Formelsatz als SVG). „Live-Skript“ zeigt je Abschnitt Text, Code, Ausgabe, Diagramme und Fehler; die Zuordnung kommt aus Zeilenmeldungen von `RunLive` (`src/script/live.ts`, `test/live.test.ts`, Beispiel in `docs/script-api.md`) |
| Aufgaben mit automatischer Prüfung | MATLAB Grader | P2 | M | Erwartete Kennwerte (z. B. Phasenreserve ≥ 45°) prüfen. **Erledigt 8.12.2026:** `Check`, `CheckNear` (Toleranz 1e-4 wie Grader, auch Vektoren), `CheckRange`, `CheckSummary` (`Api/Grader.cs`). Jede Prüfung schreibt ✓/✗ mit Grund, am Laufende die Bilanz „N von M bestanden“; Live-Skript und Bericht heben die Zeilen farbig hervor (`GraderTests.cs`, `test/live.test.ts`, Beispiel in `docs/script-api.md`) |
| **Lernsystem mit Kursen** (Klaus, 5.12.2026) — **erledigt** | MATLAB/Simulink Onramp | P1 | L | Eigene Gestaltung und eigene Inhalte. Reiter „Lernen“ mit Kursübersicht und Fortschritt, Lernpanel rechts (Text, Aufgabe, Prüfen/Hinweis/Lösung), gearbeitet wird im echten Editor, Command Window und Modelleditor. Kurse als `kurs.json` + Markdown, eingebaut oder im Projekt unter `kurse/`. Prüfungen deklarativ (Workspace, Ausgabe, Diagramme, Blöcke, Leitungen, Simulationsergebnis, Gerätebild), Fortschritt im Browser mit Export. Fertig: C# für MATLAB-Umsteiger, Regelungstechnik im Skript, Einstieg Modelleditor, Regelkreis & PID mit Lehrstrecken, ESP32 (Board-Schritte freiwillig). Siehe `docs/lernsystem.md` |
| Teilen per Link, Export als HTML/PDF-Bericht | `publish` | P2 | M | **Erledigt 8.12.2026:** Publish baut den Bericht aus denselben Abschnitten wie das Live-Skript (Diagramme als SVG, eine Datei ohne Abhängigkeiten, Druck-CSS), „Drucken/PDF“ über den Druckdialog. „Link teilen“ (Skript und Modell, wie mit Klaus am 6.12. vereinbart): Inhalt komprimiert (deflate-raw, base64url) im URL-Fragment `#/teilen?d=…`, das der Browser nicht an den Server schickt. Beim Öffnen erscheint die Datei als ungespeicherte Kopie, Speichern legt sie im Projektordner ab. Links über 32 KB lehnt die App mit Hinweis ab (`src/project/share.ts`, `test/share.test.ts`) |
| Zustandsautomaten-Block | Stateflow (Teilmenge) | P3 | L | Für Ablaufsteuerungen. **Erledigt 8.12.2026** (Block `StateChart` „Zustandsautomat“, `Simulation/StateChart.cs`, Doku `docs/zustandsautomat.md`): Diagramm als Text mit Zuständen, `entry`/`during`/`exit`, Übergängen `A -> B [Bedingung] { Aktion }`, lokalen Daten, `after`/`before`/`et`; Aktionen in C# (Roslyn). Ein Übergang je großem Schritt, Priorität nach Reihenfolge; in Zwischenstufen des Solvers bleiben die Ausgänge stehen. Beispiel `modelle/heizung-zustandsautomat`, `StateChartTests` (7). Offen: Hierarchie, parallele Zustände, Ereignisse, grafischer Editor, Lauf auf dem Gerät (braucht Firmware mit Mehrfachausgängen und Großschritt-Kennung) |
| Physikalische Modellierung (akausal) | Simscape | P3 | L | Sehr aufwendig, eventuell nur fertige Komponenten. **Neu 8.12.2026:** eigene Phase 8 (siehe unten); erledigt 8.12.2026: Grundlagen Elektrik/Mechanik, Mehrkörper 3D, Hydraulik, Antriebsstrang |

## Zweites Vorbild: WinFACT BORIS

WinFACT mit dem Simulationssystem BORIS (Ingenieurbüro Dr. Kahlert) ist in der deutschsprachigen Regelungstechnik-Lehre
verbreitet und ist das zweite Vorbild neben MATLAB/Simulink (Klaus, 5.12.2026). Wo BORIS lehrnäher ist als Simulink, folgen wir BORIS.
Quellen: [BORIS](https://www.kahlert.com/engl/simulationssystem-boris/), [WinFACT 10](https://www.kahlert.com/winfact-10/),
[Kurzdokumentation](https://www.kahlert.com/web/download/kurzdoku6.pdf).

### Blöcke aus BORIS, die Simulink so nicht hat

| Block | Prio | Anmerkung |
|---|---|---|
| **PTn-Glied**, parametrierbar über Kennwerte | P1 | **Erledigt.** Bildet die Schwebekörper-Strecke besser ab als die Küpfmüller-Näherung |
| **PT1T2-Glied**, **PT2 mit D und ω0** | P1 | Standardstrecken ohne Umweg über Transfer Fcn. **Erledigt** |
| **Zwei-/Dreipunktglied mit Hysterese**, Vorlastkennlinie | P1 | Schaltende Regler. **Erledigt** |
| **Stellglied Typ I/II** (Anstiegsbegrenzung bzw. konstante Stellgeschwindigkeit) | P1 | Motorstellglied, Dreipunkt-Schrittregler. **Erledigt** |
| **Vergleichsglied** (Soll − Ist mit festen Vorzeichen) | P1 | Verhindert das vergessene Minus in der Rückführung. **Erledigt** |
| **Benutzerdefinierte Kennlinie** | P1 | Das Kennlinienglied. **Erledigt** |
| **Anzeigen**: Analog-/Digitalanzeige, Bargraph, Statusanzeige (LED), Oszillograph, FFT-Senke | P1 | Teil der Dashboard-Blöcke in Phase 5. **Erledigt:** Zahl, Bargraph, Lampe, FFT-Senke, Scope |
| Allpass Typ I/II, Lead-/Lag-Glied | P2 | **Erledigt 8.12.2026** (nur Simulation, `BorisBlocks.cs`, `test/boris-bloecke.test.ts`) |
| Asymmetrisches PT1 (verschiedene Zeitkonstanten für Auf- und Abwärts) | P2 | Temperaturstrecken. **Erledigt 8.12.2026** (nur Simulation, `BorisBlocks.cs`, `test/boris-bloecke.test.ts`) |
| Industrie-PID-Regler als Bedienblock (Hand/Automatik, Sollwert, Anzeige) | P2 | **Erledigt 8.12.2026** (nur Simulation, `BorisBlocks.cs`, `test/boris-bloecke.test.ts`): Sollwert, Betriebsart und Handwert lassen sich während des Laufs ändern (Tune), Umschalten stoßfrei, Anti-Windup, D am Istwert, Wirkungssinn. Das Symbol zeigt A/H und w; eine eigene Bedienoberfläche gibt es nicht |
| Fahrkurve / Sollwertgenerator | P2 | Stückweise Sollwertprofile, deckt sich mit dem Signal Editor. **Erledigt** durch den Block „Signalverlauf“ und die App Signal Editor, kein eigener Block |
| Digitalbausteine: RS/D/JK-Flip-Flop, Monoflop, Zähler, universeller Logikbaustein mit Wahrheitstabelle | P2 | Für Steuerungstechnik. **Erledigt 8.12.2026** (nur Simulation, `BorisBlocks.cs`, `test/boris-bloecke.test.ts`). Dazu **19.12.2026** TON, TOF, TP, Flankenerkennung (R_TRIG/F_TRIG) und die Zähler CTU, CTD, CTUD nach IEC 61131-3 (nur Simulation, `IecBlocks.cs`, `test/iec-bausteine.test.ts`). Offen: auf dem Gerät (Firmware `mp_model.c`) |
| Steuerbares Abtast-/Halteglied, Analog(um)schalter, Statistik, Extremwert | P2 | **Erledigt 8.12.2026** (nur Simulation, `BorisBlocks.cs`, `test/boris-bloecke.test.ts`); Umschalter gab es schon („Umschalter“, „Handschalter“, „Mehrfachschalter“) |

### Bedienung und Funktionen aus BORIS

| Feature | Prio | Anmerkung |
|---|---|---|
| Parameter während der Simulation ändern, Endlos- und Echtzeit-Simulation | P1 | Gleiches Bedienkonzept für Simulation und Hardware. **Erledigt** (Tune, Variable Value, Stoppzeit inf) |
| Warnung bei offenen Blockeingängen | P1 | Klein, hilft Studierenden sofort. **Erledigt** |
| Block per Drag &amp; Drop in eine bestehende Verbindung einfügen | P1 | Editor. **Erledigt** |
| Einzelschritt, Haltepunkte, aktuelle Ausgangswerte an den Blöcken anzeigen | P2 | Signalfluss Schritt für Schritt nachvollziehen. **Erledigt 8.12.2026:** Einzelschritt und Werte an den Ausgängen gab es schon; neu sind bedingte Haltepunkte an Signalen (`> 0,5`, `<= -1`, gespeichert an der Leitung) und „Bis Haltepunkt“, das anhält, sobald eine Bedingung wahr wird (`src/engine/breakpoints.ts`, `test/breakpoints.test.ts`) |
| Bode-Plotter am Modell (Frequenzgang durch Sinus-Anregung messen) | P2 | Ergänzt die Linearisierung aus Phase 3, geht auch an der echten Strecke. **Erledigt 8.12.2026** im Modell: `Frestimate(modell, eingang, ausgang, w)` wie `frestimate` mit Sinus-Folge, Ergebnis `Frd` für `Bode(H, G)`; stimmt bei linearen Modellen mit `Linearize` überein (`src/engine/frestimate.ts`, `test/frestimate.test.ts`, Beispiel in `docs/script-api.md`). Offen: an der echten Strecke über das Gerät |
| Batch-Betrieb und Parameteroptimierung nach Gütekriterium (ISE, ITAE) | P2 | Entspricht `Sim` mit Parametern plus `fminsearch`. **Erledigt 8.12.2026:** mit `Fminsearch` und `Sim("modell", ("Regler.Kp", …))`, Beispiele ISE (Übertragungsfunktion) und ITAE (Modell im Batch) in `docs/script-api.md` |
| GUI-Block: Bedienoberflächen und 2D-Animationen der Anlage (Tank mit Füllstand, Schwebekörper im Rohr) | P2 | Teilweise erledigt 6.12.2026: Animationsfläche, `Interact`/`Live` in Skripten und das Tutorial „Regelungstechnik-Labor“ mit allen 35 rt_labor-Versuchen ([tutorial.md](tutorial.md), [animation.md](animation.md)). Alle Versuche rechnen nur mit Blöcken und der allgemeinen API (schrittweise Simulation `Start`/`Advance`, `Show(m)`, neuer Block „Mathematische Funktion“ auch in der Firmware). Offen: Block „Animation“ im Modell |
| Systemzustand speichern und laden | P3 | **Erledigt 8.12.2026** (`Simulation/SimState.cs`): Endzustand mit Zeit, kontinuierlichen Zuständen und Speicher aller Blöcke (aus den Feldern der Blöcke gelesen, also auch Totzeit-Puffer, Zufallsgenerator, Zustandsautomat und eigene C#-Blöcke); Laden prüft Schrittweite, Blöcke und Zahl der Zustände, Parameter kommen aus dem Modell. Weiterrechnen ergibt bitgenau den Lauf am Stück (rk4, Euler, ode45). Skript: `("SaveFinalState", true)`, `r.FinalState`, `("InitialState", x)`, `x.Save`/`SimState.Load` (`.simstate.json`). Modelleditor: Felder „Endzustand“ und „Anfangszustand“ (Workspace-Variablen). `SimStateTests` (7), `sim-script.test.ts`, `e2e-model.mjs`, Beispiel in `script-api.md`. Offen: Zustand vom Gerät holen |
| Fuzzy-Regler | P3 | Falls in der Lehre gebraucht. **Erledigt 8.12.2026** (Mamdani, Doku `docs/fuzzy.md`): Rechenkern `Shared/FuzzyCore.cs`, im Skript `Fis` wie `mamfis`/`addInput`/`addMF`/`addRule`/`evalfis`/`plotmf`/`gensurf`, dazu `Evalmf`, `Trimf`, `Defuzz`; Block „Fuzzy-Regler“ (`FuzzyLogic`) mit demselben Textformat, Ports aus den `input`/`output`-Zeilen. 13 Zugehörigkeitsfunktionen, and/or/Implikation/Aggregation, fünf Defuzzifizierungen, Regelgewichte, „not“. `FuzzyTests` (10), Blockvariante in sim-blocks. Offen: Sugeno, Lauf auf dem Gerät, grafischer Regeleditor |
| Feldbus/OPC UA/Modbus | P3 | Unser Weg ist WebUSB; im Browser nur über ein Gateway möglich. **Ausnahme 8.12.2026:** CAN über USB-Adapter (CANable) per WebUSB/Web Serial, Phase 8 |

Die Analysemodule LISA (Messcursor, Suche nach Zeit- und Amplitudenwerten, Wurzelortskurve mit K-Anzeige), IDA (Identifikation mit
automatischer Ordnung und Totzeit), RESY (Regelkreis-Kennwerte) und SUSY (Zustandsraum, Riccati, Polvorgabe) decken sich mit
Phase 2, 3 und 7 und sind dort einsortiert.

## Bewusst nicht geplant

C-Codegenerierung mit Compiler (ersetzt durch generische Firmware und VM), Festkomma-Datentypen, Data Dictionary,
Requirements/Verifikations-Toolboxen, Fach-Toolboxen (Aerospace, HDL, Vehicle) und ein MATLAB-Sprachinterpreter.

## Vorgeschlagene Reihenfolge

1. Phase 1, beginnend mit dem Simulationskern in C#; danach Workspace-Parameter, To Workspace, Vektorsignale, Abtastzeiten und ode45 direkt im neuen Kern
2. Phase 2 P1 (PID-Entwurf, Totzeit, `lqr`/`place`) und Phase 3 (`Sim`, Linearisieren)
3. Phase 5 P1-Blöcke und BORIS-P1-Blöcke inkl. Dashboard und Lehrstrecken
4. Phase 6 (Hardware-Blöcke, generische Firmware), danach Systemidentifikation aus Phase 7
5. Control System Designer (interaktiv), Phase 4 Rest, danach `.m`-Import
6. Übrige P2/P3

Stand 6.12.2026: Punkt 1 ist weitgehend erledigt, aus Punkt 3 und 4 die BORIS-Blöcke, Anzeigen, generische Firmware und die VM. Als Nächstes (Klaus, 6.12.2026): Phase 3 `Sim("modell", params)` und Linearisieren, danach `pidtune` und der interaktive Reglerentwurf.

Stand 8.12.2026: Punkte 1 bis 5 sind weitgehend erledigt (Reste stehen in den Zeilen, z. B. Gauge-Block, `OutputDelay`), aus Punkt 6 die meisten P2/P3-Zeilen. Danach folgte die Reihenfolge von Klaus im Abschnitt „Nachträge 8.12.2026: Erweiterungen“ bis einschließlich Phase 8 (Physik und CAN). Was offen bleibt, steht jeweils in den Zeilen (Hardwaretests: CANable, HSOS_MiniG431, Servo am Gerät, IMU).

## Offene Fragen

- ~~Wird `.mat`-Import gebraucht, oder reicht CSV?~~ CSV reicht, kein `.mat` (Klaus, 5.12.2026). Umgekehrt am 8.12.2026: einfacher `.mat`-Import mit der Workspace-Datei, siehe Nachträge.

## Nachträge 8.12.2026: Plot-Animation, Versuchsbereich, Workspace aus Tutorials, Apps

| Funktion | MATLAB | Stand |
|---|---|---|
| Grafikobjekte für Animationen | `patch`, `hgtransform`, `makehgtform`, `animatedline`, `addpoints`, `drawnow`, `pause` | **Erledigt 8.12.2026:** `Patch` (Füllung, Rand, Deckkraft), `Hgtransform` (verschachtelt, `Matrix`, `Visible`) mit Kindern `Patch`/`Plot`/`Text`/`Animatedline`, `Makehgtform` (translate, scale, x/y/zrotate), `Animatedline` mit `AddPoints`/`ClearPoints`/`maxPoints`, `Drawnow` schickt im Skript-Editor gedrosselt Zwischenstände, `Pause`. Gezeichnet zweidimensional. Beispiel `skripte/16-segelboot-plot`. Offen: 3D, `Faces`/`Vertices`-Form von patch, Farbverläufe |
| Versuchsbereich im Skript-Editor | Live Scripts mit Bedienelementen, Animationen | **Erledigt 8.12.2026:** eine Komponente für Tutorial und Editor (`experiment/session.ts`, `area.ts`); `Live`, `Strip` und `Scene` laufen auch neben dem Skript, Stopp-Taste hält Live an, der nächste Lauf beendet ihn |
| Workspace aus Tutorials übernehmen | (MATLAB Live Scripts teilen den Workspace) | **Erledigt 8.12.2026:** Knopf „Workspace konservieren und zurück zu MatPerfekt“ im Tutorial: Skript als `<id>.cs`, übertragbare Variablen (Zahlen, bool, string, Vektoren, Matrizen, Tf/Ss, Signale, Simulationsergebnisse) im Workspace, die übrigen mit Typ als Hinweis |
| Workspace speichern und laden | `save`, `load`, `S = load(…)`, `.mat` lesen | **Erledigt 8.12.2026:** `Save("datei"[, "x", …])`, `Load("datei"[, …])` mit Ergebnis `Struct`, Befehlsform `save versuch u y`/`load dryer`; Workspace-Datei `*.mpws` (JSON, lange Zahlenreihen Base64), dasselbe Format wie „Workspace konservieren“; neuer Typ `Struct` (geschachtelt, Arrays). `.mat` Level 5 (v6/v7, komprimiert) wird in der Web-App übersetzt (`web/src/script/mat-file.ts`): double, single, Ganzzahlen, logical, komplex, char, struct, cell, sparse; Objekte (iddata) und Funktionshandles mit Hinweis übersprungen, v7.3 mit Meldung abgelehnt. Knöpfe „Speichern…“/„Laden…“ über der Variablentabelle, Doppelklick im Explorer zeigt den Inhalt und fragt vor dem Ersetzen. Tests `WorkspaceFileTests` (6), `mat-file.test.ts` (17, Testdateien selbst erzeugt mit `tests/matlab-vergleich/mat_fixtures.m`), `e2e-csharp.mjs`, Beispiele in `docs/script-api.md`. Offen: `.mat` schreiben (nicht geplant) |
| Apps-Reiter | Reiter „Apps“ (App-Galerie) | **Erledigt 8.12.2026:** Liste `{id, Titel, Symbol, start()}` in `workspaces/apps.ts`; PID Tuner und SISO-Tool mit Auswahl der Strecke (Workspace oder Reglerblock), Regelungstechnik-Labor im neuen Tab. Anfangs deaktiviert mit „folgt“: Signal Editor als eigene App (Block „Signalverlauf“ gibt es), `.m`-Import. **Signal Editor aktiv 8.12.2026:** wählt einen Block „Signalverlauf“ im offenen Modell oder fügt einen ein und zeigt die Zeichenfläche (`e2e-apps.mjs`). **Systemidentifikation aktiv 8.12.2026:** Auswahl IdData oder zwei Signale, startet `SystemIdentification(…)` (`e2e-apps.mjs`). **MPC Designer 8.12.2026:** Strecke aus dem Workspace, startet `MpcDesigner(…)`. **.m-Import aktiv 8.12.2026.** Dazu der System-Analysator. Alle Apps sind damit aktiv |

## Nachträge 8.12.2026: Erweiterungen auf Wunsch von Klaus

Reihenfolge (Klaus, 8.12.2026): Tutorial-Umbau → `.m`-Übersetzer → Systemidentifikation → Sensorfusion & Zustandsschätzung
→ MPC → C#-Funktionsblock → übrige P2/P3 → Phase 8 (physikalische Modellierung & CAN).

### Erledigt 9.12.2026 (Klaus, 8.12.2026 abends): Neueste Firmware ist Pflicht, auf allen Boards gleich

Keine Rückfälle für ältere Firmware. Meldet ein Gerät (ESP32-S3, STM32G431, Arduino Mega) eine andere Fassung als die
mitgelieferte, fordert die App einheitlich zum Update auf (ein Dialog, Knopf „Firmware aktualisieren“ startet den Flash-Weg
des Boards) und erlaubt Echtzeit, Auf Gerät, Aufzeichnen und IO-Monitor erst danach. Die Prüfung an einer Stelle
(heute: Warnung in `web/src/ui/monitor.ts`, dazu Zweige wie `OLD_FIRMWARE`, `NO_MODELS`, Board ohne Angabe = ESP32-S3).
Regel auch in CLAUDE.md. Tests: je Board „alte Fassung → Update-Aufforderung“. Für die Mega-PWM (Frequenz 0 = Arduino-Standard)
gibt es bereits keinen Rückfall: Mega bitte mit Firmware 267ba2a3 neu flashen.

### Erledigt 9.12.2026 (Klaus, 9.12.2026): Startfenster, Blocknamen optional

- **Startfenster** beim Start (`web/src/ui/start-window.ts`): RT-Labor, Lernprogramme, Direkt zur Oberfläche, Beispielordner
  (schreibgeschützt), Beispiele in einen Arbeitsordner kopieren. Häkchen „Beim nächsten Start wieder anzeigen“ im Browser
  gespeichert, wieder aufrufbar über **Ansicht ▸ Seiten ▸ Startseite**. Die Ribbon-Gruppe „Beispiele“ entfällt.
  Test: `web/test/e2e-start-window.mjs`.
- **Blocknamen sind keine Pflicht:** leer gelassen zeigt der Block keine Beschriftung (`hideName`), intern bleibt die
  Kennung für Leitungen, Skripte und Parameter. Lange Namen wachsen vom Block weg (über dem Block nach oben, darunter nach
  unten), lange Teilwörter werden zusätzlich nach Silben getrennt. Tests: `model-io.test.ts`, `wrap-text.test.ts`, `e2e-model`.
- **Schwebekörper-Ordner** `examples/schwebekörper`: vorhandene Schwebekörper-Beispiele dorthin, neu `handbetrieb`
  (Schieber Lüfter/Klappe, Abstand y live), `kennlinie-luefter`, `kennlinie-klappe` und die Skript-Vorlage `auswertung.cs`
  (Verlauf, Sprungantwort mit T_E/T_B, Kennlinien mit Streubalken). Pins und Umrechnungen wie die DFRS-Strecke.
  Test: `web/test/schwebekoerper-beispiele.test.ts`. **HW-Test ausstehend.**

### Systemidentifikation: Lehrkern der System Identification Toolbox (P1, L)

Klaus: „Lücken bei System Identification Toolbox schließen.“ Erweitert den Punkt aus Phase 7.

| Bereich | MATLAB | Umfang |
|---|---|---|
| Daten | `iddata`, `detrend`/`retrend`, `idfilt`, `resample`, `merge`, Teilbereiche | `IdData` mit Ts, Ein-/Ausgängen, Namen, Einheiten; Offset/Trend entfernen und zurückrechnen, filtern, umtasten, Versuche zusammenfassen |
| Testsignale | `idinput` | PRBS, Zufallssignal (RGS), Sinus-Mix; Sprung- und Chirp-Versuche |
| Nichtparametrisch | `impulseest`, `spa`, `etfe`, `step` aus Daten, `xcorr` | Impuls- und Frequenzgang aus Daten, Kreuz- und Autokorrelation |
| Parametrisch | `arx`, `armax`, `oe`, `bj`, `n4sid`, `ssest`, `tfest`, `procest`, `greyest` | zeitdiskret und -kontinuierlich, mit Totzeit; Prozessmodelle P1D/P2D/P1DZ/PTn mit T<sub>E</sub>/T<sub>B</sub>; Grey-Box light (Ss mit eigener Parametrisierung) |
| Rekursiv | `recursiveARX`, RLS | auch als Block für Online-Identifikation auf dem Gerät |
| Validierung | `compare`, `resid`, `predict`/`forecast`, `aic`, `fpe`, `present` | Fit in % (NRMSE), Residuen-Weißheitstest, k-Schritt-Vorhersage, Parameter mit Unsicherheit |
| Fenster | System Identification App | Messdaten aus Scope/To Workspace oder CSV, mehrere Modellstrukturen vergleichen, Übernahme als Block oder Code; App-Eintrag im Reiter „Apps“ |

Tests: MATLAB-Doku-Beispiele nachgebildet (synthetische Daten ähnlich `dryer2`), MATLAB-Vergleich, falls die Toolbox lokal vorhanden ist.

**Erledigt 8.12.2026:** Block „Online-Identifikation (RLS)“ (`RecursiveArx`, nur Simulation; auf dem Gerät fehlen Vektorsignale, `RecursiveArxBlockTests`); `Api/Ident.cs`, `IdentData.cs`, `IdentPoly.cs`, `IdentValidate.cs`, `IdentApp.cs`, `Random.cs`; Tests `IdentDiscreteTests`, `IdentAppTests`, 31 Aufgaben in `MatlabVergleichTests.Ident.cs` gegen R2025b; Anleitung mit Beispielen in `docs/systemidentifikation.md`.

**Offen (Klaus 8.12.2026: „Verschiebe die SysId-App auf später“): Systemidentifikations-App in der Art der System Identification App.** Geplanter Umfang:
- **Datensätze:** mehrere Datensätze nebeneinander (aus Workspace, „To Workspace“, CSV, `.mpws`/`.mat`), je mit Ts, Ein-/Ausgängen, Namen und Einheiten; Schätz- und Validierungsdaten wählbar
- **Vorverarbeitung:** Offset/Trend entfernen, Bereich wählen (im Diagramm ziehen), filtern, umtasten, Datensätze zusammenfassen; jeder Schritt erzeugt einen neuen Datensatz
- **Schätzer:** Prozessmodelle (P1D … P3DZ mit T<sub>E</sub>/T<sub>B</sub>-Startwerten), `tfest`, `arx`, `oe`, `armax`, `bj`, `n4sid`/`ssest`, Impuls- und Frequenzgang aus Daten; Ordnungen und Totzeit in Formularen
- **Vergleich:** Modellliste mit Fit in %, Überlagerung im Diagramm (`compare`), Residuen, Frequenzgang, Pol-/Nullstellen
- **Export:** Modell in den Workspace, als Block ins offene Modell, als C#-Code für das Skript
- **Beispieldaten:** eigene, selbst erzeugte Datensätze im Repo (z. B. Schwebekörper, Trockner-ähnliche Strecke); MATLABs `dryer.mat` nur lokal zum Vergleich, nie im Repo oder in `dist`

### Sensorfusion & Zustandsschätzung (P1, M)

Klaus: „Lücke bei Sensor Fusion and Tracking Toolbox schließen“. Lehrkern, ohne Radar und Mehrziel-Tracking.

| Bereich | MATLAB | Umfang |
|---|---|---|
| Schätzer aus der Control System Toolbox | `kalman`, `estim`, `lqg` | stationärer Kalman-Filter, Beobachter-Ss, LQG-Regler |
| Filterobjekte | `trackingKF`, `trackingEKF`, `trackingUKF` | `KalmanFilter`, `ExtendedKalmanFilter`, `UnscentedKalmanFilter` mit `Predict`/`Correct` |
| Komplementärfilter, IMU-Lage | `complementaryFilter`, `imufilter`, `ahrsfilter` | Quaternion-Lage aus Beschleunigung und Drehrate, z. B. ESP32 mit I2C-IMU (MPU6050/BMI160), Hardwaretest ausstehend |
| Blöcke | Kalman Filter, State Estimator | „Kalman-Filter“ (zeitdiskret, linear) und „Beobachter (Luenberger)“ |

Beispiele: verrauschte Füllstands-/Schwebekörpermessung filtern, Lageschätzung. Tests gegen nachgebildete Doku-Beispiele.

**Erledigt 8.12.2026:** `Api/Estimation.cs` (Kalman, Estim, Lqg, Lsim für mehrere Ein-/Ausgänge; `Ss` dafür mit B n×m, C p×n), `Api/Filters.cs` (KalmanFilter, ExtendedKalmanFilter, UnscentedKalmanFilter, ComplementaryFilter, ImuFilter, Quaternion), Blöcke „Kalman-Filter“ und „Beobachter (Luenberger)“ (nur Simulation, Vektorsignale fehlen auf dem Gerät). Tests `EstimationTests`, `EstimatorBlockTests`, 26 Aufgaben im MATLAB-Vergleich; Anleitung `docs/zustandsschaetzung.md`. Offen: IMU am ESP32 mit echtem Sensor (Hardwaretest), AHRS mit Magnetometer.

### MPC: Model Predictive Control Toolbox (P2, L)

Klaus: „Model Predictive Control Toolbox mit in die Roadmap aufnehmen!“ Baut auf Ss, Identifikation und Kalman-Filter auf.

- Skript-API `Mpc(plant, Ts, p, m)` mit Gewichten (`Weights.OV/MV/MVRate`), Grenzen (MV/OV/MVRate min/max), `Sim`, `Mpcmove`, `Review`
- QP-Löser in eigenem C# (aktive Mengen, deterministisch); linear, Standard-Beobachter wie in MATLAB (Kalman)
- Block „MPC-Regler“ im Modell (Browser), später ggf. explizites MPC oder kleiner QP auf dem ESP32
- Fenster wie der PID Tuner: Horizonte, Gewichte, Beschränkungen, Simulation
- Tests: MATLAB-Doku-Beispiele nachgebildet, MATLAB-Vergleich

**Erledigt 8.12.2026:** `Quadprog` (eigener Löser nach Goldfarb/Idnani, 9 Aufgaben im MATLAB-Vergleich gegen `quadprog`), `Mpc` mit `Move`/`Sim` (Eingrößenfall; Gewichte als `OutputWeight`/`RateWeight`/`InputWeight`, Grenzen `UMin`…`YMax`, y weich), Block „MPC-Regler“ (Bibliothek „Diskret“, nur Simulation) und App „MPC Designer“ (`MpcDesigner(G)`). Gemeinsamer Rechenkern `Shared/MpcCore.cs`. Tests `MpcTests`, `MpcBlockTests`, `MpcAppTests`, `e2e-apps.mjs`; Anleitung `docs/mpc.md`. Die MPC Toolbox ist lokal nicht installiert: geprüft werden Eigenschaften statt Zahlen. Offen: mehrere Ein-/Ausgänge, Messgrößen-Störmodell wählbar, `Review`, MPC auf dem Gerät.

## Phase 8: Physikalische Modellierung (akausal) & CAN (P2, XL)

Klaus, 8.12.2026: Simscape ganzheitlich, weil in der Lehre Landmaschinen mit Antriebsstrang, Mehrkörper und Hydraulik
entworfen werden und das Formula-Student-Team seinen Rennwagen damit steuert; dazu CAN-Bus.

### Akausaler Kern

- Komponenten mit Fluss- und Potentialgrößen (Through/Across) und Erhaltungsports; Netzwerk → DAE
- Index-Reduktion (Pantelides, Dummy Derivatives), impliziter Löser (BDF, ähnlich ode15s/IDA), Ereignisse
- Kopplung mit kausalen Blöcken über Wandler wie der PS-Simulink-Converter
- Domänen in dieser Reihenfolge (Klaus: „Erst Mehrkörper, dann Hydraulik, dann Antriebsstrang“):
  1. Grundlagen Mechanik (rotatorisch, translatorisch) und Elektrik als Basis
  2. Mehrkörper 3D (Starrkörper, Gelenke, 3D-Ansicht, CAD-Import eventuell später)
  3. Hydraulik (isotherme Flüssigkeit: Pumpe, Ventile, Zylinder, Leitungen, Druckbegrenzung)
  4. Antriebsstrang (Getriebe, Kupplung, Reifen, Differential, Verbrennungs-/E-Motor-Kennfeld)
- Beispiele: Hydraulik-Hubwerk und Antriebsstrang eines Traktors; Formula Student Längsdynamik und Torque Vectoring

**Erledigt 8.12.2026 (Domänen-Schritt 1, Grundlagen Mechanik und Elektrik):** Akausaler Kern `Simulation/Physical.cs`.
Jedes Netz wird vor dem Lauf zu einem Block. Der Block löst die DAE mit Knotenpotentialen und Flüssen (Kirchhoff), BDF2/Euler rückwärts, Newton und numerischer Jacobi-Matrix.
Anfangswerte stammen aus einem kurzen Ausgleichsschritt, Impuls und Ladung bleiben dabei erhalten. Ob das Netz Durchgriff hat, folgt aus der Rückführung im Signalplan.
Dazu 34 Bauteile in `PhysicalLibrary.cs`:
- Elektrik: R, C, L, Quellen, gesteuerte Quellen, Sensoren, Diode, Schalter
- Mechanik rotatorisch und translatorisch: Trägheit/Masse, Feder, Dämpfer, Reibung, Quellen, Sensoren, Getriebe
- Wandler: Gleichstrommotor, Rad an Achse, Verbindungspunkt

Editor: quadratische Anschlüsse in der Farbe der Domäne, Leitungen ohne Pfeil, mehrere Leitungen je Anschluss. Im Skript gilt `Model.Connect` auch für Anschlüsse.
Doku `docs/physik.md`, Beispiel `modelle/motor-drehzahl-physik`. Tests: `PhysicalTests` (14, gegen analytische Lösungen und kausale Blöcke) und `web/test/physical.test.ts`.
Eine Index-Reduktion nach Pantelides war nicht nötig: BDF löst die vorkommenden Index-2-Kopplungen (starr verbundene Massen) direkt.
Offen: Tune physikalischer Parameter, Sensorwerte im Diagramm beim Schrittbetrieb, Lauf auf dem Gerät.

**Erledigt 8.12.2026 (Domänen-Schritt 2, Mehrkörper 3D):** `Simulation/Multibody.cs`. Rahmen-Anschlüsse (Domäne `fr`, violett);
vor dem Lauf wird je Welt der Baum aus Verschiebungen und Gelenken zu einem Block mit den Zuständen q, q̇ der Gelenke
(Featherstone: rekursives Newton-Euler für die Kräfte, Composite Rigid Body für die Massenmatrix). Blöcke: Welt, Starre
Verschiebung, Körper (Quader, Zylinder, Kugel), Dreh- und Schubgelenk (Moment/Kraft, Feder, Dämpfer), Lagesensor, Äußere Kraft.
3D-Ansicht (`ui/mechanics-view.ts`, Doppelklick auf die Welt): drehen, zoomen, Blickrichtungen, Zeitschieber, Abspielen in Echtzeit.
Doku `docs/physik.md` (Abschnitt Mehrkörper, Pendel als laufendes Beispiel), Beispiel `modelle/doppelpendel-3d`.
Tests: `MultibodyTests` (8: Pendelperiode, Doppelpendel gegen die Lagrange-Gleichungen, Kegelpendel mit Kreiselkräften,
Feder-Masse im Schubgelenk, Antriebsmoment, äußere Kraft, Ansicht, Fehler) und `web/test/multibody.test.ts` (9).
Noch nicht: geschlossene kinematische Ketten (Viergelenk, Fehlermeldung), Kugel- und Kardangelenk, Kontakt, CAD-Import.

**Erledigt 8.12.2026 (Domänen-Schritt 3, Hydraulik):** `Simulation/Hydraulics.cs`, Domäne `hy` (türkis) im bestehenden Netzlöser.
Einheiten bar und L/min (gut konditioniert für Newton), Wandler rechnen in N, m/s und N·m um. 18 Bauteile: Tank, Druck- und
Volumenstromquelle (fest, gesteuert), Druck- und Durchflusssensor, Blende, verstellbare Drossel, laminare Leitung, Volumen,
Druckbegrenzungs- und Rückschlagventil, 4/3-Wegeventil (gesperrte Mitte, Kanten nach Datenblatt), Zylinder doppelt- und
einfachwirkend (kompressible Kammern, Anschläge), Konstantpumpe und -motor. Doku `docs/physik.md` (Abschnitt Hydraulik mit
laufendem Beispiel), Beispiel `modelle/hydraulik-hubwerk`. Tests: `HydraulicsTests` (8: Torricelli, Hagen-Poiseuille,
Rückschlagventil, Druckaufbau bis zum DBV, Zylinder mit Last und Anschlag, Wegeventil mit Zylinder analytisch, Pumpe treibt Motor,
falsche Domäne) und `web/test/hydraulics.test.ts`. Dabei behoben: Rechtecke in Blocksymbolen waren schwarz gefüllt
(Widerstand, Masse, Trägheit, Sensoren).
Noch nicht: Verstellpumpe, Proportional-/Servoventil mit Dynamik, Speicher, Temperatur, Kavitation.

**Erledigt 8.12.2026 (Domänen-Schritt 4, Antriebsstrang):** `Simulation/Driveline.cs` in den Domänen rotatorisch und translatorisch.
8 Bauteile: Kupplung (tanh-Reibung, Schleifen und Haften ohne Umschalten), Bremse, Schaltgetriebe (Gang als Signal, Leerlauf,
Wirkungsgrad), offenes Differential, Reifen (Magic Formula, Schlupf mit v_min beim Anfahren), Fahrzeug längs (Roll-, Luftwiderstand,
Steigung), Verbrennungsmotor (Volllastkurve, Schleppmoment, Abwürgen; Ausgänge Drehzahl und Leistung), Elektromotor (Moment- und
Leistungsgrenze). Doku `docs/physik.md` (Abschnitt Antriebsstrang mit laufendem Beispiel), Beispiele `modelle/formula-student-beschleunigung`
und `modelle/traktor-anfahren`. Tests: `DrivelineTests` (10: Kupplung schleift und haftet, Bremse, Gänge und Leerlauf, Differential,
Magic Formula, Ausrollen und Hang, Motorkennlinie, E-Motor-Grenzen, offene Kupplung vor dem ersten Schritt, Drehzahlregler)
und `web/test/driveline.test.ts` (3).
Netzlöser dabei robuster gemacht (Refactoring, nötig für Kupplung und Reifen): gedämpftes Newton-Verfahren mit Liniensuche als zweiter Versuch (reines Newton zuerst, am Anschlag des Zylinders robuster),
Spalten- und Zeilenskalierung der Jacobi-Matrix, Ausgleichsschritt 10⁻⁶·h statt 10⁻⁹·h, Durchgriff je zurückgeführtem Ausgang
statt je Netz (Drehzahlregler um den Motor ist keine algebraische Schleife mehr).
Noch nicht: Wandler (Drehmomentwandler), Lastschaltgetriebe mit Überschneidung, Sperrdifferential, Querdynamik, Kennfelder über zwei Größen.

### CAN

- Referenzhardware: CANable (Klaus hat einen). Zwei Wege: slcan-Firmware (ab Werk) per Web Serial, sofort nutzbar;
  candleLight/gs_usb per WebUSB (effizienter, Zeitstempel). Umflashen auf candleLight per DFU aus dem Browser (WebDFU) anbieten.
  Beim Verbinden CANable 1.0 (STM32F042) und 2.0 (STM32G431, CAN FD) erkennen.
- PCAN-USB braucht den Treiber von PEAK und geht aus dem Browser nur über einen lokalen Brückendienst (nicht vorgesehen).
- CAN FD: offen halten (Frames bis 64 Byte im Datenmodell, Versionserkennung), aber zunächst nur klassisches CAN (Klaus).
- DBC-Import ist Pflicht (Klaus: „Ja, dann brauche ich DBC-Dateien!“): Botschaften, Signale mit Startbit, Länge, Byte-Reihenfolge,
  Vorzeichen, Faktor, Offset, Einheit, Wertebereich, Multiplexing, Value Tables; Pack/Unpack mit Tests gegen Beispiel-DBCs.
- Blöcke CAN-Empfang und CAN-Senden mit Auswahl von Botschaft und Signalen aus der DBC; CAN-Trace-Fenster mit dekodierten Signalen.
- Hardwaretest mit Klaus' CANable, sobald die Phase dran ist.
- Gemeinsamkeit mit der STM32-Firmware (Phase 6): Dasselbe G431-Board (FDCAN, USB-FS) könnte später auch CAN-Adapter sein.
  Denkbar sind gs_usb plus ein zweites herstellereigenes Interface mit Protokoll v1, etwa auf Basis von CANnectivity/Zephyr.
  Wo diese Firmware entsteht, ist noch offen; das entscheidet Klaus.

**Stand 8.12.2026 (ohne CANable geprüft, gegen nachgebildete Adapter):** DBC-Kern und Skript-API (`Dbc`, `CanLog`, `docs/can.md`);
Blöcke „CAN empfangen“ und „CAN senden“ (Gruppe Hardware, DBC als Text, je Signal ein Port, Periode oder Zykluszeit aus der DBC,
Rückschleife ohne Adapter, `Simulation/CanBlocks.cs`); Treiber slcan (Web Serial) und gs_usb/candleLight (WebUSB, Bitzeit aus dem
CAN-Takt, CANable 1.0/2.0 am Takt erkannt) in `web/src/hw`; Echtzeitlauf bringt Botschaften vom Bus in den Kern und sendet zurück;
CAN-Trace im Tab „Gerät“ mit Klartext aus einer Projekt-DBC, Senden per Eingabe, Mitschnitt als candump-Log.
Tests: `DbcTests` (12), `CanBlockTests` (7), `web/test/can.test.ts` (13). Offen: Hardwaretest mit Klaus' CANable, Umflashen auf
candleLight aus der App, CAN FD, Port-Beschriftung mit Signalnamen.
