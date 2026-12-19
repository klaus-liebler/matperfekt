# Ribbon: Bestandsaufnahme und Vorschlag

Stand: 08.12.2026. Grundlage: `web/src/workspaces/*.ts`, ui-shell `src/shell/ribbon.ts`, `icons.ts`, `app-shell.ts`.
Umgesetzt am 08.12.2026 (Abschnitt „Umsetzung“ direkt hier unten). Abschnitte 0–5 sind die Bestandsaufnahme und der Vorschlag, wie Klaus ihn freigegeben hat; wo die Umsetzung abweicht, steht es unten.

## Reiter je Dateityp (17.12.2026)

Klaus (17.12.2026): Reiter einheitlich nach Dateityp, kein eigener Reiter „Lernen“ mehr (jetzt App „Lernen“ im Reiter
Apps). Regel: **Start · Reiter des Dokuments · Hardware (nur mit Bezug zur Hardware) · Apps · Ansicht ·
Kontextreiter** (farbig, ganz rechts: hängen von Ansicht oder Auswahl ab). Geprüft im Build mit je einer Datei:

| Dateityp | sichtbare Reiter |
|---|---|
| keine Datei offen | Start · Hardware · Apps · Ansicht |
| Modell `.mpm.json` | Start · Simulation · Modellieren · Format · Hardware · Apps · Ansicht |
| Skript `.cs` | Start · Editor · Live und Publizieren · Hardware · Apps · Ansicht |
| C#-Blöcke `.blocks.cs` | Start · C# · Hardware · Apps · Ansicht |
| Plot-Stil `.mpstyle.json` | Start · Plot-Style · Apps · Ansicht |
| CAN-Messung `.mpcan.json` | Start · CAN · Hardware · Apps · Ansicht (+ Kontextreiter Trace in der Trace-Ansicht) |
| Schaltung `.cir` (SPICE) | Start · Schaltung · Apps · Ansicht |
| Schaltplan `.mpsch` | Start · Schaltplan · Apps · Ansicht (vorher Kontextreiter hinter Ansicht) |
| LaTeX `.tex` | Start · Apps · Ansicht · Dokument · Formatierung (beide LaTeX-eigen, rechts als Kontextreiter; „Dokument“ wird beim Öffnen gewählt; Klaus, 17.12.2026) |
| Gerätemonitor | Start · Hardware (mit Gruppe CAN) · Apps · Ansicht |

Geändert: Hardware fehlt bei Plot-Stil, Schaltung, Schaltplan und LaTeX (kein Bezug zu einem Board); „Schaltplan“ steht
wie alle Dokumentreiter hinter Start; „Lernen“ ist die App Apps ▸ Lernen ▸ Lernen (Kursübersicht, Kurse mit Fortschritt,
Regelungstechnik- und Automatisierungstechnik-Labor, Lernpanel, Kurse neu laden, Fortschritt exportieren/importieren; `web/src/learn/learn-app.ts`).

## Umsetzung (08.12.2026)

Reiterfolge: **Start · [Reiter des Dokuments] · Hardware · Apps · Lernen · Ansicht (Shell)**. Höchstens 5 Gruppen je Reiter, jeder Befehl genau einmal, Tastenkürzel im Tooltip. Eigene Symbole: `web/src/workspaces/ribbon-icons.ts` (`withIcon`, CSS wie bei den Apps; ui-shell unverändert).

| Reiter | Gruppen (Befehle) |
|---|---|
| Start | Datei (Modell, Skript, C#-Blöcke, Plot-Style, Speichern Strg+S, Ordner öffnen, Ordner schließen) · Importieren (Modell importieren, .m-Import) · Favoriten |
| Ansicht (immer, ui-shell) | Seiten (Startseite, Dateiliste Strg+B; aus MatPerfekt über die Reiter-Id `shell-view`) · Navigation · Darstellung · Fenster |
| Simulation (Modell) | Vorbereiten (Felder Zeit/Solver) · Simulieren (Simulieren F5, Stopp Umschalt+F5) · Schrittweise (Schritt zurück, Schritt vor, Bis Haltepunkt) · Ergebnisse (Daten-Inspektor, Diagramme) |
| Modellieren (Modell) | Bibliothek (Bibliothek, C#-Code) · Bearbeiten (Rückgängig, Wiederholen, Löschen, Kopieren, Einfügen, Duplizieren) · Block (Drehen, Spiegeln) · Signale (Signalname, Haltepunkt, Automatisch verlegen) · Modell (Exportieren, Link teilen) |
| Format (Modell) | Zoom (Einpassen, Vergrößern, Verkleinern, 100 %) · Anzeige (Raster, Abtastzeiten) |
| Editor (Skript) | Ausführen (Ausführen F5, Stopp, Run and Time) · Abschnitt (Abschnitt ausführen Strg+Enter, Ausführen und weiter) · Ausgabe (Command Window, Leeren, Diagramme) |
| Live und Publizieren (Skript) | Live-Skript · Teilen (Publish, Drucken/PDF, Link teilen) |
| C# (C#-Blöcke) | Übersetzen (Kompilieren, Strg+B im Editor) |
| Plot-Style | Bearbeiten als (Formular, JSON) · Vorschau (Dunkel) |
| **Hardware (immer)** | ohne Dokument: Gerät · mit Modell: Zielhardware (Felder) · Gerät · Ausführen (Echtzeit, Auf Gerät, Aufzeichnen, Stopp) · Zeit und Solver (Felder) · mit Gerätemonitor: Gerät · CAN (CANable candleLight, slcan, CAN trennen, Mitschnitt speichern) |
| Apps | Regelungstechnik · Systemidentifikation (Systemidentifikation, Kennlinie erstellen) · Signale |
| Lernen | Kurse (Kursübersicht, Regelungstechnik-Labor, je Kurs) · Panel (Lernpanel, Kurse neu laden) · Fortschritt – seit 17.12.2026 App „Lernen“ statt Reiter |

Gruppe **Gerät** im Reiter Hardware: mit offenem Modell ein **Verbinden** für das Board unter „Zielhardware“, sonst **WebUSB verbinden** (ESP32-S3, STM32G431) und **USB CDC verbinden** (Arduino Mega), alle drei groß mit Trennen; dazu Trennen (gesperrt, solange das Modell in Echtzeit oder auf dem Gerät läuft), Gerätemonitor, Firmware installieren (mit Modell für dessen Board).

Abweichungen vom Vorschlag:
- Klaus (08.12.): Die Gruppe „Gerät“ steht nicht in Start, sondern im Reiter **Hardware**, und der ist immer sichtbar. Dadurch gibt es „Verbinden“ nur einmal; der Gerätemonitor hat keinen eigenen Reiter mehr, seine CAN-Gruppe geht im Reiter Hardware auf (`studio-app.ts` `hardwareTab`, Reiter-IDs `model-hw` und `device-hw`).
- Dateiliste und Startseite stehen in Ansicht ▸ Seiten (für alle Dokumente, seit 9.12.2026), nicht in Format. Die Gruppe „Beispiele“ entfiel: Beispiele gibt es im Startfenster.
- Kein eigener Reiter PLOTS: „Diagramme“ steht in Editor ▸ Ausgabe, der Daten-Inspektor nur im Modell (Simulation ▸ Ergebnisse).
- „Ausrichten“ und „Subsystem aus Auswahl“ bleiben für später.

Geprüft: `e2e-csharp` (Reiterfolge je Dokumentart, Hardware ohne Modell, Gerätemonitor mit CAN), `e2e-model` (Felder in Vorbereiten, Zielhardware, Zeit und Solver), `e2e-apps` (.m-Import unter Start, Labor unter Lernen), `e2e-panels` (Dateiliste in Ansicht), `e2e-start-window`, `e2e-firmware`.

## 0 Rahmen: Was ui-shell kann

`RibbonCommand` (`node_modules/@klaus-liebler/ui-shell/src/shell/ribbon.ts`):

| Feld | Bedeutung |
|---|---|
| `id`, `label`, `run()` | Pflicht |
| `icon: IconName` | nur die festen Namen aus `icons.ts` (Union-Typ, keine eigenen SVGs) |
| `title?` | Tooltip, Standard: `label` |
| `disabled?` | grau |
| `active?` | Umschalter, gedrückt dargestellt |
| `size?: 'large' \| 'small'` | groß (Symbol über Text) oder klein (drei pro Spalte) |

Nicht vorhanden: Dropdown-/Split-Schaltflächen, Eingabefelder, eigene Symbole. Ersatz heute:
- Jede Gruppenüberschrift ist ein Menü `Gruppe ▾` mit allen Befehlen der Gruppe (auch den bei schmalem Fenster versteckten).
- Eingabefelder hängt `model-app.ts` (Z. 191–202) per DOM in Gruppen ein, gefunden über `aria-label` = Reitertitel und Anfang des Gruppentitels. **Reiter- oder Gruppennamen ändern heißt: `SIM_TAB`/`HW_TAB` (Z. 70) und die `place(...)`-Aufrufe mitziehen.**
- Eigene Symbole: `apps.ts` (`appIconStyles`, `installAppIcons`) blendet das ui-shell-Symbol per CSS aus und setzt über `.rb-cmd[title^="Titel:"]::before` ein eigenes SVG als data-URL.

Reihenfolge der Reiter (`studio-app.ts` Z. 98): **Start**, Reiter des Dokuments, **Apps**, **Lernen**, dann der Shell-Reiter **Ansicht** (`app-shell.ts` Z. 229–246). Beim Wechsel des Dokuments klickt `studio-app.ts` Z. 75 den zweiten Reiter (`.rb-tab[1]`), also den ersten Dokumentreiter.

Vorhandene ui-shell-Symbole (83):
`dashboard registers power chip robot tasks pressure stepper plc hmi terminal refresh build download download-run run stop cycle reset continue step-over step-into step-out breakpoint force export import from-device example new-object new-folder new-page simulator device fieldbus iec autostart unforce messages watch log plant stack xref fullscreen theme collapse ack alarm page clear save open add pose vacuum vacuum-off delay home left right apply mode chart pause keyboard filter network info temperature memory bell actuator sensor can git i2c wifi key house book light user logout`

Was sie zeigen (wo der Name täuscht): `clear` = Mülleimer, `open` = offener Ordner, `new-folder` = Ordner mit grünem Plus, `new-object` = Blatt mit Plus, `collapse` = Fenster mit Pfeil nach oben, `reset` = Pfeil gegen den Uhrzeigersinn, `cycle` = Play + Balken, `xref` = Lupe, `network` = Baum aus drei Kästen, `power` = Blitz, `registers` = Tabelle, `mode` = zwei Spalten, `apply` = Haken im Kasten, `logout` = Tür mit Pfeil.
Es **fehlen**: Zoom (Lupe +/−), Einpassen, Drehen, Spiegeln, Rückgängig/Wiederholen, Ordner schließen, Teilen/Link, Drucken, Raster, Ausrichten, Subsystem.

---

## 1 Ist

### 1.1 Start (immer; `studio-app.ts` Z. 107–134)

| Gruppe | Befehl | Symbol | Größe | Zweck / Bedingung |
|---|---|---|---|---|
| Ordner | Ordner öffnen | open | groß | nur ohne offenen Ordner |
| | Ordner schließen | **clear** (Mülleimer) | groß | nur bei `project.kind === 'folder'` |
| Neu | Modell / Skript / C#-Blöcke / Plot-Style | simulator / terminal / build / theme | groß | je Dateiart (`KIND_LABEL`, `KIND_ICON`) |
| Datei | Speichern | save | groß | Strg+S |
| | Importieren | import | groß | ruft `model.importFile()`, also nur Modelle |
| Favoriten | Favorit anlegen | add | klein | |
| | Favorit entfernen | clear | klein | |
| | je Favorit | run | klein | wächst dynamisch |
| Hardware | Gerät verbinden | device | groß | WebUSB |
| | Arduino verbinden | device | groß | Web Serial |
| | Gerätemonitor | device | groß | öffnet Dokument „Gerät“ |
| | Firmware installieren | download-run | groß | |

6 Gruppen, mit Beispielen und Favoriten oft > 20 Schaltflächen.

### 1.2 Modell: Reiter „Simulation“ (`model-app.ts` Z. 439–471)

| Gruppe | Befehl | Symbol | Größe | Zweck |
|---|---|---|---|---|
| Simulation | Simulieren | run | groß | |
| | Schritt zurück | left | klein | |
| | Schritt vor | right | klein | |
| | Bis Haltepunkt | step-into | klein | nur mit Haltepunkt |
| | Stopp | stop | klein | |
| Zeit und Solver | *(Felder)* Stoppzeit, Schrittweite, Solver, Toleranz, Max. Schritt | – | – | `settings`, eingehängt Z. 199 |
| Ansicht | Bibliothek | new-object | groß | Umschalter, Strg+Umschalt+X |
| | Dateiliste | new-folder | groß | Umschalter, Strg+B |
| | Einpassen | open | klein | |
| | Vergrößern | add | klein | Strg+Plus |
| | Verkleinern | collapse | klein | Strg+Minus |
| | 100 % | reset | klein | Strg+0 |
| | Raster | registers | klein | Umschalter |
| | Abtastzeiten | cycle | klein | Umschalter (Farben) |
| Bearbeiten | Rückgängig | left | klein | Strg+Z |
| | Wiederholen | right | klein | Strg+Y |
| | Drehen | reset | klein | Strg+R |
| | Spiegeln | cycle | klein | Strg+I |
| | Löschen | clear | groß | Entf |
| Modell | C#-Code | build | groß | nur mit verknüpften C#-Blöcken |
| | Exportieren | export | groß | |
| | Link teilen | network | groß | |

5 Gruppen, 21 Befehle + 5 Felder; Ausführen, Darstellung, Editieren und Datei in einem Reiter.

### 1.3 Modell: Reiter „Simulation mit Hardware“ (`model-app.ts` Z. 472–487)

| Gruppe | Befehl | Symbol | Größe | Zweck |
|---|---|---|---|---|
| Lauf | Echtzeit | device | groß | Umschalter |
| | Auf Gerät | download-run | groß | Umschalter |
| | Aufzeichnen | import | groß | |
| | Stopp | stop | groß | dieselbe Funktion wie „Stopp“ in Simulation |
| Gerät | Verbinden | network | groß | Board aus „Zielhardware“ |
| | Trennen | power | groß | |
| | Firmware installieren | chip | groß | |
| Zielhardware | *(Felder)* Board, Endzeit unbestimmt, Speicher | – | – | `boardField`, Z. 201 |
| Zeit und Solver | *(Felder)* wie oben, Stoppzeit ggf. gesperrt | – | – | `settingsHw`, Z. 200 |

### 1.4 Skript: Reiter „Skript“ (`script-app.ts` Z. 91–117)

Live-Skript ist kein eigener Dokumenttyp, sondern eine Ansicht des Skripts.

| Gruppe | Befehl | Symbol | Größe | Zweck |
|---|---|---|---|---|
| Ausführen | Ausführen | run | groß | F5 |
| | Stopp | stop | groß | Umschalt+F5 |
| | Run and Time | delay | groß | Profiler |
| Abschnitt | Abschnitt ausführen | step-over | groß | Strg+Enter |
| | Ausführen und weiter | step-into | groß | Strg+Umschalt+Enter |
| Live | Live-Skript | page | groß | |
| | Link teilen | network | groß | |
| | Drucken/PDF | export | groß | nur nach Live-Lauf |
| Ausgabe | Variablen | watch | groß | Command Window |
| | Leeren | clear | groß | Ausgabe + Diagramme |
| | Publish | export | groß | HTML-Bericht |

### 1.5 C#-Blöcke: Reiter „C#“ (`code-app.ts` Z. 62–68)

| Gruppe | Befehl | Symbol | Größe | Zweck |
|---|---|---|---|---|
| Übersetzen | Kompilieren | build | groß | Strg+B im Editor (global ist Strg+B die Dateiliste) |

### 1.6 Gerät: Reiter „Gerät“ (`monitor-app.ts` Z. 179–198)

| Gruppe | Befehl | Symbol | Größe | Zweck |
|---|---|---|---|---|
| Verbindung | USB-Gerät verbinden | device | groß | |
| | Arduino verbinden | device | groß | |
| | Trennen | stop | groß | |
| CAN | CANable (candleLight) | device | groß | |
| | CANable (slcan) | device | klein | |
| | CAN trennen | stop | klein | |
| | Mitschnitt speichern | save | klein | |
| Firmware | Firmware installieren | download-run | groß | |

### 1.7 Plot-Style: Reiter „Plot-Style“ (`style-app.ts` Z. 166–178)

| Gruppe | Befehl | Symbol | Größe | Zweck |
|---|---|---|---|---|
| Ansicht | Formular | page | groß | Auswahl (active) |
| | JSON | xref (Lupe) | groß | Auswahl (active) |
| Vorschau | Dunkel | theme | groß | Umschalter |

### 1.8 Apps (immer; `apps.ts` Z. 234–240)

Alle mit Symbol `info`, per CSS durch eigenes SVG ersetzt, groß.

| Gruppe | Befehle |
|---|---|
| Regelungstechnik | PID Tuner, SISO-Tool, System-Analysator, Systemidentifikation, MPC Designer |
| Signale | Signal Editor |
| Hardware | Kennlinie erstellen |
| Lernen | Regelungstechnik-Labor |
| Import | .m-Import |

### 1.9 Lernen (immer; `studio-app.ts` Z. 136–153)

| Gruppe | Befehl | Symbol | Größe |
|---|---|---|---|
| Kurse | Kursübersicht | book | groß |
| | je Kurs „Titel (n %)“ | page | klein |
| Ansicht | Lernpanel | info | groß, Umschalter |
| | Kurse neu laden | refresh | klein |
| Fortschritt | Exportieren | export | klein |
| | Importieren | import | klein |

### 1.10 Ansicht (Shell, immer; `app-shell.ts` Z. 229–246)

| Gruppe | Befehl | Symbol | Größe |
|---|---|---|---|
| Navigation | (Startseite) | Symbol der ersten App | groß |
| | Zurück / Vor | left / right | klein |
| Darstellung | Hell/Dunkel | theme | groß |
| | Ribbon einklappen | collapse | groß |
| Fenster | Vollbild | fullscreen | groß |

### 1.11 Befund

- **Doppelt**: Gerät verbinden/Arduino verbinden/Firmware (Start, Modell-Hardware, Gerät: dreimal), Stopp (Simulation und Hardware), Link teilen (Modell, Skript), Exportieren/Importieren (Start, Modell, Lernen), Felder „Zeit und Solver“ (zwei Reiter).
- **Falscher Ort**: Zoom/Raster/Bibliothek/Dateiliste im Reiter „Simulation“; „Importieren“ (nur Modelle) im allgemeinen Start; „Link teilen“ unter „Live“; „Leeren“ und „Publish“ unter „Ausgabe“.
- **Namenskonflikte**: Gruppe „Ansicht“ in Modell, Plot-Style und Lernen neben dem Shell-Reiter „Ansicht“; Gruppe „Hardware“ in Start und Apps; Gruppe „Lernen“ in Apps und Reiter „Lernen“.
- **Fehlt im Ribbon** (nur Tastatur/Kontextmenü): Kopieren/Einfügen/Duplizieren/Alles markieren (Strg+C/V/D/A), Leitung automatisch verlegen, Signalname, Haltepunkt, Daten-Inspektor und Diagramme (nur im Ausgabe-Panel).

---

## 2 Soll

Regeln: höchstens 4–6 Gruppen je Reiter; jeder Befehl genau einmal; häufige Befehle groß, seltene klein (drei pro Spalte) – seltene, die ohnehin in einer Gruppe stehen, findet man zusätzlich über `Gruppe ▾`; Tastenkürzel immer im Tooltip, Form „Text (Strg+X)“. Gruppennamen nie gleich einem Reiternamen.

Reiterfolge: **Start · [Dokumentreiter] · Apps · Lernen · Ansicht (Shell)**. Der erste Dokumentreiter ist der Arbeitsreiter (wird beim Dokumentwechsel gewählt, `studio-app.ts` Z. 75).

### 2.1 START (für alle Dokumente gleich)

| Gruppe | Befehle (G = groß, k = klein) |
|---|---|
| Datei | **Neu ▾** als 4 kleine: Modell, Skript, C#-Blöcke, Plot-Style (k) · Speichern (G, Strg+S) · Ordner öffnen (k) · Ordner schließen (k, neues Symbol) |
| Beispiele | Beispiele (k, je Eintrag); bei mehr als 6 nur die drei ersten und den Rest über `Beispiele ▾` – besser: ein großer Knopf „Beispiel …“, der einen `listDialog` mit allen Beispielen öffnet |
| Importieren | .m-Import (k, aus Apps verschoben) · Modell importieren (k, umbenannt aus „Importieren“) |
| Favoriten | Favoriten (k) · Favorit anlegen (k) · Favorit entfernen (k) |
| Gerät | Gerätemonitor (G) · Firmware installieren (k) |

Weg: „Gerät verbinden“ und „Arduino verbinden“ aus Start (stehen im Reiter Gerät bzw. Modell → HARDWARE).

### 2.2 Modell (vier Reiter wie Simulink, schlank)

**SIMULATION** – nur laufen lassen und Ergebnisse

| Gruppe | Befehle |
|---|---|
| Vorbereiten | *(Felder)* Stoppzeit, Schrittweite, Solver, Toleranz, Max. Schritt (bleiben `settings`; Gruppenname im `place`-Aufruf anpassen) |
| Simulieren | Simulieren (G, run; neues Kürzel F5) · Stopp (G, stop, Umschalt+F5) |
| Schrittweise | Schritt zurück (k, step-out) · Schritt vor (k, step-over) · Bis Haltepunkt (k, continue) |
| Ergebnisse | Daten-Inspektor (G, chart; `output.show('data')`) · Diagramme (k, chart/hmi; `output.show('figs')`) |

**HARDWARE** (umbenannt aus „Simulation mit Hardware“; nur Board, Verbindung, Lauf)

| Gruppe | Befehle |
|---|---|
| Zielhardware | *(Felder)* Board, Endzeit unbestimmt, Speicher |
| Verbindung | Verbinden (G, device) · Trennen (k, neues Symbol „trennen“ oder `unforce`-Stil; nicht `power`) · Firmware installieren (k, download) |
| Ausführen | Echtzeit (G, Umschalter, autostart/delay) · Auf Gerät (G, Umschalter, download-run) · Aufzeichnen (G, neues Symbol Aufnahme-Punkt; bis dahin `memory`) · Stopp (G, stop) |
| Zeit | *(Felder)* Stoppzeit, Schrittweite (Solver gehört zur Simulation; falls auf dem Gerät nötig, hier nur lesend) |

Hinweis: Stopp steht hier und in SIMULATION; das ist die einzige bewusste Doppelung (wie Simulink: Stopp gehört zum jeweiligen Lauf). Alternativ in beiden derselbe Befehl, aber nur in dem Reiter aktiv, dessen Lauf läuft.

**MODELLIEREN**

| Gruppe | Befehle |
|---|---|
| Bibliothek | Bibliothek (G, Umschalter, new-object, Strg+Umschalt+X) · C#-Code (k, build) |
| Bearbeiten | Rückgängig (k, Strg+Z) · Wiederholen (k, Strg+Y) · Löschen (k, Entf) · Kopieren (k, Strg+C) · Einfügen (k, Strg+V) · Duplizieren (k, Strg+D) |
| Block | Drehen (k, Strg+R) · Spiegeln (k, Strg+I) · *(später)* Größe zurücksetzen (k) |
| Signale | Signalname … (k) · Haltepunkt … (k) · Leitung neu verlegen (k) – wie im Kontextmenü, wirken auf die markierte Leitung |
| Modell | Exportieren (k, export) · Link teilen (k) |

Subsystem anlegen/öffnen: heute nur über Bibliothek und Doppelklick; ein Knopf „Subsystem aus Auswahl“ wäre ein neues Feature, im Soll nur als Platz in Gruppe „Block“ vorgesehen.

**FORMAT** (Ansicht des Diagramms; nicht „Ansicht“ wegen des Shell-Reiters)

| Gruppe | Befehle |
|---|---|
| Zoom | Einpassen (G, fullscreen-artig, neues Symbol; Leertaste/Strg+0 klären) · Vergrößern (k, Strg+Plus) · Verkleinern (k, Strg+Minus) · 100 % (k, Strg+0) |
| Anzeige | Raster (k, Umschalter) · Abtastzeiten (k, Umschalter) · Dateiliste (k, Umschalter, Strg+B) |
| Ausrichten | *(später)* Links/Oben/Verteilen (k) – nur Platz |

### 2.3 Skript (drei Reiter wie MATLAB EDITOR/LIVE EDITOR/PLOTS)

**EDITOR**

| Gruppe | Befehle |
|---|---|
| Ausführen | Ausführen (G, F5) · Stopp (G, Umschalt+F5) · Run and Time (k) |
| Abschnitt | Abschnitt ausführen (G, Strg+Enter) · Ausführen und weiter (k, Strg+Umschalt+Enter) |
| Ausgabe | Command Window (k, umbenannt aus „Variablen“, terminal) · Leeren (k, neues Symbol „Radiergummi“, nicht Mülleimer) |

**LIVE / PUBLIZIEREN**

| Gruppe | Befehle |
|---|---|
| Live-Skript | Als Live-Skript ausführen (G, page) |
| Teilen | Publish HTML (G, export) · Drucken/PDF (k, neues Symbol Drucker) · Link teilen (k) |

**PLOTS**

| Gruppe | Befehle |
|---|---|
| Diagramme | Diagramme zeigen (G, chart; `output.show('figs')`) · Daten-Inspektor (k) |
| Stil | Plot-Style neu (k, theme) |

Ist der Platz knapp, PLOTS weglassen und „Diagramme“ in EDITOR › Ausgabe aufnehmen – dann zwei Skriptreiter.

### 2.4 C#-Blöcke: Reiter C#

Unverändert: Übersetzen › Kompilieren (G, Tooltip „(Strg+B im Editor)“). Optional Gruppe „Modell“: zurück zum Modell (k).

### 2.5 Gerät: Reiter GERÄT

| Gruppe | Befehle |
|---|---|
| Verbindung | USB-Gerät verbinden (G, device) · Arduino verbinden (k, device) · Trennen (k, gleiches Symbol wie Modell › HARDWARE) |
| CAN | CANable candleLight (G, can) · CANable slcan (k, can) · CAN trennen (k) · Mitschnitt speichern (k, save) |
| Firmware | Firmware installieren (G, download) |

### 2.6 Plot-Style

| Gruppe | Befehle |
|---|---|
| Bearbeiten als | Formular (G, page) · JSON (G, neues Symbol `{}`; bis dahin `log`) |
| Vorschau | Dunkel (G, theme) |

(Gruppe „Ansicht“ umbenannt wegen Shell-Reiter.)

### 2.7 APPS

| Gruppe | Befehle |
|---|---|
| Regelungstechnik | PID Tuner, SISO-Tool, System-Analysator, MPC Designer |
| Systemidentifikation | Systemidentifikation, Kennlinie erstellen (aus „Hardware“) |
| Signale | Signal Editor |

.m-Import → START › Importieren; Regelungstechnik-Labor → LERNEN › Kurse.

### 2.8 LERNEN

| Gruppe | Befehle |
|---|---|
| Kurse | Kursübersicht (G, book) · Regelungstechnik-Labor (G, aus Apps, eigenes SVG) · je Kurs (k) |
| Panel | Lernpanel (G, Umschalter; Symbol `book` statt `info`) · Kurse neu laden (k) |
| Fortschritt | Exportieren (k) · Importieren (k) |

### 2.9 ANSICHT (Shell)

Unverändert. Die App-Gruppe „Ansicht“ wird überall umbenannt, damit „Ansicht“ nur noch der Shell-Reiter ist. Optional: „Dateiliste“ (Strg+B) hierhin, weil sie für alle Dokumente gilt – dann aus Modell › FORMAT streichen. Das braucht einen Weg, der Shell einen App-Befehl in ihren Reiter zu geben; einfacher: Dateiliste bleibt in START als kleiner Umschalter in „Datei“.

---

## 3 Begründung

- **Ein Reiter = eine Tätigkeit** (Simulink: SIMULATION, MODELING, FORMAT, HARDWARE; MATLAB: HOME, EDITOR, LIVE EDITOR, PLOTS, APPS). Wer simuliert, sieht nur Zeit, Solver, Start/Stopp und Ergebnisse; wer zeichnet, nur Editierbefehle.
- **Nichts doppelt**: Geräteverbindung lebt im Modell nur unter HARDWARE, sonst nur im Gerätedokument; Start behält nur „Gerätemonitor“ und „Firmware“ als Einstieg ohne Modell.
- **Kürzer**: max. 5 Gruppen, große Knöpfe nur für das, was man pro Minute drückt (Simulieren, Stopp, Ausführen, Speichern, Bibliothek).
- **Felder mitnehmen**: „Zeit und Solver“ gehört zum Simulieren; im HARDWARE-Reiter nur, was dort wirkt (Stoppzeit, Schrittweite, Speicher).
- **Namen eindeutig**: keine Gruppe heißt wie ein Reiter (Ansicht, Hardware, Lernen).
- **Tastenkürzel** im Tooltip machen das Ribbon zur Lernhilfe; fehlende Kürzel (F5 für Simulieren) angleichen an Skript.

Technisch zu beachten:
1. `model-app.ts` Z. 70 (`SIM_TAB`, `HW_TAB`) und Z. 199–201 (`place(..., 'Zeit und Solver'/'Zielhardware')`) bei Umbenennung anpassen.
2. `studio-app.ts` Z. 75 wählt beim Dokumentwechsel `.rb-tab[1]`: das bleibt der erste Dokumentreiter (SIMULATION bzw. EDITOR). Gewollt.
3. Tab-IDs pro Dokumentart eindeutig machen (`model-sim`, `model-hw`, `model-edit`, `model-format`, `script-editor` …), statt überall `doc`, damit die Shell (`tabOf` je Pfad) nicht falsch springt.
4. Dropdowns (Neu ▾, Beispiele ▾) gibt es in ui-shell nicht. Entweder kleine Knöpfe + Gruppenmenü (heute möglich) oder ui-shell um `menu?: RibbonCommand[]` an `RibbonCommand` erweitern (Split-Button; das Gruppenmenü `openGroupMenu` in `app-shell.ts` Z. 287 ist die Vorlage).

---

## 4 Verschoben / umbenannt

| Befehl | von | nach |
|---|---|---|
| Ordner öffnen / schließen | Start › Ordner (groß) | START › Datei (klein) |
| Neu: Modell … Plot-Style | Start › Neu (groß) | START › Datei (klein) |
| Importieren | Start › Datei | START › Importieren, „Modell importieren“ |
| .m-Import | Apps › Import | START › Importieren |
| Gerät verbinden, Arduino verbinden | Start › Hardware | entfällt (GERÄT › Verbindung, Modell › HARDWARE) |
| Gerätemonitor, Firmware installieren | Start › Hardware | START › Gerät |
| Zeit und Solver (Felder) | Simulation | SIMULATION › Vorbereiten |
| Schritt zurück/vor, Bis Haltepunkt | Simulation › Simulation | SIMULATION › Schrittweise |
| Stopp | Simulation › Simulation (klein) | SIMULATION › Simulieren (groß) |
| Bibliothek | Simulation › Ansicht | MODELLIEREN › Bibliothek |
| C#-Code | Simulation › Modell | MODELLIEREN › Bibliothek |
| Dateiliste | Simulation › Ansicht | FORMAT › Anzeige (oder START › Datei) |
| Einpassen, Vergrößern, Verkleinern, 100 % | Simulation › Ansicht | FORMAT › Zoom |
| Raster, Abtastzeiten | Simulation › Ansicht | FORMAT › Anzeige |
| Rückgängig, Wiederholen, Löschen | Simulation › Bearbeiten | MODELLIEREN › Bearbeiten |
| Drehen, Spiegeln | Simulation › Bearbeiten | MODELLIEREN › Block |
| Exportieren, Link teilen (Modell) | Simulation › Modell | MODELLIEREN › Modell |
| neu: Kopieren, Einfügen, Duplizieren | nur Tastatur | MODELLIEREN › Bearbeiten |
| neu: Signalname, Haltepunkt, Leitung neu verlegen | nur Kontextmenü | MODELLIEREN › Signale |
| neu: Daten-Inspektor, Diagramme | nur Ausgabe-Panel | SIMULATION › Ergebnisse, Skript › PLOTS |
| Reiter „Simulation mit Hardware“ | – | „Hardware“ |
| Gerät › Verbinden/Trennen/Firmware (Modell) | Simulation mit Hardware › Gerät | HARDWARE › Verbindung |
| Lauf (Echtzeit, Auf Gerät, Aufzeichnen, Stopp) | Simulation mit Hardware › Lauf | HARDWARE › Ausführen |
| Reiter „Skript“ | – | „Editor“ + „Live / Publizieren“ (+ „Plots“) |
| Variablen | Skript › Ausgabe | EDITOR › Ausgabe, „Command Window“ |
| Live-Skript | Skript › Live | LIVE › Live-Skript, „Als Live-Skript ausführen“ |
| Publish, Drucken/PDF, Link teilen (Skript) | Skript › Ausgabe/Live | LIVE › Teilen |
| Plot-Style › Gruppe „Ansicht“ | – | „Bearbeiten als“ |
| Kennlinie erstellen | Apps › Hardware | APPS › Systemidentifikation |
| Regelungstechnik-Labor | Apps › Lernen | LERNEN › Kurse |
| Lernen › Gruppe „Ansicht“ | – | „Panel“ |

---

## 5 Symbole

### 5.1 Falsch oder irreführend (Ist)

| Ort | Befehl | Ist | Problem | Vorschlag |
|---|---|---|---|---|
| Start | **Ordner schließen** | clear (Mülleimer) | klingt nach Löschen | **neu `close-folder`** (Ordner mit rotem X); Notlösung `logout` |
| Start | Favorit entfernen | clear | entfernt nur die Schaltfläche | neu `remove` (rotes Minus); Notlösung `clear` ist hier vertretbar |
| Modell | Einpassen | open (Ordner) | hat nichts mit Ordnern zu tun | neu `zoom-fit`; Notlösung `fullscreen` |
| Modell | Vergrößern | add (grünes Plus) | wie „hinzufügen“ | neu `zoom-in`; Notlösung `xref` (Lupe) |
| Modell | Verkleinern | collapse (Ribbon einklappen) | gleiches Symbol wie Shell-Befehl | neu `zoom-out` |
| Modell | 100 % | reset | wie Drehen | neu `zoom-100`; Notlösung `xref` |
| Modell | Raster | registers (Tabelle) | geht | neu `grid` |
| Modell | Abtastzeiten | cycle | gleich wie Spiegeln | `delay` (Uhr) |
| Modell | Rückgängig / Wiederholen | left / right | gleich wie Schritt zurück/vor und Shell Zurück/Vor | neu `undo` / `redo` (gebogene Pfeile) |
| Modell | Drehen | reset | gleich wie 100 % | neu `rotate`; Notlösung `refresh` |
| Modell | Spiegeln | cycle (Play + Balken) | sieht aus wie „Zyklus starten“ | neu `flip` |
| Modell | Schritt zurück / vor | left / right | gleich wie Undo/Redo | `step-out` / `step-over` oder neu `step-back`/`step-forward` |
| Modell | Bis Haltepunkt | step-into | „hineinspringen“ | `continue` (Balken + Play) oder `breakpoint` |
| Modell | Bibliothek | new-object (Blatt +) | geht | `stack` oder neu `library` |
| Modell | Dateiliste | new-folder (Ordner +) | klingt nach „neuer Ordner“ | `open` oder neu `sidebar` |
| Modell, Skript | Link teilen | network | Netzwerkbaum | neu `link`/`share` |
| Modell | Verbinden | network | sonst `device` | `device` (einheitlich) bzw. `wifi`/neu `plug` |
| Modell | Trennen | power (Blitz) | Blitz = Strom/Energie | neu `unplug`; Notlösung `unforce`-Stil oder `stop` wie Gerät |
| Modell | Firmware installieren | chip | anderswo `download-run` | einheitlich `download` (lädt Firmware, startet nichts) |
| Modell | Echtzeit | device | ist kein Gerät, sondern Uhrtakt | `delay` (Uhr) oder `autostart` |
| Modell | Aufzeichnen | import (Datei mit Pfeil) | wie Importieren | neu `record` (roter Punkt); Notlösung `memory` |
| Skript | Live-Skript | page (HMI-Bild) | geht | neu `live`; Notlösung `book` |
| Skript | Drucken/PDF | export | gleich wie Publish/Exportieren | neu `print` |
| Skript | Leeren | clear (Mülleimer) | leert nur die Ausgabe | neu `eraser`; Mülleimer nur für Löschen |
| Skript | Variablen | watch (Auge) | geht (Watch-Fenster) | `terminal` wenn „Command Window“ |
| Start | Arduino/Gerät verbinden, Gerätemonitor | dreimal device | nicht unterscheidbar | Monitor `chart`/`hmi`, Verbinden `device` |
| Gerät | Trennen, CAN trennen | stop | Stopp = Lauf beenden | wie Modell „Trennen“ (`unplug`) |
| Gerät | CANable | device | `can` existiert | `can` |
| Plot-Style | JSON | xref (Lupe) | Lupe = suchen | `log` (Textblatt) oder neu `code` |
| Lernen | Lernpanel | info | geht | `book` |
| Apps | alle | info + CSS-Ersatz | funktioniert, aber Hack | in ui-shell eigene Symbole erlauben (s. 5.3) |

Mülleimer (`clear`) bleibt nur für **Löschen** (Modell › Löschen).

### 5.2 Neue Symbole für ui-shell (`src/shell/icons.ts`, gleicher Stil 32×32, zweifarbig)

`close-folder`, `zoom-in`, `zoom-out`, `zoom-fit`, `zoom-100`, `undo`, `redo`, `rotate`, `flip`, `grid`, `link`, `print`, `record`, `unplug`, `eraser`, `remove`. Vorschlag für `close-folder` (Ordnerform von `new-folder`, rot statt grün):

```ts
"close-folder": svg`<path d="M3 8h10l3 3h13v16H3z" fill=${Y} stroke=${OD}/><circle cx="23" cy="22" r="6" fill=${R} stroke=${RD}/><path d="M20.5 19.5l5 5M25.5 19.5l-5 5" stroke="#fff" stroke-width="2.5" stroke-linecap="round"/>`,
```

### 5.3 Eigene Symbole ohne ui-shell-Änderung

Bis ui-shell erweitert ist: wie `apps.ts` (`appIconStyles`) per CSS. Der Befehl braucht einen eindeutigen Tooltip-Anfang, z. B. `title: 'Ordner schließen: …'`, dann

```css
.rb-cmd[title^="Ordner schließen:"] > svg { display: none; }
.rb-cmd[title^="Ordner schließen:"]::before { content: ""; display: block; width: 32px; height: 32px;
  background: url("data:image/svg+xml,…") center / contain no-repeat; }
```

(bei `size: 'small'` 16 px). Sauberer ist eine Erweiterung von ui-shell: `icon: IconName | SVGTemplateResult` in `RibbonCommand` und `icon()` in `icons.ts`, oder `registerIcon(name, svg)`. Dann entfällt auch der CSS-Hack für die Apps.
