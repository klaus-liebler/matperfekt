# Plot-Stile (`*.mpstyle.json`)

Ein Plot-Stil legt fest, wie Diagramme aussehen: Farben, Linien, Achsen, Schrift, Legende und welche Elemente sichtbar sind.
Er liegt als eigene Datei im Projekt, auch in Unterordnern, zum Beispiel `stile/bericht.mpstyle.json`. Ein Stil nennt nur, was er
ändert. Alles andere kommt vom Standard (hell oder dunkel).

**Vorrang:** Standard < Stil-Dokument < Angaben im Skript. Eine Farbe oder Linienart bei `Plot`, `Grid(false)` und
`Legend(false)` gehen dem Stil also immer vor.

## Benutzen

| Wo | Wie |
|---|---|
| Neuer Stil | Ribbon „Start ▸ Datei ▸ Plot-Style“ (oder „+“ im Explorer). Drei fertige Stile liegen in `examples/stile/`: `bericht` (schwarz-weiß druckbar), `praesentation` (groß) und `simulink-dunkel` (Ansicht ▸ Startseite ▸ Beispielordner bzw. Beispiele zum Bearbeiten). |
| Bearbeiten | Die Datei öffnen. Links steht ein Formular mit allen Angaben, rechts eine Vorschau mit fünf Linien. Bei „Standard“ bzw. einem leeren Feld kommt der Wert vom Standard. Im Ribbon schaltet „JSON“ auf den Text um; Monaco prüft ihn gegen das Schema und schlägt mit Strg+Leertaste die möglichen Angaben vor. „Dunkel“ zeigt die Vorschau auf dunklem Grund, solange der Stil keine Grundlage (`base`) nennt. Strg+Z nimmt auch Änderungen im Formular zurück. |
| Skript | `Plotstyle("bericht")` gilt für die aktuelle Figure. Ordner und Endung dürfen fehlen, wenn der Name eindeutig ist. `Plotstyle("dunkel")` nimmt den dunklen Standard, `Plotstyle("standard")` hebt den Stil auf. Ein Fehler in der Datei bricht das Skript mit Meldung und Pfad ab. |
| Plotfenster | Der Knopf „Stil“ (Palette) an Skript-Diagrammen und im Scope, auch abgedockt. Er listet alle `*.mpstyle.json` im Projekt mit Ordner und hat Suche und Vorschau. Ein Klick wirkt sofort, „Abbrechen“ stellt den vorigen Stil wieder her. Beim Scope steht der Pfad im Modell (`window.style`). Bei Skript-Diagrammen gilt die Wahl je Diagramm (Nummer und Titel), auch über einen neuen Lauf. |
| Export | PNG und SVG zeichnen mit dem gewählten Stil, auch einen dunklen. Ohne Stil bleibt der Export hell. |
| Hell/Dunkel | Der Umschalter „Dunkel“ im Scope bleibt. Nennt der Stil `base`, geht `base` vor. |

Ist die Stil-Datei im Editor offen, sieht man jede Änderung sofort in allen Plotfenstern, die diesen Stil benutzen.

```json
{
  "name": "Bericht",
  "base": "light",
  "colors": { "series": ["#000000"], "grid": "#000000" },
  "lines": { "width": 1.5, "styles": ["-", "--", ":", "-."] },
  "axes": { "box": true, "tickDir": "in", "minorTicks": true, "grid": true, "gridStyle": ":", "gridAlpha": 0.35 },
  "font": { "family": "Arial, Helvetica, sans-serif", "size": 10 },
  "legend": { "location": "ne", "frame": "#000000" }
}
```

Mit nur einer Farbe wechselt die Linienart von Linie zu Linie, wie bei MATLABs `LineStyleOrder`. So ist das Bild auch
schwarz-weiß gedruckt lesbar.

## Alle Angaben

| Gruppe | Angabe | Werte | Vorbild |
|---|---|---|---|
| | `name`, `description` | Text | – |
| | `base` | `"light"`, `"dark"` | MATLAB `theme`, Simulink-Scope |
| `colors` | `series` | Liste von CSS-Farben, Reihenfolge der Linien | MATLAB `ColorOrder`, matplotlib `axes.prop_cycle` |
| | `background`, `plotArea` | Diagrammbereich, Zeichnungsfläche | Excel „Diagrammbereich“/„Zeichnungsfläche“, MATLAB `Figure.Color`/`Axes.Color` |
| | `text`, `axis`, `grid`, `minorGrid`, `legend` | Farben für Titel, Achsen und Zahlen, Gitter, Nebengitter und Legendenhintergrund | MATLAB `XColor`, `GridColor`, `MinorGridColor` |
| `lines` | `width` | px (Vorgabe 2) | `LineWidth`, `lines.linewidth` |
| | `styles` | `-`, `--`, `:`, `-.`, `none`; wechseln nach allen Farben | `LineStyleOrder` |
| | `markers` | `none o x + * s d ^ v .`; wechseln wie die Linienarten, höchstens etwa 25 je Linie | `Marker`, `MarkerIndices` |
| | `markerSize` | Radius in px | `MarkerSize` |
| `axes` | `box` | Rahmen; aus: nur linke und untere Achse | `box on/off` |
| | `lineWidth` | Achsen und Teilstriche | `Axes.LineWidth` |
| | `tickDir`, `tickLength` | `in`, `out`, `both`, `none`; px | `TickDir`, `TickLength`, Excel „Hauptstrichtyp“ |
| | `minorTicks` | Hilfsstriche (fünf Teile je Schritt, log. Achse 2…9) | `XMinorTick`, Excel „Hilfsstrichtyp“ |
| | `grid`, `gridStyle`, `gridWidth`, `gridAlpha` | Hauptgitter | `XGrid`, `GridLineStyle`, `GridAlpha`, Excel „Hauptgitternetz“ |
| | `minorGrid`, `minorGridStyle` | Nebengitter | `XMinorGrid`, `MinorGridLineStyle`, Excel „Hilfsgitternetz“ |
| | `padding` | Luft um die Daten, Anteil (Vorgabe 0,08; 0 wie `axis tight`) | `axes.xmargin` (matplotlib) |
| `font` | `family`, `size`, `titleSize`, `labelSize`, `legendSize`, `titleBold` | CSS-Schrift, px | `FontName`, `FontSize`, `TitleFontSizeMultiplier`, `LabelFontSizeMultiplier` |
| | `interpreter` | `tex`, `latex`, `none` für Skript-Beschriftungen ohne eigene Angabe | `TickLabelInterpreter`, `Interpreter` |
| `legend` | `show`, `location` (`ne nw se sw`), `box` (Hintergrund), `frame` (Rahmenfarbe) | | `legend` `Location`, `Box`, Excel „Legende“ |
| `show` | `title`, `labels`, `tickLabels` | sichtbare Elemente | Excel „Diagrammelemente“ (+) |
| `annotations` | `color`, `lineStyle`, `tangentStyle`, `lineWidth` | Zeichenwerkzeuge (Gerade, Waagrechte, Senkrechte, Tangente) und ihre Schnittpunkte mit Kurven; Vorgabe Textfarbe des Stils, durchgezogen bzw. gestrichelt, 1,5 px | Excel „Trendlinie formatieren“, MATLAB `xline`/`yline` |
| | `marker`, `text`, `fontSize`, `labelBackground`, `labelAlpha` | Schnittpunkt zweier Linien; Beschriftungen (Schrift aus `font.family`) und ihr Kästchen (Vorgabe Hintergrund, Deckkraft 0,85) | MATLAB `Label`/`LabelColor` |

**Zeichenwerkzeuge:** Was als Inhalt im Diagramm steht und mit exportiert wird (Linien, Schnittpunkte, Beschriftungen, der Abstand Δ auf
der Tangente), nimmt `annotations` an. Fehlt die Gruppe, kommen die Farben aus `colors.text` und dem Hintergrund des Stils, kein
Violett. Ohne Stil bleibt alles wie bisher. Griffe, Auswahl und das Fensterband der Tangente sind Bedienhilfe: Sie bleiben farbig und
stehen nur am Bildschirm, nie im PNG/SVG. Die Messwerkzeuge (Messlinien, Statistik) übernehmen den Stil nicht. Beschriftungen
weichen einander aus: erst senkrecht versetzt, dann auf die andere Seite des Punkts, dann seitlich weiter weg; ein verschobenes
Kästchen bekommt eine kurze Führungslinie zum Punkt.

Das JSON-Schema steht in `web/src/ui/plot-style.ts` (`PLOT_STYLE_SCHEMA`). Dieselbe Prüfung (`checkStyle`) gilt im Editor,
im Dialog und bei `Plotstyle`. Unbekannte Angaben sind Fehler, damit Tippfehler wie `"achsen"` auffallen.

## Recherche: Was MATLAB, Excel und matplotlib einstellen lassen

| Bereich | MATLAB (Figure/Axes/Line) | Excel (Diagramm formatieren, Vorlage `.crtx`) | matplotlib (`.mplstyle`, rcParams) | Übernommen |
|---|---|---|---|---|
| Farben der Reihen | `ColorOrder` | Farbschema des Designs, je Reihe „Linie → Farbe“ | `axes.prop_cycle` | ja: `colors.series` |
| Linienart, Breite, Marker | `LineStyleOrder`, `LineWidth`, `Marker`, `MarkerSize`, `MarkerIndices` | Strichtyp, Breite, Markierungsoptionen (Typ, Größe, Füllung) | `lines.*`, `markers.*` | ja; Füllung der Marker nein (Umriss genügt, gedruckt lesbarer) |
| Hintergründe | `Figure.Color`, `Axes.Color` | Diagrammbereich, Zeichnungsfläche (Füllung, Rahmen, Schatten) | `figure.facecolor`, `axes.facecolor` | Farben ja; Verläufe, Schatten, 3D-Effekte nein (für Lehre und Berichte unnötig) |
| Rahmen, Achsen | `Box`, `LineWidth`, `XAxisLocation` | Achsenlinie, Position | `axes.spines.*`, `axes.linewidth` | `box`, `lineWidth`; Achse in die Mitte verschieben nein |
| Teilstriche | `TickDir`, `TickLength`, `XMinorTick` | Haupt-/Hilfsstrichtyp (innen, außen, kreuz, keine) | `xtick.direction`, `xtick.major.size`, `xtick.minor.visible` | ja |
| Gitter | `XGrid`, `XMinorGrid`, `GridLineStyle`, `GridColor`, `GridAlpha` | Haupt-/Hilfsgitternetz mit Farbe, Strich, Breite | `axes.grid`, `grid.*` | ja |
| Schrift | `FontName`, `FontSize`, Multiplikatoren für Titel und Beschriftung, `FontWeight` | Schrift je Element | `font.*`, `axes.titlesize`, `axes.labelsize` | ja, als px statt Multiplikator (direkter lesbar) |
| Formelsatz | `Interpreter`, `TickLabelInterpreter` | – | `text.usetex`, `mathtext.*` | `font.interpreter` |
| Legende | `Location`, `Box`, `Color`, `Orientation`, `NumColumns` | Position, Rahmen, Füllung | `legend.*` | Ecke, Hintergrund, Rahmen; Spalten und „außerhalb“ nein (später möglich) |
| Achsenbereich | `XLimMode`, `axis tight/padded` | Minimum/Maximum, Hauptintervall | `axes.xmargin`, `axes.autolimit_mode` | `padding`; feste Grenzen bleiben Sache des Skripts bzw. des Fensters (`Xlim`, „Achsen“) |
| Sichtbare Elemente | `Visible` je Objekt | Diagrammelemente (+): Titel, Achsentitel, Legende, Gitter, Datenbeschriftung | – | Titel, Beschriftungen, Zahlen; Datenbeschriftung nein (dafür Zeichenwerkzeuge) |
| Zahlenformat | `TickLabelFormat`, `Exponent` | Zahlenformat der Achse | `axes.formatter.*` | nein, bleibt automatisch (1, 2, 5 · 10ⁿ) |
| Hell/Dunkel | `theme(fig, "dark")` (seit R2025a) | Designs | `dark_background` | `base` |
| Dateiformat | `.fig` speichert ein Diagramm, Stile nur per Code | `.crtx` (XML, ganzes Diagramm als Vorlage) | `.mplstyle`: Schlüssel/Werte, kombinierbar | JSON mit Schema wie `.mplstyle`: nur Aussehen, keine Daten |

**Ergebnis der Recherche:** MATLAB legt Aussehen als Eigenschaften der Objekte fest. matplotlib hat mit `.mplstyle` ein
schlankes Dateiformat, das nur das Aussehen enthält. Excel bietet die meisten Gestaltungsmittel, viele davon sind
grafische Effekte. Übernommen habe ich die gemeinsame Schnittmenge, die für Lehre, Bericht und Beamer zählt, im Format nach
dem Vorbild von matplotlib, aber als JSON mit Schema, damit der Editor prüfen und vervollständigen kann.

Quellen: MathWorks, Axes Properties; Microsoft Support, „Change the display of chart axes“ und „Display or hide chart
gridlines“; matplotlib, „Customizing Matplotlib with style sheets and rcParams“.

## Tests

`web/test/plot-style.test.ts` prüft Schema, Vererbung, Vorrang, LineSpec, Zeichnen als SVG und `Plotstyle` im Host. Es
prüft auch, dass die Dateien in `examples/stile/` den eingebauten Beispielen gleichen (neu schreiben mit
`UPDATE_STYLES=1 npx vitest run test/plot-style.test.ts`). `dotnet/MatPerfekt.Tests/PlotstyleTests.cs` prüft die
Skript-API. `web/test/e2e-plot-style.mjs` prüft im Browser:

- den Editor mit Formular und Vorschau,
- den Dialog im Scope und am Skript-Diagramm mit einem Stil aus einem Unterordner,
- das Speichern im Modell,
- den Export.
