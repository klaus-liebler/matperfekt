# Schaltungssimulation (SPICE)

Elektrische Schaltungen wie in LTspice: Schaltplan zeichnen oder Netzliste schreiben, simulieren, Spannungen und Ströme ansehen. MatPerfekt
liest SPICE-Netzlisten im Dialekt von LTspice (Vorgabe), PSpice oder Berkeley SPICE 3 und rechnet alle Analysen:
Arbeitspunkt (`.op`), Gleichstromkennlinie (`.dc`), Frequenzgang (`.ac`), Zeitverlauf (`.tran`), Parameterläufe
(`.step`) und Messungen (`.meas`).

- Code: `dotnet/MatPerfekt.Compiler/Api/Circuit.cs` (Skriptfunktion `Spice`), `web/src/workspaces/circuit-app.ts`
  (Ansicht für `.cir`-Dateien), `web/src/editor/spice-language.ts` (Hervorhebung), `web/src/circuit/samples.ts` (Beispiele)
- Rechenkern: SpiceSharp, SpiceSharpBehavioral und SpiceSharpParser (MIT) als Quelltext unter `dotnet/third_party/SpiceSharp`,
  ohne Reflection (siehe dortige README und `docs/entscheidungen.md`)
- Tests: `dotnet/MatPerfekt.Tests/SpiceTests.cs` (gegen analytische Lösungen), `web/test/circuit.test.ts`, die Beispiele hier (`npm run test:docs`)

## Schaltplan

**Start ▸ Datei ▸ Schaltplan** legt eine `.mpsch`-Datei an: ein Schaltplan wie in LTspice, links das Blatt, rechts die
Diagramme. Im Reiter **Schaltplan**:

- **Bauteile**: **Bauteil…** (Taste A) öffnet die Auswahl mit Suche, Kategorien (Passive Bauteile, Halbleiter, Quellen,
  Verstärker, Modelle im Plan, Bibliothek) und Vorschau; Pfeiltasten (auch Bild auf/ab) wählen im Suchfeld wie in der
  Liste, Enter oder Doppelklick setzt das Bauteil an die Maus. Direkt im Reiter: Widerstand (Taste R), Kondensator (C), Spule (L), Diode (D), Spannungsquelle (V),
  Stromquelle (I). Das Bauteil hängt an der Maus, Strg+R dreht, Y/X spiegeln, jeder Klick setzt eins, Esc beendet.
- **Verbinden**: Leitung (W) zieht rechtwinklige Leitungen, Klick je Knick; sie endet von selbst auf einem Anschluss
  oder einer Leitung (T-Abzweig mit Verbindungspunkt). Leitungen, die sich nur kreuzen, sind nicht verbunden.
  Masse (G) ist das Netz `0`, **Netzname** benennt ein Netz (gleiche Namen sind verbunden, der Name erscheint in den
  Diagrammen). **SPICE-Anweisung** setzt `.tran`, `.ac`, `.dc`, `.op`, `.model`, `.param`, `.meas` … aufs Blatt.
- **Bearbeiten**: Klick markiert, Ziehen verschiebt (Leitungen gehen mit und bleiben rechtwinklig: am bewegten Ende
  entsteht ein Knick), Rahmen markiert mehrere, Entf löscht, Strg+Z/Strg+Y. **Doppelklick auf eine Leitung** (oder
  Taste U) markiert die ganze Verbindung bis zu den Bauteilen, Entf löscht sie auf einmal. Strg+C, Strg+X, Strg+V
  (eingefügt wird an der Maus, Namen werden neu vergeben), Strg+D dupliziert versetzt, Pfeiltasten verschieben um ein
  Raster, Esc hebt die Markierung auf, Pos1 zeigt den ganzen Plan. Leitungsstücke auf einer Linie fasst der Editor
  zusammen, wo kein Anschluss, Netzname oder Abzweig dazwischen liegt. Ein markiertes Bauteil zeigt oben Name und
  Wert zum schnellen Ändern; **Doppelklick** auf ein Bauteil öffnet das Eigenschaften-Fenster (siehe unten).
- **Drehen und Spiegeln** (beim Platzieren und für Markiertes): Strg+R dreht um 90°, Y spiegelt links/rechts (auch
  Strg+E), X spiegelt oben/unten, wie in KiCad.
- **Simulieren** (F5) macht aus dem Plan eine Netzliste und rechnet sie wie eine `.cir`; Fehler markieren das Bauteil.
  Bei `.op` stehen die Knotenspannungen am Netz. **Sonde**: Klick auf ein Netz zeichnet seine Spannung, auf eine
  Quelle oder einen Widerstand den Strom; ein zweiter Klick nimmt die Sonde weg.
- **Netzliste** öffnet die erzeugte Netzliste in einem neuen Tab.

Offene Anschlüsse sind rot umrandet. Netze ohne Namen heißen N001, N002 … wie in LTspice.

### Symbol, Modell, Eigenschaften

Symbol und Modell sind getrennt: das Symbol (Diode, Z-Diode, LED, NPN …) legt Form und Anschlüsse fest, der Wert des
Bauteils nennt das Modell. Ein Modell kommt aus dem Plan (`.model`/`.subckt` als SPICE-Anweisung) oder aus der
eingebauten Bibliothek; Bibliotheksmodelle, die im Plan nicht definiert sind, hängt die Netzliste von selbst an. Fehlt
ein Modell an beiden Stellen, warnt die Netzliste (außer der Plan bindet mit `.include`/`.lib` eine Datei ein).

| Symbol | Modelle der Bibliothek |
|---|---|
| Diode | `D` (SPICE-Vorgabe), `DSI` Silizium-Universaldiode, `DGL` Gleichrichterdiode, `DSCH` Schottkydiode |
| Z-Diode | `Z5V1`, `Z12` |
| LED | `LEDROT`, `LEDGRUEN`, `LEDBLAU` |
| NPN / PNP | `NPN`/`PNP` (Vorgabe), `NPNKS`/`PNPKS` Kleinsignal, `NPNLEIST` Leistung |
| N-/P-MOSFET | `NMOS`/`PMOS` (Vorgabe), `NMOSKS`, `NMOSLL` Logikpegel, `PMOSKS` |
| OPV mit Versorgung | `OPV`: Unterschaltung mit Verstärkung 10⁵, Grenzfrequenz 10 Hz (GBW 1 MHz), Ausgang 50 mV unter den Versorgungen begrenzt |

Die Bibliotheksmodelle sind allgemeine, selbst festgelegte Werte für typische Bauteile, keine Herstellermodelle.
Weitere Bauteile: Elko (gepolt, `+` oben), OPV ideal (3 Anschlüsse, E-Quelle) und OPV mit Versorgung (5 Anschlüsse:
+, −, V+, V−, Ausgang).

### Bibliotheken aus Dateien (Herstellermodelle)

SPICE-Dateien mit `.model`- und `.subckt`-Definitionen (Endungen `.lib`, `.mod`, `.sub`, `.inc`, `.spice`, `.sp`,
`.cir`, `.ckt`, `.model`; Dateien mit Analysen wie `.tran` zählen als Schaltung, nicht als Bibliothek) erscheinen im
Auswahlfenster:

- **Im Projekt**: Gruppe „Projekt“. Beim Platzieren kommt `.include <Pfad>` (relativ zum Schaltplan) in den Plan.
- **Bibliotheksordner** (Knopf „Bibliotheksordner festlegen…“ bzw. „… hinzufügen…“ im Auswahlfenster, Chrome/Edge):
  Ordner auf dem Rechner, etwa eine Sammlung von Herstellermodellen, die MatPerfekt sich merkt; je Ordner eine Gruppe
  „Ordner <Name>“, auch wenn er gerade nicht lesbar ist. Ohne Ordner steht dort grau „Bibliotheksordner – nicht
  festgelegt“. Der Papierkorb am Ordner nimmt ihn aus der Liste (die Dateien bleiben unberührt). Nach einem
  Neustart fragt der Browser beim ersten Öffnen erneut nach dem Zugriff („Zugriff erlauben“). Beim Platzieren wird die
  Datei nach `bibliotheken/` ins Projekt kopiert und eingebunden; so bleibt das Projekt vollständig und rechnet auch
  auf anderen Rechnern.

Das Symbol ergibt sich aus der Definition: `.model` nach Typ (D, NPN, PNP, NMOS, PMOS; Dioden als LED oder Z-Diode,
wenn Typenbezeichnung oder Beschreibung es sagen), Unterschaltungen nach Anschlusszahl und Innenleben (2: Diode,
3 mit Transistor: NPN/PNP, 3 mit MOSFET: N-/P-MOSFET, 5: OPV mit Versorgung). Jede andere Unterschaltung (ICs,
Doppeldioden …) wird ein Kasten (IC) mit ihren Anschlussnamen: erste Hälfte links von oben nach unten, der Rest rechts,
ein Raster Abstand, Breite nach den Namen; gedreht stehen die Namen senkrecht. Die Anschlüsse werden in der
SPICE-Reihenfolge des Symbols übergeben (A K, C B E, D G S, + − V+ V− Ausgang), wie bei Herstellermodellen üblich;
Bauteile mit Unterschaltung ruft die Netzliste als `X…` auf. Was nicht rechnet (VDMOS-Modelle), steht ausgegraut mit
Grund in der Liste. Das Eigenschaften-Fenster zeigt bei solchen Modellen die
Parameter aus der Datei nur an; gefundene, aber nicht eingebundene Modelle meldet die Netzliste mit Dateinamen.

Herstellermodelle bringen oft Angaben anderer Simulatoren mit. Wie LTspice liest MatPerfekt sie trotzdem: unbekannte
Modellparameter (z. B. `TRS1`, `T_MEASURED`, `BETA` bei Level 1) werden mit Warnung übersprungen, `FC=0` ist an
Dioden erlaubt, `TC=a b` gilt wie `TC=a,b`, eine Zeile nur mit `)` schließt die Klammer der vorigen, und ein Modell mit
dem Namen eines Bauteils der Unterschaltung (`DBD S D DBD`) bekommt intern einen eigenen Namen. Mit Klaus'
Modellsammlung (Diodes, Nexperia, National, OSRAM, Vishay, MODPEX) geprüft: dieselben Arbeitspunkte wie ngspice 42
(bis 0,03 %); zwei Dateien, die ngspice ablehnt, rechnen hier mit Warnung.

Das **Eigenschaften-Fenster** (Doppelklick auf ein Bauteil) zeigt Name und Wert; bei Quellen die Form (DC, Sinus,
Puls, frei) mit Feldern und die AC-Amplitude, bei Halbleitern die Modellauswahl (Plan und Bibliothek), weitere Angaben
(z. B. Fläche) und die Parametertabelle des Modelltyps mit Bedeutung, Einheit und SPICE-Vorgabe. Geänderte Parameter
schreibt **Übernehmen** als `.model NAME TYP(…)` in den Plan: eine vorhandene Zeile wird ersetzt, sonst kommt eine neue
SPICE-Anweisung unter die anderen. Sie gilt dann für alle Bauteile mit diesem Modell.

**LTspice-Schaltpläne** (`.asc`) öffnen sich per Doppelklick im Projekt als neuer Schaltplan; Speichern legt daneben
eine `.mpsch` an. Übernommen werden Leitungen, Netznamen, Masse, Texte und die Grundbauteile (res, cap, ind, diode,
voltage, current, npn, pnp, nmos, pmos); andere Symbole meldet ein Hinweis. Weil die eigenen Anschlüsse anders liegen
als in LTspice, verbindet der Import sie mit kurzen Leitungsstücken mit den LTspice-Anschlusspunkten. Dass dabei alle
Grundbauteile in allen acht Lagen richtig verbunden werden, ist gegen die Netzliste von LTspice 26 geprüft
(`web/test/fixtures/schematic/pins.*`).

**Schaltzeichen: Formen nach DIN EN 60617, Maße wie KiCad.** KiCads Anschlussraster 100 mil entspricht hier 2M = 5 mm
(16 Einheiten, wie das LTspice-Raster); damit ist jeder Anschlussabstand ein Vielfaches von 2M, wie die Norm verlangt.
Größen und Anschlusslagen folgen den KiCad-Grundsymbolen (Zweipole 3 Raster lang, Quellen 4, Transistoren mit
Gehäusekreis), die Formen der Norm (Widerstand 04-01-01, Kondensator 04-02-01, Spule 04-03-01, Diode 05-03-01,
Z-Diode 05-03-06, LED 05-03-02, Elko 04-02-05, Transistoren 05-05-01/02, MOSFET 05-05-14 mit Gate auf Höhe der Source, Quellen 02-16-01/02, Operationsverstärker
13-09-01 als Rechteck, Masse 02-15-04 ohne Schraffur). Die Norm erlaubt andere Abmessungen und Proportionen, wenn der
Schaltplan dadurch besser lesbar wird.

- Code: `web/src/schematic/` (model, symbols, library, sources, netlist, asc, editor, run),
  `web/src/workspaces/schematic-app.ts`, `schematic-dialogs.ts` (Auswahl, Eigenschaften), `schematic-libs.ts`
  (Bibliotheksdateien lesen), `web/src/schematic/libfiles.ts` (Modelle finden, Symbol zuordnen)
- Tests: `web/test/schematic.test.ts`, `web/test/schematic-library.test.ts`, `web/test/schematic-libfiles.test.ts`,
  `web/test/e2e-schematic.mjs`, `dotnet/MatPerfekt.Tests/SpiceTests.cs` (`HerstellermodelleWieLtspice`)

## Schaltung als Datei

**Start ▸ Datei ▸ Schaltung** legt eine `.cir`-Datei an (auch `.net`, `.sp` und `.spice` öffnen sich so). Links steht die
Netzliste, rechts die Diagramme. Im Reiter **Schaltung**:

- **Simulieren** (F5) rechnet die Netzliste. Je Analyse gibt es ein Diagramm, bei `.ac` Betrag in dB und Phase über
  logarithmischer Frequenz. Fehler der Netzliste stehen rot an ihrer Zeile und im Command Window.
- **Dialekt**: LTspice, PSpice oder Spice3.
- Das Ergebnis liegt danach als Variable `schaltung` im Workspace: im Command Window z. B. `schaltung.Tran["out"]`,
  `Plot(schaltung.Ac, "out")` oder `schaltung.Meas["t63"]`.

`.include` und `.lib` lesen Dateien im Projekt, relativ zur Netzliste (`.include modelle/bc547.lib`).

## Im Skript

`Spice(netzliste)` nimmt den Text der Netzliste oder den Namen einer Datei im Projekt (`Spice("rc.cir")`).

```csharp test
var r = Spice("""
    RC-Tiefpass (erste Zeile ist der Titel)
    V1 in 0 PULSE(0 1 0 1n 1n 10m 20m) AC 1
    R1 in out 1k
    C1 out 0 1u
    .tran 10u 5m
    .ac dec 10 1 100k
    .meas tran vend FIND V(out) AT=5m
    .end
    """);
Print(r.Tran.Names);                       // ohne .save: alle Knotenspannungen und Ströme der Spannungsquellen
Print($"V(out) bei 5 ms: {r.Meas["vend"]:F4} V");
var f = r.Ac.X;                            // Frequenzen in Hz
var h = r.Ac.ComplexOf("out");             // komplexe Übertragungsfunktion
int k = Array.FindIndex(f, x => x >= 100);
Print($"|H| bei {f[k]:F0} Hz: {h[k].Magnitude:F3}, Phase {h[k].Phase * 180 / PI:F1}°");
Plot(r);                                   // Zeitverlauf, Betrag und Phase
```

```text
[V(in), V(out), I(V1)]
V(out) bei 5 ms: 0.9933 V
|H| bei 100 Hz: 0.847, Phase -32.1°
```

| Zugriff | Bedeutung |
|---|---|
| `r.Tran`, `r.Ac`, `r.Dc`, `r.Op` | erste Analyse dieser Art (sonst `null`); alle in `r.Analyses` (bei `.step` je Schritt eine) |
| `a.X`, `a.XName` | Zeit, Frequenz oder Wobbelwert und die Beschriftung dazu |
| `a["out"]`, `a["V(out)"]`, `a["I(V1)"]` | Signal als `double[]` (bei `.ac` der Betrag) |
| `a.ComplexOf("out")` | komplexe Werte der `.ac`-Analyse |
| `a.Series("out")` | als `TimeSeries`, z. B. für `Plot` oder `Stepinfo` |
| `a.Value("out")` | Wert am Arbeitspunkt (`.op`) bzw. letzter Wert |
| `r.Meas["name"]`, `r.MeasAll["name"]` | Messwerte aus `.meas` (bei `.step` je Schritt einer) |
| `Plot(r)`, `Plot(r, "out")`, `Plot(r.Tran, "out", "in")` | Diagramme; ohne Auswahl alle Spannungen |

### Arbeitspunkt und Kennlinie

```csharp test
var r = Spice("""
    Diode am Spannungsteiler
    V1 1 0 0
    R1 1 2 1k
    D1 2 0 DX
    .model DX D(IS=1e-14)
    .dc V1 0 5 0.5
    .end
    """);
var dc = r.Dc;
Print(dc.XName);
Print($"U_D bei 5 V: {dc["2"][^1]:F3} V, Strom {-dc["I(V1)"][^1] * 1000:F2} mA");
Plot(dc, "2");
```

```text
V1
U_D bei 5 V: 0.693 V, Strom 4.31 mA
```

### Parameterlauf

`.step` rechnet die Analysen für jeden Wert; `Plot` legt die Kurven in ein Diagramm.

```csharp test
var r = Spice("""
    Tiefpass mit drei Kondensatoren
    V1 in 0 AC 1
    R1 in out 1k
    C1 out 0 {C}
    .param C=1u
    .step param C list 100n 1u 10u
    .ac dec 10 10 100k
    .end
    """);
Print(r.Analyses.Count);
Plot(r, "out");
```

```text
3
```
