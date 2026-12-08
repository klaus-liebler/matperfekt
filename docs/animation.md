# Konzept: Animation und Bedienelemente

Stand: 6. Dezember 2026. Vorbilder: ipywidgets (`interact`) in Jupyter, WinFACT Flexible Animation Builder (FAB) bzw.
GUI-Block in BORIS, Simulink Dashboard. Anlass: Die Versuche aus `regelungstechnik/rt_labor` sollen in MatPerfekt laufen.

## Was die rt_labor-Versuche brauchen

Die 16 Kapitel mit 35 Versuchen lassen sich in vier Muster einteilen:

| Muster | Beispiele | Was passiert |
|---|---|---|
| **A. Lebende Anlage** | Segelboot, Dusche, Füllstand (Torricelli), Fliehkraftpendel, Ventilator-Kennlinie | Simulation läuft in Echtzeit, eine Zeichnung der Anlage bewegt sich mit, Schieber und Knöpfe greifen ein (Wind, „Jemand spült“), Linienschreiber und Messwerte daneben |
| **B. Parameterstudie** | Sprungantworten, PID im Kreis, Wind-up, Einstellregeln, Bode zusammensetzen, Nyquist | Schieber/Auswahl ändern → alles neu rechnen → Diagramme und Kennwerte neu |
| **C. Ziehen im Diagramm** | Pole in der s-Ebene, Wendetangente, Kennlinienpunkte | Griffe in einem Diagramm sind die Eingabe |
| **D. Anklickbares Schaubild** | Wirkungsplan (Kapitel 2) | Klick auf ein Element zeigt Erklärung |

Dazu kommen in jedem Versuch Text, Formeln und Aufgaben „Ausprobieren“: Das deckt in MatPerfekt das Lernsystem ab.

## Vorschlag: drei Bausteine

### 1. Animationsfläche (Panel), deklarativ

Eine Fläche mit Grafikobjekten, deren Eigenschaften an Signale gebunden sind. Objekte: Rechteck, Kreis/Ellipse, Linie,
Polylinie/Polygon, Pfeil, Text, Bild (auch SVG), Gruppe (verschieben, drehen, skalieren), dazu fertige Anlagenteile
(Tank mit Füllstand, Rohr, Ventil, Zeiger/Gauge, Balken, Lampe, Spur/Kielwasser) und ein Live-Linienschreiber.

Jede Eigenschaft ist eine Zahl oder ein **kurzer Ausdruck über Signalnamen**, etwa `y: 200 - 4*h`, `rotate: psi`,
`fill: T > 39 ? "red" : "blue"`. Die Ausdrücke rechnet die Oberfläche je Bild selbst aus (kleiner, sicherer Formelparser
in TypeScript, kein `eval`). Grund: 60 Bilder je Sekunde ohne Umweg über .NET, und dieselbe Fläche funktioniert bei
Simulation, Echtzeit und Monitor & Tune am ESP32, weil sie nur Signalwerte braucht.

**Bedienelemente** sind ebenfalls Objekte der Fläche: Schieber, Drehknopf, Schalter, Taster, Auswahl, Zahlenfeld.
Sie schreiben benannte Werte. Ein Taster kann einen Impuls oder einen Sprung erzeugen („Jemand spült“).

Gespeichert wird die Fläche als JSON (eigene Projektdatei `*.mpa.json` oder eingebettet im Block, siehe Frage 2).

### 2. Im Modell: Block „Animation“

Ein Block mit beliebig vielen Eingängen (benannt, z. B. `psi`, `y`, `ruder`) und Ausgängen (die Bedienelemente). Doppelklick
öffnet die Fläche als Fenster oder Reiter neben dem Scope. Bedienelemente sind einstellbar während des Laufs, wie heute
schon „Variable Value“ (über `tune`), auch auf dem Gerät. Damit wird Muster A ein ganz normales Modell: Die Bootsdynamik ist
ein C#-Block oder Standardblöcke, der Autopilot ein PID, die Zeichnung die Animationsfläche.

### 3. In Skripten: `Interact` und Panels aus C#

Analog zu ipywidgets für die Muster B und C:

```csharp
Interact((double Kp, double Tn, string art) => {
    var G = Tf(1, new[] { 2.0, 3, 1 });
    var R = art == "PI" ? Pid(Kp, Kp / Tn) : Pid(Kp);
    Step(Feedback(R * G, 1));
    Show("Überschwingen", Stepinfo(Feedback(R * G, 1)).Overshoot, "%");
}, Slider("Kp", 0.1, 10, 1), Slider("Tn", 0.5, 20, 5, log: true), Choice("art", "P", "PI"));
```

Die Funktion bleibt im Skript-Worker registriert (der Workspace lebt dort ohnehin weiter). Jede Änderung an einem Schieber
schickt die Werte hin, die Funktion läuft erneut, Diagramme und Werte werden ersetzt. Schnelles Ziehen wird gedrosselt
(höchstens ein Lauf gleichzeitig, der letzte Wert gewinnt).

Für Muster C bekommen Diagramme **Griffe**: `Handle("p1", -1, 0.5)` liefert einen ziehbaren Punkt, dessen Lage als Parameter
in dieselbe Funktion geht. Für Muster D bekommen Objekte der Animationsfläche ein `onClick`, das einen Text zeigt oder einen
Wert setzt.

Aus Skripten lässt sich eine Animationsfläche auch bauen und an ein Modell hängen (`var p = new Panel(); p.Tank(...);
m.Add("Animation", p)`), ebenso an eine selbst geschriebene Zeitschleife (`Animate(dt, t => …)`) für Fälle ohne Modell.

## Bearbeiten der Fläche

- **Schritt 1:** Eigenschaftsliste (Objekt auswählen, Werte und Ausdrücke eintragen), Verschieben mit der Maus, Vorschau mit
  Testwerten. Dazu SVG-Import: Elemente mit `id` bekommen Bindungen. So lassen sich schöne Zeichnungen aus Inkscape übernehmen.
- **Schritt 2 (später):** richtiger grafischer Editor wie FAB mit Werkzeugleiste, Raster, Ausrichten, Bibliothek von
  Anlagenteilen.

## Portieren der rt_labor-Versuche

Als **Kurs im Lernsystem** („Regelungstechnik-Labor“): Text und Aufgaben als Markdown, jeder Versuch startet ein Modell
mit Animationsfläche (Muster A) oder ein Skript mit `Interact` (B, C). Vorschlag für die erste Runde (je Muster mindestens
einer): Segelboot, Dusche, Füllstand, Pole verraten das Verhalten, PID-Regler im Regelkreis, Wind-up, Bode zusammensetzen,
Wirkungsplan. Danach der Rest kapitelweise.

## Reihenfolge der Umsetzung

1. Formelparser und Animationsfläche (Renderer, Grundobjekte, Bedienelemente) mit Tests
2. Block „Animation“ im Modell, Echtzeit und Tune, Fenster/Reiter; e2e-Test mit dem Segelboot
3. `Interact`, `Slider`/`Choice`/`Toggle`/`Button`, `Handle` in der Skript-API (C# + Host), Tests in C# und e2e
4. Eigenschaftseditor, SVG-Import
5. Kurs „Regelungstechnik-Labor“ mit den acht Pilotversuchen, Prüfungen im Lernsystem
6. Rest der Versuche, Anlagenbibliothek, grafischer Editor

## Entscheidungen (Klaus, 6.12.2026) und Stand

1. **Bearbeiten:** deklarativ (Eigenschaften, Ausdrücke, C#-API); den vollgrafischen FAB-Editor erst später.
2. **Speicherort:** Die Fläche ist eine eigene Projektdatei (`*.mpa.json`), der Block „Animation“ verweist darauf.
3. **Portieren:** als Tutorial (nicht im Lernsystem): Navigation links, Erklärspalte, Versuchsbereich. Format und Aufruf
   mit `?openAndShow=` in [tutorial.md](tutorial.md).
4. **rt_labor:** wird durch MatPerfekt ersetzt.

Erledigt: Formelparser und Animationsfläche, `Interact`/`Live` mit Bedienelementen, Griffen, Klicks und Messwerten,
alle 35 Versuche als Tutorial „Regelungstechnik-Labor“ (`web/tutorials/regelungstechnik`), nur mit Blöcken und der
allgemeinen API (Totzeit in `Tf`, `Pidstd`, `InflectionTangent`, `Start`/`Advance`, `Show(m)`, Block „Mathematische
Funktion“), getestet mit vitest (`tutorial-scripts.test.ts`) und im Browser. Das Segelboot kehrt mit Regelung auf die Sollroute zurück.

Offen: Block „Animation“ im Modell mit `*.mpa.json` (Muster A aus einem Simulink-Modell statt aus einem Skript),
Eigenschaftseditor und SVG-Import.

Startzeit (6.12.2026, Dev-Server, lokal gemessen): Früher übersetzte Roslyn beim ersten Skript die ganze Skript-API im Browser
(etwa 11 s) und danach jedes Versuchsskript (0,5 bis 2 s). Jetzt ist die Skript-API beim Bauen übersetzt
(`dotnet/MatPerfekt.ScriptApi`, eingebettet in MatPerfekt.Compiler) und die Versuche liegen vorübersetzt im Tutorial-Bündel.
Vorübersetzte Versuche laufen ohne Roslyn (`CompiledScript.cs` benutzt keinen Roslyn-Typ), Roslyn (etwa 3,9 MB Brotli)
wird für Tutorials gar nicht geladen. Erster Versuch fertig: 12,6 s vorher, 0,8 s jetzt. Wechsel zwischen Versuchen:
0,5 bis 1,1 s vorher, 40 bis 150 ms jetzt.

### Animation mit Diagramm-Mitteln (8.12.2026)

Neben der Animationsfläche (`Scene`) gibt es den MATLAB-Weg über Grafikobjekte im Diagramm: `Patch`, `Hgtransform` mit
`Makehgtform`, `Animatedline`, `Drawnow` und `Pause` (`Api/Hg.cs`, Übersicht in [script-api.md](script-api.md)). Er
braucht keine Formeln über Signale: Das Skript setzt in seiner Schleife oder in `Live` die Matrix einer Gruppe und
ergänzt Punkte. Für Lehrveranstaltungen, die MATLAB-Code zeigen, ist das der vertrautere Weg; für gestaltete Versuche
(Wellenmuster, Pfeile, Klicks) bleibt die Animationsfläche. Vergleich am selben Boot: Tutorial-Versuch `boot` (Scene)
und `examples/skripte/16-segelboot-plot.cs` (nur Diagramm).

### Ein Versuchsbereich für Tutorial und Skript-Editor (8.12.2026)

Die frühere Zweiteilung (`tutorial/experiment.ts` mit allem, `script/interaction.ts` nur mit `Interact`) ist
zusammengeführt: `experiment/session.ts` hält den Zustand und spricht mit `Ui.cs` (Takt, Werte, Taster, Klicks,
höchstens eine Anfrage unterwegs), `experiment/area.ts` zeigt Flächen, Linienschreiber, `Show(m)`, Diagramme, Messwerte und
Bedienelemente. Das Tutorial nutzt den Bereich als Ganzseiten-Ansicht, der Skript-Editor schmal über seinen Diagrammen
(`compact`). Damit laufen `boot.cs`, `dusche.cs` und `pole.cs` unverändert auch im Editor.
