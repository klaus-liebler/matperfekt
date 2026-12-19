# Tutorials: interaktive Versuche zum Mitliefern

Ein Tutorial ist eine einzelne JSON-Datei mit Kapiteln und Versuchen, die zusammen mit MatPerfekt ausgeliefert wird.
Jeder Versuch hat einen Erklärtext, eine Liste „Ausprobieren“ und ein C#-Skript, das Diagramme, Animation und
Bedienelemente erzeugt. Mitgeliefert werden zwei Tutorials:

| Tutorial | Inhalt | Quelle |
|---|---|---|
| **Regelungstechnik-Labor** | 16 Kapitel, 35 Versuche; ersetzt rt_labor | `web/tutorials/regelungstechnik` |
| **Automatisierungstechnik-Labor** | 6 Kapitel, 47 Versuche zur Vorlesung Automatisierungstechnik: Steuern und Regeln, Modellbildung, Identifikation, Reglereinstellung, digitale Logik, Zeitglieder, Zähler und Schaltwerke mit den SPS-Bausteinen nach IEC 61131-3 | `web/tutorials/automatisierungstechnik` |

Beide öffnet das Startfenster oder die App **Lernen** in einem neuen Tab (`web/src/workspaces/apps.ts`).

## Aufruf

```
index.html?openAndShow=tutorials/regelungstechnik.json#boot
index.html?openAndShow=tutorials/automatisierungstechnik.json#ton
```

`openAndShow` zeigt nur das Tutorial, ohne Ribbon und Projekt (`web/src/main.ts`, `web/src/tutorial/standalone.ts`).
Der Pfad ist relativ zur App oder eine URL mit gleichem Ursprung. Der Teil nach `#` wählt den Versuch, Zurück und Weiter
im Browser funktionieren. Aufbau der Seite wie in rt_labor: links Navigation, in der Mitte Erklärung und Aufgaben,
rechts der Versuch (Diagramme/Animation oben, Messwerte, Bedienelemente unten). „Nur Versuch“ blendet die Mitte aus.

## Workspace konservieren und zurück zu MatPerfekt

Der Knopf unten in der Navigation hält den Versuch an (Live), nimmt seine Variablen und sein Skript mit und öffnet im
selben Tab MatPerfekt (`index.html` ohne `openAndShow`, `web/src/tutorial/handover.ts`). Dort steht das Skript als neue
Datei `<id>.cs` im offenen Ordner (`boot 2.cs`, wenn es `boot.cs` schon gibt; ohne Ordner als ungespeicherter Tab) und
ist in der Skript-Ansicht offen; die Variablen liegen im Workspace, das Command Window nennt sie.

- Übertragbar: `double`, `int`, `bool`, `string`, `double[]`, `Matrix`, `Tf`, `Ss` (mit Name und Totzeit),
  `TimeSeries` (Signale, auch aus To-Workspace-Blöcken) und `SimResult` (`Api/WorkspaceTransfer.cs`).
- Nicht übertragbar sind Modelle, Bedienelemente, Funktionen und eigene Typen: Das Command Window nennt sie mit Typ;
  das Skript erzeugt sie neu. Mehr als etwa 2 MB (lange Simulationsergebnisse) gehen ebenfalls nicht mit.
- Übergeben wird der aktuelle Stand, auch was `Live` oder die Bedienung seit dem Start geändert hat: Die Versuchsskripte
  sind mit Variablenbeobachtung (`Workspace.Watched`) vorübersetzt, wie Skripte im Editor.
- Jeder Versuch beginnt weiter mit leerem Workspace; übergeben wird nur der gerade angezeigte.

## Quellen und Bündeln

Quellordner `web/tutorials/<name>/`:

- `tutorial.json`: `title`, `description`, `chapters[]` mit `title` und `experiments[]` (`id`, `title`)
- `<id>.html`: Erklärtext (HTML-Ausschnitt, Formeln mit `<i>`, `<sub>`, Klasse `formel` für abgesetzte Formeln) mit den
  Aufgaben „Ausprobieren“ als `<ol class="aufgaben">` (höchstens eine je Seite, der Bündler prüft das). Die App setzt
  die Überschrift „Ausprobieren“ davor und rahmt die Liste (`pageHtml` in `web/src/tutorial/tutorial.ts`); die Liste darf
  an beliebiger Stelle im Text stehen.
- Altform: `tasks[]` (Aufgaben als HTML-Texte) im Manifest oder in der gebündelten Datei wird noch gelesen und hinter den
  Text gehängt. Hat eine Seite beides, gilt das HTML (Warnung in der Konsole).
- `<id>.cs`: C#-Skript des Versuchs

Gebündelt wird mit

```
cd web
node scripts/tutorial.mjs tutorials/regelungstechnik public/tutorials/regelungstechnik.json
node scripts/tutorial.mjs tutorials/automatisierungstechnik public/tutorials/automatisierungstechnik.json
```

Ergebnis: `{ format: "matperfekt-tutorial", version: 1, title, description, api, chapters: [{ title, experiments: [{ id,
title, text, tasks, script, compiled }] }] }`. Beim Bündeln werden die Skripte vorübersetzt (`dotnet/MatPerfekt.Tool`,
braucht das .NET-SDK): `compiled` ist die Assembly als Base64, `api` die Kennung der Skript-API, gegen die übersetzt
wurde. Die App führt `compiled` direkt aus und lädt Roslyn dafür gar nicht (`dotnet/MatPerfekt.Compiler/CompiledScript.cs`). Passt `api` nicht zur geladenen Skript-API (API
geändert, nicht neu gebündelt), übersetzt sie den Quelltext wie bisher. Darum nach jeder Änderung an `Api/*.cs` neu
bündeln; der Test `tutorial-scripts.test.ts` meldet ein veraltetes Bündel. `--source-only` bündelt ohne Vorübersetzen. Fehlt eine `.html`- oder `.cs`-Datei, bricht das Skript ab (`--partial` lässt
Versuche ohne Skript weg).

## Skripte

Ein Versuchsskript ist ein normales MatPerfekt-Skript, das am Ende `Interact(...)` (rechnet bei jeder Änderung neu)
oder `Live(dt => ...)` (läuft mit etwa 20 Takten je Sekunde) aufruft. Tutorial und Skript-Editor zeigen den Versuch
mit derselben Komponente (Versuchsbereich, `web/src/experiment/session.ts` für den Zustand, `area.ts` für die Anzeige):
`Interact`, `Live`, `Strip`, `Scene`, Messwerte und Griffe laufen also auch neben einem Skript. Dort zeichnet der Editor
die Diagramme selbst (mit Messen, Zeichnen und Export), `Show(m)` öffnet das Modell im Diagramm-Editor statt es im
Versuchsbereich zu zeigen. Ein laufender Versuch (`Live`) endet im Editor beim nächsten Lauf oder mit der Stopp-Taste
(Umschalt+F5); der Workspace bleibt dabei erhalten. Die Bausteine stehen in `Api/Ui.cs`:

| Baustein | Zweck |
|---|---|
| `Slider`, `Choice`, `Toggle`, `Button` | Bedienelemente; Werte lesen mit `slider.Value` oder direkt (`slider * 2`, `choice == "PI"`) |
| `Handle(name, x, y)` | ziehbarer Punkt in einem Diagramm (Wendetangente legen, Pole verschieben) |
| `Readout(name, wert, einheit, stellen, ok)` | Messwert unter dem Diagramm, mit ✓/✗ wenn `ok` gesetzt ist |
| `Strip(...)` | mitlaufendes Diagramm für `Live` (Bänder, Linien, Stile) |
| `Plot`, `Subplot`, `Point(x, y, text, color, marker, label)`, `XBand`, `YLine` … | Diagramme wie bei normalen Skripten |
| `Scene(new { width, height, objects })` + `Signal(name, wert)` | Animationsfläche (Format wie `*.mpa.json`, `web/src/anim/scene.ts`), Eigenschaften als Formeln über Signale, auch Text-Signale (`gewaehlt == 'x'`) |
| `OnClick(id => ...)` | Klick auf ein Szenenobjekt mit `onClick` |
| `OpenExperiment(id)` | zu einem anderen Versuch springen (Wegweiser) |

Gerechnet wird nur mit der allgemeinen API und den Blöcken der Bibliothek, es gibt keine Sonder-API für das Labor.
Wie in Simulink baut ein Versuch sein Modell im Skript (`new Model`, `m.Add`, `m.Connect`) und rechnet es mit
`Simulate(m)` (`Interact`) oder schrittweise mit `var sim = Start(m)` und `sim.Advance(dt)` (`Live`, Parameter ändern
wirkt sofort). `Show(m)` zeigt das Blockbild im Versuchsbereich. Übertragungsfunktionen kommen mit `m.Add(G, "Name")`
ins Modell, Totzeiten mit `Exp(-T * s)`, PID-Regler mit `Pidstd`, die Wendetangente mit `InflectionTangent`. Was nur der
Lehre dient (Einstellregeln, Ormanns-Verfahren, Hurwitz-Bedingungen, Gütemaße nach DIN), steht als lokale Funktion im
jeweiligen Versuchsskript, damit man es dort nachlesen kann.

Formelzeichen: immer T<sub>E</sub> (Ersatztotzeit) und T<sub>B</sub> (Ausgleichszeit), nie T<sub>u</sub>/T<sub>g</sub>.
In Beschriftungen setzt `T_E` den Index automatisch.

## Tests

- `web/test/tutorial-scripts.test.ts` (vitest, mit dem echten Simulationskern): jedes Skript unter `web/tutorials`
  übersetzt, startet, übersteht das Verstellen jedes Bedienelements und (bei `Live`) Takte; kein Messwert ist NaN.
- `web/test/workspace-handover.test.ts` und `dotnet/MatPerfekt.Tests/WorkspaceTransferTests.cs`: Variablen konservieren
  und wiederherstellen; `web/test/e2e-handover.mjs` (Browser, `--dev` ohne Build): Knopf im Versuch `#pole` bis zur
  Variablen im Command Window.
- `dotnet/MatPerfekt.Tests/ControlDelayTests.cs`: Totzeit, Pidstd und Wendetangente gegen Referenzzahlen aus control-sim.
- Im Browser: jeden Versuch über `#id` öffnen, keine Konsolenfehler, Messwerte plausibel, Bildschirmfoto prüfen.
