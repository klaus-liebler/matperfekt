# Fuzzy-Regler (Mamdani)

Wie die Fuzzy Logic Toolbox (`mamfis`, `addInput`, `addMF`, `addRule`, `evalfis`, `plotmf`, `gensurf` und der Block
„Fuzzy Logic Controller“), beschränkt auf Mamdani-Regler. Dasselbe Textformat beschreibt den Regler im Skript (`Fis`)
und im Block „Fuzzy-Regler“ (Bibliothek „Logik“).

- Code: `dotnet/MatPerfekt.Compiler/Shared/FuzzyCore.cs` (Rechenkern), `Api/Fuzzy.cs` (Skript), `Simulation/FuzzyBlock.cs` (Block)
- Tests: `FuzzyTests.cs` (10), Blockvariante in `web/test/sim-blocks.test.ts`
- Die Fuzzy Logic Toolbox ist im lokalen MATLAB nicht vorhanden; die Tests prüfen gegen Werte, die sich von Hand
  ergeben (Zugehörigkeitsfunktionen an Stützstellen, Schwerpunkt und Momente symmetrischer Flächen, Symmetrie).

Die Beispiele hier laufen als Test (`npm run test:docs`).

## Text des Reglers

```
// Fuzzy-PD-Regler: e Regelabweichung, de ihre Änderung, u Stellgröße
and min                       // Einstellungen (hier die Vorgaben), alle dürfen fehlen
defuzz centroid
input e [-1 1]                // Eingang mit Bereich; je input-Zeile ein Eingang des Blocks
  N trimf [-2 -1 0]           // eingerückt: Zugehörigkeitsfunktionen
  Z trimf [-1 0 1]
  P trimf [0 1 2]
input de [-1 1]
  N trimf [-2 -1 0]
  Z trimf [-1 0 1]
  P trimf [0 1 2]
output u [-1 1]               // je output-Zeile ein Ausgang
  NB trimf [-1.5 -1 -0.5]
  N trimf [-1 -0.5 0]
  Z trimf [-0.5 0 0.5]
  P trimf [0 0.5 1]
  PB trimf [0.5 1 1.5]
if e is N and de is N then u is NB
if e is Z and de is not Z then u is Z (0.5)   // „not“, Gewicht in Klammern
e==P & de==P => u=PB                          // Kurzform wie in MATLAB
```

| Fuzzy Logic Toolbox | MatPerfekt |
|---|---|
| `fis = mamfis("Name","pd")` | `var fis = Mamfis("pd");` oder `Fis.Parse(text)` |
| `fis = addInput(fis,[-1 1],"Name","e")` | `fis.AddInput("e", -1, 1)` (gibt `fis` zurück, Aufrufe lassen sich verketten) |
| `fis = addMF(fis,"e","trimf",[-1 0 1],"Name","Z")` | `fis.AddMF("e", "Z", "trimf", -1, 0, 1)` |
| `trimf`, `trapmf`, `gaussmf`, `gauss2mf`, `gbellmf`, `sigmf`, `dsigmf`, `psigmf`, `zmf`, `smf`, `pimf`, `linsmf`, `linzmf` | dieselben Namen und Parameter |
| `addRule(fis, "e==N & de~=P => u=NB (0.5)")` oder `"If e is N and de is not P then u is NB"` | `fis.AddRule(...)` mit beiden Schreibweisen |
| `AndMethod`, `OrMethod`, `ImplicationMethod`, `AggregationMethod`, `DefuzzificationMethod` | gleichnamige Eigenschaften (`min`/`prod`, `max`/`probor`, `min`/`prod`, `max`/`sum`/`probor`, `centroid`/`bisector`/`mom`/`som`/`lom`) |
| `evalfis(fis, [e de])` | `fis.Eval(e, de)` (erster Ausgang), `fis.EvalAll(…)`, `fis.Eval(matrix)` je Zeile |
| `evalfis` mit `NumSamplePoints` | `fis.NumSamplePoints` (Vorgabe 101) |
| `plotmf(fis,"input",1)`, `gensurf(fis)` | `fis.Plotmf("e")`, `fis.Gensurf()` |
| `evalmf`, `defuzz(x, mf, "centroid")` | `Evalmf(x, "trimf", a, b, c)`, `Trimf(x, [a, b, c])`, `Defuzz(x, mf, "centroid")` |
| Block „Fuzzy Logic Controller“ | Block „Fuzzy-Regler“, Text im Parameter „Regler“ (`fis.ToText()` liefert ihn) |

Abweichungen von MATLAB:

- Eingänge außerhalb ihres Bereichs zählen als Bereichsgrenze (MATLAB warnt und rechnet mit dem Wert weiter).
- Greift keine Regel, ist der Ausgang die Mitte seines Bereichs, wie bei `evalfis` (dort mit Warnung).
- Eine Regel verknüpft entweder nur mit „and“ oder nur mit „or“, wie in MATLAB. Sugeno-Regler, Typ-2-Fuzzy und
  Regler-Bäume (`fistree`) gibt es nicht. Der Block läuft nur in der Simulation, nicht auf dem Gerät.

## Regler im Skript

```csharp test
var fis = Mamfis("p")
    .AddInput("e", -1, 1)
    .AddMF("e", "N", "trimf", -2, -1, 0).AddMF("e", "Z", "trimf", -1, 0, 1).AddMF("e", "P", "trimf", 0, 1, 2)
    .AddOutput("u", -1, 1)
    .AddMF("u", "N", "trimf", -2, -1, 0).AddMF("u", "Z", "trimf", -1, 0, 1).AddMF("u", "P", "trimf", 0, 1, 2)
    .AddRule("if e is N then u is N", "if e is Z then u is Z", "if e is P then u is P");
Print(fis);
foreach (var e in new[] { -1.0, -0.5, 0.25, 0.5, 2 }) Print($"e = {e}: u = {fis.Eval(e):F3}");
Print($"Regelstärken bei e = 0,25: {string.Join(" ", fis.RuleFiring(0.25))}");
var x = Linspace(0, 10, 101);
Print($"Trapez [2 4 6 8]: Schwerpunkt {Defuzz(x, Trapmf(x, [2, 4, 6, 8])):F3}, som {Defuzz(x, Trapmf(x, [2, 4, 6, 8]), "som")}");
fis.Plotmf("e");
```

```text
Fuzzy-Regler p: e (3) → u (3), 3 Regeln
e = -1: u = -0.673
e = -0.5: u = -0.124
e = 0.25: u = 0.032
e = 0.5: u = 0.124
e = 2: u = 0.673
Regelstärken bei e = 0,25: 0 0.75 0.25
Trapez [2 4 6 8]: Schwerpunkt 5.000, som 4
```

## Block im Regelkreis

Ein Fuzzy-I-Regler: der Fuzzy-Regler bildet aus der Regelabweichung die Änderungsgeschwindigkeit der Stellgröße, ein
Integrator dahinter macht daraus die Stellgröße. So regelt er ohne bleibende Abweichung. Die schmalen Dreiecke am
Ausgang geben auch nahe e = 0 genug Verstärkung; mit breiten Dreiecken wie im ersten Beispiel kriecht y nur langsam
an den Sollwert, weil der Schwerpunkt dort kaum wandert. Für |e| > 0,5 ist die Stellgeschwindigkeit begrenzt.

```csharp test
var m = new Model(30, 0.01);
var w = m.Add("Step", new { Zeit = 1, Endwert = 0.5 }, "w");
var e = m.Add("Sum", null, "e");
var fz = m.Add("FuzzyLogic", new { Regler = """
    input e [-0.5 0.5]
      N trimf [-1 -0.5 0]
      Z trimf [-0.5 0 0.5]
      P trimf [0 0.5 1]
    output du [-1 1]
      N trimf [-0.6 -0.5 -0.4]
      Z trimf [-0.1 0 0.1]
      P trimf [0.4 0.5 0.6]
    if e is N then du is N
    if e is Z then du is Z
    if e is P then du is P
    """ }, "Fuzzy");
var i = m.Add("Integrator", null, "I");
var s = m.Add("PT1", new { K = 1, T = 1 }, "Strecke");
var y = m.Add("SubOut", null, "y");
m.Connect(w, e).Connect(e, fz).Connect(fz, i).Connect(i, s).Connect(s, e.In(1)).Connect(s, y);
var r = Sim(m);
var yy = r.Out["y"];
Print($"y(5 s) = {yy.Y[500]:F3}, y(10 s) = {yy.Y[1000]:F3}, y(30 s) = {yy.Y[^1]:F3}");
Plot(yy.T, yy.Y, "y");
```

```text
y(5 s) = 0.567, y(10 s) = 0.505, y(30 s) = 0.500
```
