# Block „C#-Funktion“

Wie der Block „MATLAB Function“ in Simulink: ein paar Zeilen C# direkt im Block, ohne eigene Datei (Bibliothek
„Mathematik“). Die Eingänge heißen `u` (bei mehreren `u1`, `u2` …), die Ausgänge `y` (`y1`, `y2` …), die Zeit `t`.
`Sin`, `Exp`, `Abs`, `Max`, `Atan2` usw. stehen ohne `Math.` davor bereit, ebenso Schleifen, `if`, lokale Variablen und
`return`. Code: `dotnet/MatPerfekt.Compiler/Simulation/FunctionBlock.cs`, Tests `FunctionBlockTests.cs`. Die Beispiele hier
laufen als Test (`npm run test:docs`) und stehen als Hilfe im Editor.

- Der Code wird beim Start der Simulation im Browser mit Roslyn übersetzt, je Quelltext einmal. Fehler erscheinen am Block
  mit der Zeile im Code, etwa „C#-Funktion, Zeile 2: The name 'v' does not exist in the current context“.
- Es gibt kein Gedächtnis zwischen den Schritten (der Solver ruft den Code auch in Zwischenstufen auf). Für Zustände den
  Block mit Speicherblöcken (Verzögerung, Integrator) kombinieren oder einen eigenen Block in einer C#-Blockdatei mit
  `[State]` schreiben.
- Mit 0 Eingängen ist der Block eine Quelle, die nur von `t` abhängt.
- Auf dem Gerät läuft der Block noch nicht. Eigene Blöcke aus einer C#-Blockdatei werden dagegen schon für das Gerät übersetzt.

| Simulink | MatPerfekt |
|---|---|
| MATLAB Function mit `function y = f(u)` | C#-Funktion mit `y = …;` |
| mehrere Ein-/Ausgänge `function [a, b] = f(x, z)` | Eingaenge = 2, Ausgaenge = 2: `y1 = …; y2 = …;` aus `u1`, `u2` |
| `persistent` | nicht vorhanden (Speicherblöcke oder C#-Blockdatei) |

```csharp test
// Nichtlineare Kennlinie im Regelkreis: Ventil mit Totzone und Sättigung als Funktion, P-Regler davor
var m = new Model(10, 0.01);
var w = m.Add("Step", new { Zeit = 1, Endwert = 1 }, "Sollwert");
var e = m.Add("Sum", null, "Regelabweichung");
var k = m.Add("Gain", new { K = 4 }, "Regler");
var ventil = m.Add("CsFunction", new { Code = """
    // Totzone ±0,1, darüber linear, begrenzt auf ±1
    double z = Abs(u) < 0.1 ? 0 : u - Sign(u) * 0.1;
    y = Max(-1, Min(1, z));
    """ }, "Ventil");
var g = m.Add("PT1", new { K = 2, T = 1 }, "Strecke");
var y = m.Add("SubOut", null, "y");
m.Connect(w, e.In(0)).Connect(e, k).Connect(k, ventil).Connect(ventil, g).Connect(g, e.In(1)).Connect(g, y);
var r = Sim(m);
Print($"y am Ende {Num(Math.Round(r.Out["y"].Y[^1], 3))} (P-Regler mit Totzone: bleibende Abweichung)");
Plot(r.Out["y"].T, r.Out["y"].Y, "y");
```

```text
y am Ende 0.867 (P-Regler mit Totzone: bleibende Abweichung)
```

```csharp test
// Zwei Ausgänge, keine Eingänge: Lissajous-Figur aus t
var m = new Model(6.3, 0.01);
var f = m.Add("CsFunction", new { Eingaenge = 0, Ausgaenge = 2, Code = "y1 = Sin(3 * t);\ny2 = Cos(2 * t);" }, "Figur");
var a = m.Add("SubOut", null, "x");
var b = m.Add("SubOut", null, "y");
m.Connect(f.Out(0), a).Connect(f.Out(1), b);
var r = Sim(m);
Print($"{r.Out["x"].Y.Length} Punkte, x zwischen {Num(Math.Round(r.Out["x"].Y.Min(), 2))} und {Num(Math.Round(r.Out["x"].Y.Max(), 2))}");
Plot(r.Out["x"].Y, r.Out["y"].Y, "Lissajous");
```

```text
631 Punkte, x zwischen -1 und 1
```
