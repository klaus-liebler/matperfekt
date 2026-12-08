# Abschluss: Entscheidungen 6.–8.12.2026

Kompakte Übersicht aus `docs/entscheidungen.md`, nach Themen gruppiert. Einzelheiten, Begründungen und verworfene
Alternativen stehen dort. Spalte „Wer“: **Klaus** = von Klaus vorgegeben oder bestätigt, **selbst** = von mir getroffen.

## Architektur und Laufzeit

| Entscheidung | Begründung | Wer |
|---|---|---|
| Doku- und Hilfebeispiele sind ausgeführte Codeblöcke (` ```csharp test`), ein Test führt sie aus | Beispiele können nicht veralten | selbst |
| Skript-API-Dateien werden per Platzhalter eingebettet, die Tests kompilieren alle mit | Neue Dateien mussten an drei Stellen eingetragen werden | selbst |
| Skripte lesen Dateien aus einer Momentaufnahme des Projekts, die der Worker beim Start bekommt (bis 32 MB) | Der Worker rechnet synchron und kann nicht auf den asynchronen Ordner warten | selbst |
| Diagramme zeichnen in einen Kontext, `SvgContext` bildet Canvas als SVG nach | Bildschirm, PNG und SVG aus demselben Code, SVG auch im Worker | selbst |
| Echtzeit-Takt aus einem Worker statt `setInterval` im Hauptthread | Echtzeit brach beim Fensterwechsel ab | selbst |
| Systemzustand (Operating Point) per Reflexion aus den Feldern der Blöcke | Über 100 Blocktypen wären sonst einzeln nachzurüsten | selbst |
| Versuchsbereich als eine Komponente für Tutorial und Editor, Workspace-Übergabe über sessionStorage | Gleiche Versuche in Tutorial und Editor | Klaus |
| Reiter „Apps“ wie in MATLAB, fehlende Apps deaktiviert sichtbar | MATLAB-Vorbild, Lücken sichtbar | selbst |
| Teilen per Link: Projekt komprimiert im #-Teil der URL, große Projekte als Datei, kein Server | Wenig Server-Interaktion | Klaus |
| Lizenz EUPL-1.2 statt MIT, dazu die amtliche deutsche Fassung | Copyleft auch für Dienste im Netz | Klaus |

## Skript-API und MATLAB-Kompatibilität

| Entscheidung | Begründung | Wer |
|---|---|---|
| `Ss`/`Tf` als echte Mehrgrößensysteme (`Connect`, `Append`, `Sumblk`), Bisheriges bleibt kompatibel | Kalman-Schätzer und MIMO-Regelung brauchen es | Klaus |
| Pidtune: größtes Ki bei voller Phasenreserve, Bandbreite begrenzt; PIDF mit Ti = 4·Td, Tf = Td/10 | MATLABs Regel ist undokumentiert; zwei Gleichungen reichen nur für zwei Parameter | selbst |
| SisoTool übernimmt einen Regler als PID, wenn möglich, sonst als Transfer Fcn | Blocktyp und Anti-Windup bleiben erhalten | selbst |
| `Margin` über `Allmargin`, ohne Phasendurchgang Wcg = Inf wie MATLAB; Reserven nicht auf MATLABs Raster gerundet | Ein Algorithmus; MATLAB-Abgleich; Bisektion ist genauer | selbst |
| `Ode45` mit `refine: 4` wie MATLAB, `Ode15s` als NDF, `Ode23s` als Rosenbrock | Gleiche Verfahren, gleiche Punktzahl wie R2025b | selbst |
| `Place` (MIMO) nach Kautsky/Nichols/Van Dooren, Steuerbarkeit per PBH-Test | Robust, auch bei steifen Strecken | selbst |
| `Plot` ergänzt ohne `Hold`; `Exportgraphics` nur als SVG | Bestehende Skripte bleiben gültig; SVG entsteht im Worker | selbst |
| Identifikation als Output-Error mit Levenberg-Marquardt, Startwerte aus der Wendetangente (T_E/T_B), Arbeitspunkt `Y0`/`U0` | Wie MATLABs Vorgabe, robust bei Rauschen | selbst |
| Systemidentifikation auf den Lehrkern der Toolbox erweitert, MATLAB-Vergleich gegen R2025b | Lücken der Toolbox schließen | Klaus |
| `.m`-Import als einmalige Übersetzung nach C#, `#warning` bei Unsicherheit, `#error` + Original bei Unübersetzbarem | Jede Stelle erscheint im Editor | Klaus |
| MPC mit eigenem QP-Löser (Goldfarb/Idnani), Block und Skript rechnen mit demselben Kern | Aufbauend auf Kalman und Identifikation; Kern darf die Skript-API nicht nutzen | Klaus |
| Formelsatz mit eigenem Setzer (TeX-Teilmenge) statt KaTeX/MathJax; `_`/`^` gelten in Signalnamen fürs ganze Wort | Canvas und SVG müssen gleich aussehen; Namen wie `q_zu` | selbst |
| Grafikobjekte (Patch, Hgtransform, Animatedline) als Daten, Transformationen erst beim Zeichnen | MATLAB-nahe Schreibweise, billige Animation | selbst |
| Live-Skripte als eigenes Format `*.mplive.md` (Vorgabe); umgesetzt ist es anders: normale C#-Skripte, deren Kommentare am Abschnittsanfang als Text erscheinen (`src/script/live.ts`) – mit Klaus klären. Dateien nur CSV, kein `.mat` | – | Klaus |

## Modelleditor und Simulation

| Entscheidung | Begründung | Wer |
|---|---|---|
| Abtastzeiten im Editor aus den Blocktypen hergeleitet (Vererbung wie Simulink) | Farben stimmen schon beim Zeichnen | selbst |
| Rate Transition wie Halteglied; diskrete Blöcke mit Zustand merken im Hauptschritt vor und übernehmen in `Update` | Mehrfaches Auswerten im selben Zeitpunkt ist dann unschädlich | selbst |
| Diskreter PID als eigener Block; 2-DOF über Parameter `Eingang` statt neuer Blocktypen | Bestehende Modelle bleiben unverändert | selbst |
| Wahr = 1, falsch = 0, jeder Wert ≠ 0 ist wahr; „Simulation beenden“ intern als Trigger Stop | Wie Simulink mit double; kein neuer Gerätetyp | selbst |
| Goto/From und Masken werden beim Auflösen (`flatten`) ersetzt, der Kern kennt sie nicht | Rein grafisch; mehrere Instanzen mit eigenen Werten | selbst |
| Zustandsraum-Blöcke mit einem Ein- und Ausgang, Matrizen als Zahlenfolgen | Vektorsignale nur für Mux/Demux und Scopes | selbst |
| Nulldurchgangserkennung nur mit ode45, Standard an | Wie Simulink bei variabler Schrittweite | selbst |
| Block „C#-Funktion“ (wie MATLAB Function) mit Code als Textparameter | Fehler erscheinen mit Zeile am Block | selbst |
| Zustandsautomat (Stateflow-Teilmenge) und Fuzzy-Regler (nur Mamdani) als Text im Block, gleiches Format im Skript | Vergleichbar, kopierbar, testbar | selbst (Pakete: Klaus) |
| Signal Editor als Block „Signalverlauf“ mit einem Verlauf | Reicht für Sollwertprofile, Firmware unverändert | selbst |
| Summe mit drittem Eingang über `Vorzeichen3` | Simulink-Modelle mit `+++` blockgetreu nachbauen | selbst |
| Mehrfachauswahl per Rahmen, Ansicht verschieben mit mittlerer/rechter Taste | „ganz wichtiges Feature“ | Klaus |
| Parameter als Eingang nur für einstellbare (`tunable`) Zahlen | Block-Ersteller bestimmt, was herausgeführt werden darf | Klaus |
| Scope-Zeitfenster als Parameter, bei Stoppzeit inf 10 s | Verlauf wurde in Echtzeit immer weiter gestaucht | selbst |
| Zwei Ribbons „Simulation“ und „Simulation mit Hardware“; „Endzeit unbestimmt“ Standard bei Hardware | Felder waren gedrängt; Läufe am Gerät enden mit Stopp | Klaus |
| Dateiliste und Bibliothek ausblendbar (Strg+B, Strg+Umschalt+B); Explorer-Knöpfe nur beim Zeigen | Übersicht bei großen Modellen | Klaus |
| Farbige Bereiche als Rechteck mit Titel (Eingabe, Regler, Regelstrecke, Ausgabe) | Bereiche trennen | Klaus |
| Zeichenwerkzeuge in Diagrammen in Datenkoordinaten, eine Klasse für Scope und Skript; Wendetangente mit kurzem Mittelungsfenster | Gleicher Export überall; T_E lag sonst um 30 % daneben | Klaus |

## Hardware und Firmware

| Entscheidung | Begründung | Wer |
|---|---|---|
| Kein Board am Rechner beim Arbeiten: Host- und Emulatortests, „HW-Test ausstehend“, Klaus prüft am Board | – | Klaus |
| ESP32: eigener kleiner ROM-Flasher statt esptool-js, Firmware-Bilder eingecheckt, Bootloader-Sprung ohne Taste, USB vor dem Sprung trennen | Keine Abhängigkeit, kein ESP-IDF im Web-Build; Gerät wird neu aufgezählt | selbst |
| Hardware-Tests ohne Klick über ein Profil mit vorab erteilter Freigabe; Prüfungen dürfen „übersprungen“ melden | Geräteauswahl ist nicht automatisierbar; Tests ohne Zusatzaufbau grün | selbst |
| Encoder über PCNT (A/B vierfach), Ausgang Zählerstand · Faktor, keine Z-Spur | Ein Ausgang wie alle Hardware-Blöcke | Klaus (PCNT), selbst (ohne Z) |
| Modellbau-Servo als eigener IO-Modus, Winkel 0…180° am Block | Modell bleibt auf jedem Board gleich | selbst (Block: Klaus) |
| Gerät: bis zu 8 Eingänge je Block; Schalter als Konstante; Taskzeit aus MODEL_STATE | Ein Gerätetyp je Block, Protokoll unverändert | selbst |
| Arduino Mega nur als Ein-/Ausgabe, serielles Protokoll mit CRC-16, Rohwerte auf 0…4095 hochgerechnet | 8 KB RAM; UART ohne Prüfsumme | Klaus |
| Mega flashen aus der App über den Arduino-Bootloader (STK500v2); Firmware meldet sich nach dem Start selbst | Kein Programmer im Labor; keine feste Wartezeit | Klaus |
| Tacho als Pulszähler-Block (Mega); DFRS-Praktikumsmodell blockgetreu, Klappe 0°/30°/60°, Trimmung als Schieber | Praktikum am Schwebekörper | Klaus |
| Standard-Stoppzeit 30 s für Modelle mit Hardware; Verbinden öffnet direkt die Geräteauswahl; Wertebereiche am Block | 10 s reichen am Gerät nicht | Klaus |
| STM32: G431 statt H743 (HSOS_MiniG431, WeAct G431 Core), Firmware unter `firmware/stm32g431` auf rto5s (Submodul), Flashen per WebDFU | H743 zu groß und teuer; G431 hat USB-DFU im ROM und FDCAN | Klaus |
| Firmware-Tests suchen den C-Compiler selbst (`MT_CC`, cc/gcc/clang, sonst emcc) | Unter Windows liefen sie sonst nie | selbst |

## Physik und CAN

| Entscheidung | Begründung | Wer |
|---|---|---|
| Neue Phase 8 „Physikalische Modellierung & CAN“, Reihenfolge Grundlagen → Mehrkörper → Hydraulik → Antriebsstrang | Landmaschinen, Formula Student | Klaus |
| Jedes physikalische Netz wird vor dem Lauf zu einem Block mit eigenem implizitem Löser (BDF2, Newton) | Kausaler Simulator und Solver bleiben unverändert; steife Netze stabil | selbst |
| Mehrkörper in Gelenkkoordinaten (Featherstone), nur Bäume, 3D-Ansicht als eigene Canvas-Ansicht | Keine Zwangsbedingungen, keine Drift, keine WebGL-Bibliothek | selbst |
| Hydraulik in bar und L/min, Blenden mit weichem laminarem Übergang, kompressible Zylinderkammern | In SI lägen die Zahlen zwölf Zehnerpotenzen auseinander | selbst |
| Antriebsstrang: Reibung mit tanh statt Haft-/Gleitumschaltung, Reifen nach Magic Formula mit max(\|v\|, v_min) | Keine Ereignisse, Anfahren aus dem Stand | selbst |
| Netzlöser-Refactoring: erst reines, dann gedämpftes Newton, Skalierung der Jacobi-Matrix, Durchgriff je zurückgeführtem Ausgang | Kupplung und Reifen konvergierten nicht; Drehzahlregler galt als algebraische Schleife | selbst |
| CAN über CANable: slcan (Web Serial), candleLight/gs_usb (WebUSB); zunächst nur klassisches CAN; DBC-Import Pflicht; kein PCAN | CANable vorhanden; PCAN bräuchte einen lokalen Brückendienst | Klaus |
| CAN-Blöcke tragen die DBC als Text und rechnen im C#-Kern; Bus mit Rückschleife | Ein Packer für Skript und Blöcke; Test ohne Adapter | selbst |

## Lehre und Tutorials

| Entscheidung | Begründung | Wer |
|---|---|---|
| `Interact` auch im Skript-Editor; seit dem gemeinsamen Versuchsbereich (8.12.) laufen auch `Live`/`Strip`/`Scene` neben dem Skript | Entwurfswerkzeuge brauchen Bedienelemente neben dem Skript; gleiche Versuche im Tutorial und im Editor | selbst |
| Praktikumsmodell mit idealem D wie Simulink, Test vergleicht nach Abklingen der Spitze | Ideales D erzeugt einen Dirac | selbst |
| Roadmap erweitert: Systemidentifikation, Sensorfusion & Zustandsschätzung, MPC | Lücken der Toolboxen in der Lehre | Klaus |
| Reihenfolge P1 → P2 → P3; große Pakete (Zustandsautomat, Streckenblöcke, Fuzzy, 3D-Plots), kein symbolisches Rechnen | – | Klaus |

## Build, Tests und Deploy

| Entscheidung | Begründung | Wer |
|---|---|---|
| Jede Implementierung mit Tests, Test zugleich Beispiel in der Doku | Auftrag | Klaus |
| Tests nach Umfang: `test:quick` bei kleinen Korrekturen, `npm test` bei Kern/Firmware/Skript-API, `test:full` nur auf Wunsch | Laufzeit | Klaus |
| Neue Funktionen auch im MATLAB-Vergleich gegen das lokale R2025b | Übungsblätter aus MATLAB nachrechenbar | Klaus |
| Entwicklungsserver leitet alte Ordnerkennungen der .NET-Laufzeit auf die aktuelle um | Fehler „Failed to fetch dynamically imported module“ nach Neubau | selbst |
| Alles auf main im Hauptcheckout, keine Zweige oder Worktrees; Commits ohne Push, Push nur auf Klaus' Ja; Deploy von main | – | Klaus |

## Offen / Hardwaretest ausstehend

- **CAN:** Hardwaretest mit Klaus' CANable; Umflashen auf candleLight aus der App; CAN FD; Port-Beschriftung mit Signalnamen.
- **STM32G431:** HSOS_MiniG431 (am WeAct G431 Core bestanden: WebDFU, Bootloader-Sprung, LED, ADC, PWM, IO-Monitor);
  Servo; Modell auf dem Gerät.
- **Modellbau-Servo am ESP32-S3:** HW-Test laut Roadmap ausstehend (am Mega ohne Last geprüft).
- **IMU-Lage** (Komplementärfilter/ImuFilter am ESP32 mit I2C-IMU): Hardwaretest ausstehend.
- **Digitalbausteine** (Flip-Flops, Zähler, Logikbaustein): nur in der Simulation, noch nicht auf dem Gerät.
- **Physikalische Netze:** Parameter im Lauf verstellen (Tune), Sensorwerte im Diagramm beim Schrittbetrieb, Lauf auf dem Gerät.
- **Mehrkörper:** geschlossene kinematische Ketten, Kugel- und Kardangelenk, Kontakt, CAD-Import.
- **Hydraulik:** Verstellpumpe, Proportional-/Servoventil mit Dynamik, Speicher, Temperatur, Kavitation.
- **Antriebsstrang:** Drehmomentwandler, Lastschaltgetriebe, Sperrdifferential, Querdynamik, Kennfelder über zwei Größen.
- **`.m`-Import:** Ansicht nebeneinander, Strukturen mit festen Feldern, implizite Erweiterung.
- **CAN-Adapter-Firmware** auf dem G431 (gs_usb): wo sie entsteht, entscheidet Klaus.
