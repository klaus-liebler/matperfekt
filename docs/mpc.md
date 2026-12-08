# Modellprädiktive Regelung (MPC)

Nachgebaut nach dem Kern der Model Predictive Control Toolbox (`mpc`, `mpcmove`, `sim`) für Strecken mit einem Eingang und
einem Ausgang, dazu `quadprog` aus der Optimization Toolbox als eigener Löser für quadratische Programme (duales
Active-Set-Verfahren nach Goldfarb und Idnani). Code: `dotnet/MatPerfekt.Compiler/Api/Mpc.cs`, `Api/Quadprog.cs` und der
gemeinsame Rechenkern `Shared/MpcCore.cs`, `Shared/QpSolver.cs`, den auch der Block „MPC-Regler“ benutzt. Tests: `MpcTests.cs`
und der MATLAB-Vergleich `MatlabVergleichTests.Qp.cs` (9 Aufgaben gegen `quadprog`, MATLAB R2025b). Die MPC Toolbox selbst
war für den Vergleich nicht vorhanden; geprüft werden deshalb Eigenschaften (Deadbeat, stationäre Genauigkeit, Grenzen).
Die Beispiele hier laufen als Test (`npm run test:docs`) und stehen als Hilfe im Editor.

| MATLAB | MatPerfekt |
|---|---|
| `x = quadprog(H,f,A,b,Aeq,beq,lb,ub)` | `var r = Quadprog(H, f, A, b, Aeq, beq, lb, ub)`: `r.X`, `r.Fval`, `r.ExitFlag`, `r.LambdaIneq` … |
| `mpcobj = mpc(plant,Ts,p,m)` | `var mpc = new Mpc(plant, Ts, p, m)` (Standard p = 10, m = 2 wie die Toolbox) |
| `mpcobj.Weights.OV`, `.MVRate`, `.MV` | `OutputWeight` (1), `RateWeight` (0,1), `InputWeight` (0) |
| `mpcobj.MV.Min/Max/RateMin/RateMax` | `UMin`, `UMax`, `DuMin`, `DuMax` (hart) |
| `mpcobj.OV.Min/Max` | `YMin`, `YMax` (weich, Gewicht `SoftWeight`) |
| `u = mpcmove(mpcobj,state,ym,r)` | `u = mpc.Move(ym, r)`; Zustand steckt im Objekt, `Reset()` setzt zurück |
| `sim(mpcobj,N,r)` | `mpc.Sim(tEnd, r)` oder `mpc.Sim(tEnd, t => r(t), wirklicheStrecke, t => störung(t))` |
| MPC Designer (App) | Reiter „Apps“ → „MPC Designer“ oder `MpcDesigner(G)`: Horizonte, Gewicht Δu, Grenzen, Störsprung; „Ins Workspace“, „Als Code“, „Als Block“ |

## Quadratische Programme

`Quadprog` minimiert ½·x'·H·x + f'·x unter A·x ≤ b, Aeq·x = beq und lb ≤ x ≤ ub. H muss positiv definit sein (streng
konvex); dann gibt es genau eine Lösung, und der Löser findet sie in endlich vielen Schritten. Die Lagrange-Multiplikatoren
haben dieselben Vorzeichen wie bei MATLAB.

```csharp test
// Portfolio: Varianz klein halten bei mindestens 8 % Rendite, Anteile ≥ 0 und zusammen 1
var cov = Mat("0.04 0.006 0; 0.006 0.09 0.012; 0 0.012 0.16");
double[] rendite = [0.05, 0.09, 0.14];
var r = Quadprog(2 * cov, [0, 0, 0], Mat("-0.05 -0.09 -0.14"), [-0.08], Mat("1 1 1"), [1], [0, 0, 0], null);
Print($"Anteile {string.Join(" / ", r.X.Select(v => Num(Math.Round(v, 3))))}, Varianz {Num(Math.Round(r.Fval, 5))}");
Print($"Schattenpreis der Rendite {Num(Math.Round(r.LambdaIneq[0], 4))}");
```

```text
Anteile 0.521 / 0.262 / 0.217, Varianz 0.02757
Schattenpreis der Rendite 0.3432
```

## MPC-Regler

Der Regler sagt mit dem Streckenmodell die Regelgröße p Schritte voraus und wählt m Stellgrößenänderungen so, dass
Σ (wy·(y − r))² + Σ (wΔu·Δu)² + Σ (wu·u)² am kleinsten ist; ausgegeben wird nur die erste, im nächsten Schritt wird neu
gerechnet (gleitender Horizont). Ein Kalman-Filter schätzt den Zustand und eine konstante Ausgangsstörung (wie die
Toolbox): das wirkt wie ein I-Anteil, der Regler erreicht den Sollwert auch mit falschem Modell. Bei integrierender Strecke
entfällt das Störmodell (`DisturbanceModel` ist dann `false`).

```csharp test
// PT2-Strecke, Stellgröße zwischen 0 und 1,5, Änderung höchstens 0,3 je Schritt
var g = Tf([2], [1, 3, 2]);
var mpc = new Mpc(g, 0.1, 20, 3) { UMin = 0, UMax = 1.5, DuMax = 0.3, DuMin = -0.3 };
var s = mpc.Sim(6, 1);
Print($"u größter Wert {Num(Math.Round(s.U.Max(), 3))}, y am Ende {Num(Math.Round(s.Y[^1], 4))}");
Plot(s.T, s.Y, "y");
Plot(s.T, s.U, "u");
```

```text
u größter Wert 1.5, y am Ende 1
```

## Modellfehler, Störung und weiche Grenzen

`Sim` kann eine andere (wirkliche) Strecke regeln als das Modell und eine Störung am Ausgang addieren. `YMax` ist eine
weiche Grenze: der Regler hält sie in seiner Vorhersage ein, solange u- und Δu-Grenzen es zulassen (sonst kostet der
Schlupf `SoftWeight`). Ist das Modell falsch, stimmt die Vorhersage nicht, und die Grenze gilt nur ungefähr.

```csharp test
// Modell 1/(s² + 0,6·s + 1); wirkliche Strecke mit 30 % mehr Verstärkung, ab t = 12 s Störung −0,2
var g = Tf([1], [1, 0.6, 1]);
var echt = Tf([1.3], [1, 0.6, 1]);
var frei = new Mpc(g, 0.1, 30, 5) { RateWeight = 0.01 };
var grenze = new Mpc(g, 0.1, 30, 5) { RateWeight = 0.01, YMax = 1.02 };
Print($"Modell stimmt: Überschwingen ohne Grenze {Num(Math.Round(frei.Sim(20, 1).Overshoot, 3))}, mit YMax = 1,02: {Num(Math.Round(grenze.Sim(20, 1).Overshoot, 3))}");
var a = frei.Sim(20, t => 1, echt, t => t >= 12 ? -0.2 : 0);
var b = grenze.Sim(20, t => 1, echt, t => t >= 12 ? -0.2 : 0);
Print($"Modell 30 % zu klein: ohne Grenze {Num(Math.Round(a.Overshoot, 3))}, mit {Num(Math.Round(b.Overshoot, 3))}");
Print($"y am Ende {Num(Math.Round(b.Y[^1], 3))} (Störung und Modellfehler ausgeregelt)");
Plot(a.T, a.Y, "ohne Grenze");
Plot(b.T, b.Y, "YMax = 1,02");
```

```text
Modell stimmt: Überschwingen ohne Grenze 0.054, mit YMax = 1,02: 0.02
Modell 30 % zu klein: ohne Grenze 0.228, mit 0.094
y am Ende 1 (Störung und Modellfehler ausgeregelt)
```

## Ein Schritt von Hand

Mit `Move` lässt sich der Regler in eine eigene Schleife oder an Messdaten hängen; `PredictedY` und `PlannedU` zeigen, was
er im letzten Schritt geplant hat.

```csharp test
var mpc = new Mpc(Tf([0.4], [1, -0.8], 0.1), 0.1, 5, 2);
double u = mpc.Move(0, 1);   // Messung 0, Sollwert 1
Print($"u = {Num(Math.Round(u, 3))}, geplant {string.Join(" ", mpc.PlannedU.Select(v => Num(Math.Round(v, 2))))}");
Print($"vorhergesagt {string.Join(" ", mpc.PredictedY.Select(v => Num(Math.Round(v, 2))))}");
```

```text
u = 2.307, geplant 2.31 0.55 0.55 0.55 0.55
vorhergesagt 0.92 0.96 0.99 1.01 1.03
```

## Block „MPC-Regler“

Im Blockschaltbild steht der Regler in der Bibliothek „Diskret“ (wie „MPC Controller“): Eingänge Messung y und Sollwert r,
Ausgang u. Das Streckenmodell kommt als Zähler und Nenner in s (wird mit Halteglied diskretisiert) oder in z; leere Grenzen
gelten als „keine“. Block und `Mpc` im Skript benutzen denselben Rechenkern und rechnen dasselbe. Auf dem Gerät läuft der
Block noch nicht.

```csharp test
// PT2-Strecke 2/(s² + 3s + 2) im Regelkreis, Sollwertsprung bei t = 1 s, Stellgröße höchstens 1,2
var m = new Model(6, 0.01);
var r = m.Add("Step", new { Zeit = 1, Endwert = 1 }, "r");
var mpc = m.Add("Mpc", new { Zaehler = new[] { 2.0 }, Nenner = new[] { 1.0, 3, 2 }, p = 20, m = 3, UMax = new[] { 1.2 }, Abtastzeit = 0.1 }, "MPC");
var g = m.Add("TransferFcn", new { Zaehler = new[] { 2.0 }, Nenner = new[] { 1.0, 3, 2 } }, "Strecke");
var y = m.Add("SubOut", null, "y");
var u = m.Add("SubOut", null, "u");
m.Connect(g, mpc.In(0)).Connect(r, mpc.In(1)).Connect(mpc, g).Connect(g, y).Connect(mpc, u);
var e = Sim(m);
Print($"u höchstens {Num(Math.Round(e.Out["u"].Y.Max(), 3))}, y am Ende {Num(Math.Round(e.Out["y"].Y[^1], 3))}");
Plot(e.Out["y"].T, e.Out["y"].Y, "y");
Plot(e.Out["u"].T, e.Out["u"].Y, "u");
```

```text
u höchstens 1.2, y am Ende 1
```
