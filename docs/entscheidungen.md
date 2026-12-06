# Entscheidungen

Laufendes Protokoll der Entscheidungen beim Ausbau nach der Roadmap: Datum, Entscheidung, Grund, verworfene Alternativen.
Von Klaus bestätigte Vorgaben sind als solche markiert.

## Vorgaben von Klaus (6.12.2026, „Annahmen sind alle korrekt“)

| Nr. | Entscheidung | Folge |
|---|---|---|
| 1 | Beim Arbeiten hängt kein ESP32-S3 am Rechner | Hardware-Funktionen werden mit Host- und Emulatortests geprüft und als „HW-Test ausstehend“ markiert; Klaus prüft am Board |
| 2 | Encoder: Quadratur über den Hardware-Zähler PCNT, A/B/Z-Pins einstellbar, Ausgang Zählwert und Winkel | – |
| 3 | STM32: Firmware für Nucleo-H743, WebUSB über USB-OTG, gleiches Protokoll wie ESP32 | Klaus prüft am Board |
| 4 | Dateien: nur CSV lesen/schreiben, kein `.mat` (schon 5.12.2026) | Roadmap angepasst |
| 5 | Große Pakete: Zustandsautomaten-Block (auch Firmware), fertige kausale Streckenblöcke (DC-Motor, Feder-Masse-Dämpfer, Wärmestrecke), Fuzzy-Block (Mamdani), 3D-Plots als Canvas; kein symbolisches Rechnen, keine Feldbusse | – |
| 6 | MIMO: `Ss` und `Tf` als echte Mehrgrößensysteme mit `Connect`, `Append`, `Sumblk`; Bisheriges bleibt kompatibel | Rückwärtskompatibilitätstests |
| 7 | Teilen per Link: Projekt komprimiert im #-Teil der URL, große Projekte per Datei-Export, kein Server | – |
| 8 | Live-Skripte: eigenes Format `*.mplive.md` (Markdown mit ausführbaren C#-Abschnitten, Ausgaben im Dokument) | – |
| 9 | Reihenfolge: P1, dann P2, dann P3 | – |

## Eigene Entscheidungen

| Datum | Entscheidung | Grund | Alternativen |
|---|---|---|---|
| 6.12.2026 | Beispiele in Doku und Hilfe kommen aus ausgeführten Codeblöcken (` ```csharp test`), ein Test führt sie aus | Beispiele können nicht veralten; Test und Doku sind dasselbe | Beispiele von Hand pflegen (veralten), Doku aus Testdateien generieren (schwer lesbar) |
| 6.12.2026 | `Interact` läuft auch im Skript-Editor (`script/interaction.ts`), `Live`/`Strip`/`Scene` nur in Tutorials | Entwurfswerkzeuge (PidTuner, SisoTool) brauchen Bedienelemente neben dem Skript; Tutorial-Code der anderen Session bleibt unberührt | Eigenes Fenster je Werkzeug (doppelter Code), Werkzeuge nur als Tutorial (nicht aus eigenen Skripten nutzbar) |
| 6.12.2026 | Pidtune automatisch: größtes Ki bei voller Phasenreserve, höchstens 1,1- bzw. mit D-Anteil 2-mal die Bandbreite der Strecke | MATLABs Regel ist nicht dokumentiert; ohne Grenze wächst Ki bei PT1/PT2 unbegrenzt | Feste Faktoren auf die Durchtrittsfrequenz der Strecke, Ms-Grenze allein (greift bei PT1 nicht) |
| 6.12.2026 | PIDF in Pidtune mit Ti = 4·Td und Tf = Td/10 | Zwei Gleichungen (Betrag, Phase) reichen nur für zwei Parameter; Ziegler-Nichols-Verhältnis ist lehrüblich | Freie Optimierung aller vier Parameter (instabil im Ergebnis, schwer erklärbar) |
| 6.12.2026 | SisoTool übernimmt einen Regler als PID, wenn er die Form hat (`PidOf`), sonst ersetzt er den Block durch eine Transfer Fcn (`Model.Replace`) | Blocktyp bleibt, wo möglich; jeder realisierbare Regler kommt ins Modell | Immer Transfer Fcn (verliert Anti-Windup und Tune-Bedienung des PID) |
| 6.12.2026 | Refactoring: Die Skript-API-Dateien werden per Platzhalter eingebettet (`Api/*.cs` außer `BlockApi.cs`), ScriptRunner liest die Liste aus den Ressourcen, die Tests kompilieren alle Dateien mit | Neue API-Dateien mussten an drei Stellen eingetragen werden (csproj, ScriptRunner, Testprojekt); Designer/Sisotool/Ui waren nicht im Testprojekt | Listen weiter von Hand pflegen |
| 6.12.2026 | `Margin` rechnet über `Allmargin` (eine Suche nach Durchtritten) | Ein Algorithmus statt zwei, zeitdiskrete Systeme bekommen den Phasendurchgang bei der Nyquist-Frequenz | Getrennter Code (doppelt, driftet auseinander) |
| 6.12.2026 | `Ode45` gibt wie MATLAB vier Punkte je Schritt aus (`refine: 4`, stetige Erweiterung nach Dormand-Prince wie ntrp45), `refine: 1` liefert die Schritte; tspan mit mehr als zwei Werten gibt genau diese Zeiten | MATLAB-Abgleich R2025b: gleiche Schritte, aber 237 statt 60 Werte; Kurven sahen ohne Zwischenpunkte eckig aus | Nur Schritte ausgeben (inkompatibel), sol-Struktur mit deval (später möglich) |
| 6.12.2026 | `Margin` gibt ohne Phasendurchgang Wcg = Inf (wie MATLAB) statt NaN | MATLAB-Abgleich | – |
| 6.12.2026 | Reserven und StepInfo werden nicht an MATLABs gerasterte Werte angepasst | Unsere Werte sind per Bisektion genauer | MATLAB-Werte nachbilden (schlechter) |
| 6.12.2026 | `Place` mit mehreren Eingängen nach Kautsky/Nichols/Van Dooren (Verfahren 0) in komplexer Rechnung; konjugierte Paare zählen bei der Orthogonalisierung mit | Robust, auch bei Paaren, deren zulässiger Raum einen reellen Vektor enthält | YT-Verfahren (aufwendiger), Rückführung auf einen Eingang (nicht robust) |
| 6.12.2026 | `Ode15s` als NDF-Verfahren (Ordnung 1–5, quasi-konstante Schrittweite, Umrechnung der Rückwärtsdifferenzen wie MATLAB) mit eigenem Newton-Abbruch; dazu `Ode23s` (Rosenbrock wie MATLAB) | Gleiche Verfahrensfamilie wie MATLAB, Ergebnisse im Rahmen der Toleranz gleich; einzelne Schritte können abweichen | Nur Ode23s (bei engen Toleranzen langsam), externe Bibliothek (nicht im Browser) |
| 6.12.2026 | `Allmargin` sucht mit Totzeit nur bis zur oberen Grenze des Bode-Rasters (eine Dekade über der höchsten Eckfrequenz bzw. 1/Tt), `Allmargin(G, maxFrequency)` legt die Grenze fest | Mit Totzeit gibt es unendlich viele Phasendurchgänge. MATLABs Grenze ist nicht offengelegt (bei 2/(s+1)·e^(−0,5s): 9 Durchtritte bis 103,7 rad/s, unsere Regel: 8 bis 91,1 rad/s); der MATLAB-Abgleich führt den Fall als Info. MATLABs letzter Wert ist zudem nur auf 2e-4 genau | MATLABs Zahl nachbauen (keine Regel, die sie trifft, ohne Willkür), alle Durchtritte bis zu einer festen Frequenz (Willkür ohne Bezug zur Strecke) |
| 6.12.2026 | Skripte lesen Dateien aus einer Momentaufnahme der Projekt-Textdateien, die der Worker beim Start bekommt (nur wenn das Skript `Readmatrix`/`Readtable`/`Readlines` aufruft, höchstens 32 MB); Schreiben geht sofort an den Haupt-Thread und in die Momentaufnahme | Der Worker rechnet synchron und kann nicht auf den asynchronen Projektordner warten; so bleibt das Lesen synchron wie in MATLAB | SharedArrayBuffer + Atomics.wait (braucht Cross-Origin-Isolation), Dateien vorab per Dialog auswählen (umständlich) |
| 6.12.2026 | Diagramme zeichnen in einen Kontext (`drawPlotOn`); `SvgContext` bildet die genutzten Canvas-Befehle als SVG nach | Bildschirm, PNG und SVG-Export aus demselben Code, SVG auch im Skript-Worker ohne DOM (`Exportgraphics`) | Eigener SVG-Renderer (doppelt), Bibliothek wie canvas2svg (Abhängigkeit, braucht DOM) |
| 6.12.2026 | `Plot` ergänzt weiter ohne `Hold` (wie hold on); `Hold(false)` ersetzt nur die Linien, Beschriftungen bleiben | Bestehende Skripte und Tutorials zeichnen mehrere Linien ohne `Hold`; Beschriftungen vor dem Plot sollen nicht verschwinden | MATLAB-Vorgabe hold off (bricht alle bisherigen Skripte) |
| 6.12.2026 | `Exportgraphics` nur als SVG; PNG über den Knopf am Diagramm | Skriptdateien sind Text, SVG entsteht ohne Canvas im Worker | PNG im Worker per OffscreenCanvas (Binärdateien im Projekt noch nicht vorgesehen) |
| 6.12.2026 | Firmware flashen mit eigenem kleinem ROM-Flasher (SLIP, FLASH_DEFL, MD5, Watchdog-Reset) statt esptool-js | Ohne neue Abhängigkeit, knapp 300 Zeilen, vollständig gegen einen nachgebildeten Bootloader testbar; nur ESP32-S3 nötig | esptool-js (groß, eigene Stub-Lader, Abhängigkeit) |
| 6.12.2026 | Firmware-Bilder eingecheckt unter `web/public/firmware/esp32s3/<Kennung>/`, Kennung aus dem ELF-SHA-256 im App-Bild | Der Web-Build braucht kein ESP-IDF; neuer Ordner je Fassung, damit der Service Worker neu lädt; die Firmware meldet dieselbe Kennung in INFO | Bilder in CI bauen (ESP-IDF im Web-Job), feste Pfade (Cache veraltet) |
| 6.12.2026 | Neustart in den Bootloader: PHY-Auswahl im RTC zurücksetzen, FORCE_DOWNLOAD_BOOT setzen, esp_restart | Der Bootloader meldet sich dann wie ab Werk als USB-Serial/JTAG, ein Update geht ohne Tasten | ROM-Download über USB-OTG (andere Kennung, schlechter unterstützt) |
| 6.12.2026 | Hardware-Tests ohne Klick: frisches Browser-Profil mit vorab eingetragener WebUSB-/Web-Serial-Freigabe | Die Geräteauswahl lässt sich über das DevTools-Protokoll nicht bedienen; so bleiben die Tests wiederholbar | Klick durch den Nutzer bei jedem Lauf, Node-USB-Bibliothek (zusätzliche Abhängigkeit, anderer Codepfad als im Browser) |
| 6.12.2026 | Vor dem Wechsel in den Bootloader trennt die Firmware USB (`tud_disconnect`, 300 ms) | Ohne Trennen bleibt D+ hochgezogen, der Rechner zählt das Gerät nicht neu auf und es hängt (am Board gesehen); mit Trennen klappt das Update ohne Tasten | Nutzer drückt BOOT/RESET bei jedem Update |
| 6.12.2026 | Schalter (Toggle) als eigener Block, auf dem Gerät eine Konstante (Typ 4) mit dem Wert für Ein oder Aus; Umschalten ist ein SET_PARAM | Keine Firmware-Änderung, gleiche Wege wie „Variable Value“ (Tune ohne neuen Start, Taste, „als Startwert übernehmen“) | Eigener Gerätetyp mit zwei Parametern (Firmware-Update nötig, kein Mehrwert) |
| 6.12.2026 | Taskzeit aus der vorhandenen Meldung MODEL_STATE (Maximum je 200 ms); die App bildet das Maximum des Laufs und die Auslastung der Schrittweite | Protokoll bleibt unverändert, Überlauf meldet das Gerät schon selbst (Halt nach 20 Überläufen in Folge) | Eigene Profiling-Nachricht mit Histogramm (für die Lehre nicht nötig) |
