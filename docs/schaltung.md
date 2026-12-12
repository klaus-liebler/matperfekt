# Schaltungssimulation (SPICE)

Elektrische Schaltungen wie in LTspice: Netzliste schreiben, simulieren, Spannungen und Ströme ansehen. MatPerfekt
liest SPICE-Netzlisten im Dialekt von LTspice (Vorgabe), PSpice oder Berkeley SPICE 3 und rechnet alle Analysen:
Arbeitspunkt (`.op`), Gleichstromkennlinie (`.dc`), Frequenzgang (`.ac`), Zeitverlauf (`.tran`), Parameterläufe
(`.step`) und Messungen (`.meas`).

- Code: `dotnet/MatPerfekt.Compiler/Api/Circuit.cs` (Skriptfunktion `Spice`), `web/src/workspaces/circuit-app.ts`
  (Ansicht für `.cir`-Dateien), `web/src/editor/spice-language.ts` (Hervorhebung), `web/src/circuit/samples.ts` (Beispiele)
- Rechenkern: SpiceSharp, SpiceSharpBehavioral und SpiceSharpParser (MIT) als Quelltext unter `dotnet/third_party/SpiceSharp`,
  ohne Reflection (siehe dortige README und `docs/entscheidungen.md`)
- Tests: `dotnet/MatPerfekt.Tests/SpiceTests.cs` (gegen analytische Lösungen), `web/test/circuit.test.ts`, die Beispiele hier (`npm run test:docs`)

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
