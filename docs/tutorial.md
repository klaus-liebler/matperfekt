# Tutorials: interaktive Versuche zum Mitliefern

Ein Tutorial ist eine einzelne JSON-Datei mit Kapiteln und Versuchen, die zusammen mit MatPerfekt ausgeliefert wird.
Jeder Versuch hat einen Erklärtext, eine Liste „Ausprobieren“ und ein C#-Skript, das Diagramme, Animation und
Bedienelemente erzeugt. Erstes Tutorial: das **Regelungstechnik-Labor** (16 Kapitel, 35 Versuche), das rt_labor ersetzt.

## Aufruf

```
index.html?openAndShow=tutorials/regelungstechnik.json#boot
```

`openAndShow` zeigt nur das Tutorial, ohne Ribbon und Projekt (`web/src/main.ts`, `web/src/tutorial/standalone.ts`).
Der Pfad ist relativ zur App oder eine URL mit gleichem Ursprung. Der Teil nach `#` wählt den Versuch, Zurück und Weiter
im Browser funktionieren. Aufbau der Seite wie in rt_labor: links Navigation, in der Mitte Erklärung und Aufgaben,
rechts der Versuch (Diagramme/Animation oben, Messwerte, Bedienelemente unten). „Nur Versuch“ blendet die Mitte aus.

## Quellen und Bündeln

Quellordner `web/tutorials/<name>/`:

- `tutorial.json`: `title`, `description`, `chapters[]` mit `title` und `experiments[]` (`id`, `title`, `tasks[]`)
- `<id>.html`: Erklärtext (HTML-Ausschnitt, Formeln mit `<i>`, `<sub>`, Klasse `formel` für abgesetzte Formeln)
- `<id>.cs`: C#-Skript des Versuchs

Gebündelt wird mit

```
cd web
node scripts/tutorial.mjs tutorials/regelungstechnik public/tutorials/regelungstechnik.json
```

Ergebnis: `{ format: "matperfekt-tutorial", version: 1, title, description, chapters: [{ title, experiments: [{ id,
title, text, tasks, script }] }] }`. Fehlt eine `.html`- oder `.cs`-Datei, bricht das Skript ab (`--partial` lässt
Versuche ohne Skript weg).

## Skripte

Ein Versuchsskript ist ein normales MatPerfekt-Skript, das am Ende `Interact(...)` (rechnet bei jeder Änderung neu)
oder `Live(dt => ...)` (läuft mit etwa 20 Takten je Sekunde) aufruft. Die Bausteine stehen in `Api/Ui.cs`:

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

`Api/Lehre.cs` enthält die Rechenteile aus rt_labor (dieselben Zahlen wie `@klaus-liebler/control-sim`, `LehreTests.cs`):
`PidController` (Anti-Wind-up `clamp`/`hold`/`reset`), `TwoPointController`, `SimulateLoop` (Störung am Ein- oder
Ausgang, Rauschen, Totzeit), `LtiStepper`, `InflectionTangent` (T<sub>E</sub>, T<sub>B</sub>), `SumTimeConstant`,
`ControlQuality`, `BodeData`, `StabilityMargins`, `UltimateGain`, `Hurwitz`, Einstellregeln (`ZieglerNichols…`,
`ChienHronesReswick`, `Samal`, `TSum`), `Tank` und `Sketch` (Blockschaltbilder aus `Block`, `Arrow`, `Junction`,
`Label`, `When`; mit `using static MatPerfekt.Scripting.Sketch;`).

Formelzeichen: immer T<sub>E</sub> (Ersatztotzeit) und T<sub>B</sub> (Ausgleichszeit), nie T<sub>u</sub>/T<sub>g</sub>.
In Beschriftungen setzt `T_E` den Index automatisch.

## Tests

- `dotnet/MatPerfekt.Tests/TutorialScriptTests.cs`: jedes Skript unter `web/tutorials` übersetzt, startet, übersteht das
  Verstellen jedes Bedienelements und (bei `Live`) Takte.
- `LehreTests.cs`: Referenzzahlen aus control-sim.
- Im Browser: jeden Versuch über `#id` öffnen, keine Konsolenfehler, Messwerte plausibel, Bildschirmfoto prüfen.
