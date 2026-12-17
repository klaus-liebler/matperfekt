# C#-Skript-API: MATLAB-Entsprechungen

Skripte (`.cs`) sind C#-Top-Level-Anweisungen. Alle Funktionen unten sowie `System.Math` (`Sin`, `Exp`, `PI` …) sind ohne Präfix nutzbar. Quelltext: `dotnet/MatPerfekt.Compiler/Api/`.

Beispiele: Jeder Block ` ```csharp test ` in dieser Datei läuft als Test (`web/test/doc-examples.test.ts`), seine Ausgabe muss dem Block darunter gleichen. Der Editor zeigt dieselben Beispiele im Hover und bei den Vorschlägen. Offenes Modell ist dabei `examples/modelle/pid-regelkreis.mpm.json`.

## Command Window, Workspace und Abschnitte

Skripte und Befehle teilen sich die Variablen, sie bleiben nach dem Lauf erhalten. Stopp leert den Workspace.

| MATLAB | MatPerfekt |
|---|---|
| `x = 3`, `x*2` im Command Window | ebenso; ohne `;` erscheint das Ergebnis (`ans = 6`) |
| `clear`, `clear x`, `who`, `whos`, `clc`, `close all` | ebenso, nur im Command Window |
| Befehlsform `hold on`, `grid off`, `axis tight`, `legend off`, `xlabel Zeit`, `format long` | im Command Window ebenso: die Wörter nach dem Befehl werden Texte, `hold on` ist `Hold("on")`. Gilt für jede Funktion der Skript-API mit Text-Parametern (Groß-/Kleinschreibung egal), nicht wenn das erste Wort eine Variable ist. In Skripten die Funktionsform schreiben |
| `format long`, `format short` | `NumberFormat("long")` (15 Stellen), `NumberFormat("short")` (5 Stellen, Vorgabe); gilt bis zum nächsten Aufruf |
| `%%` trennt Abschnitte | `//%%` trennt Abschnitte, Strg+Enter führt den aktuellen aus |

Klassen und lokale Funktionen gelten nur im Skript oder Abschnitt, in dem sie stehen. Für andere Abschnitte eine Variable nehmen: `Func<double, double> f = x => x * x;`.

### Live-Skripte und Publish

Ein gewöhnliches Skript ist zugleich Live-Skript (wie `.mlx` im Live Editor, aber als reiner Text): „Live-Skript“ im Menüband führt es aus
und zeigt rechts ein Dokument. Jeder Abschnitt (`//%% Überschrift`) erscheint mit seinem Text, seinem Code, seiner Ausgabe und seinen Diagrammen.
Ein Laufzeitfehler steht beim Abschnitt, in dem er auftrat.

| MATLAB | MatPerfekt |
|---|---|
| Textzeilen im Live Editor | Kommentarzeilen `//` am Anfang eines Abschnitts: Absätze (Leerzeile trennt), Listen mit `- `, `**fett**`, `*kursiv*`, `` `Code` ``, Überschriften `#` |
| Gleichungen (LaTeX) | `$…$` im Text, `$$…$$` als eigene Zeile, gesetzt vom selben Formelsatz wie die Diagrammbeschriftungen |
| Ausgabe neben/unter dem Code | `Print`-Ausgaben und Diagramme beim Abschnitt, der sie erzeugt hat (das Diagramm bei der Zeile, die es zuletzt geändert hat) |
| Teilen über MATLAB Drive | „Link teilen“, siehe unten |
| `publish('skript.m')` | „Publish“: Bericht `html/<Skript>.html` im Projekt, Diagramme als SVG eingebettet, Code wie im Editor eingefärbt (helles Thema, Inline-Farben; ebenso Drucken/PDF, Live-Ansicht und Lernpfad), ohne Abhängigkeiten |
| Export als PDF | „Drucken/PDF“ öffnet den Druckdialog des Browsers („Als PDF speichern“) |

„Link teilen“ (Skript und Modell) kopiert einen Link, der die Datei selbst enthält: komprimiert hinter `#/teilen?d=`. Dieser Teil der Adresse geht nicht an den Server. Wer den Link öffnet, bekommt eine ungespeicherte Kopie; Speichern legt sie im Projektordner ab. Über 32 KB wird der Link zu lang für Mail und Messenger, dann die Datei selbst weitergeben. Der HTML-Bericht ist ebenfalls eine einzelne Datei.

```csharp test
// Sprungantwort eines PT1-Glieds $G(s) = \frac{K}{1 + sT}$
var K = 2.0; var T = 0.5;
//%% Antwort
// - Endwert *K*
// - nach $t = 3T$ sind $1 - e^{-3} \approx 95\,\%$ erreicht
var r = StepResponse(Tf(new[] { K }, new[] { T, 1.0 }), 3);
Plot(r.T, r.Y, "y");
Print(Interp1(r.T, r.Y, 3 * T) / K);
```

```text
0.95021
```

### Aufgaben mit automatischer Prüfung (wie MATLAB Grader)

Übungsblätter prüfen sich selbst: Jede Prüfung schreibt `✓ Beschreibung` oder `✗ Beschreibung: Grund`. Am Ende des Laufs steht die Bilanz
`☑ Prüfungen: N von M bestanden`. Im Live-Skript und im Bericht (Publish) sind die Zeilen grün, rot und blau hinterlegt. Jede Prüfung gibt
`true`/`false` zurück, damit das Skript darauf reagieren kann.

| MATLAB Grader | MatPerfekt |
|---|---|
| Assessment „Variable equals reference“ (Toleranz 1e-4) | `CheckNear("Beschreibung", wert, erwartet)`, `CheckNear(…, tol)`; auch für Vektoren (gleiche Länge, größte Abweichung) |
| Assessment mit MATLAB-Code (`assert`) | `Check("Beschreibung", bedingung)` |
| Grenzen (z. B. Phasenreserve ≥ 45°) | `CheckRange("Beschreibung", wert, min, max)`, offene Grenze `double.PositiveInfinity` |
| Ergebnis der Einreichung | Bilanz am Ende, oder sofort mit `var (bestanden, gesamt) = CheckSummary();` |

```csharp test
// Aufgabe: P-Regler für G(s) = 1/(s+1)³ so wählen, dass die Phasenreserve mindestens 45° beträgt
var G = Tf(new[] { 1.0 }, new[] { 1.0, 3, 3, 1 });
var Kp = 2.0;                                   // Lösung der Studierenden
var m = Margin(Kp * G);
CheckRange("Phasenreserve ≥ 45°", m.Pm, 45, double.PositiveInfinity);
Check("Regelkreis stabil", IsStable(Feedback(Kp * G, 1)));
CheckNear("bleibende Regelabweichung 1/(1+Kp)", 1 - DcGain(Feedback(Kp * G, 1)), 1 / 3.0);
```

```text
✓ Phasenreserve ≥ 45°
✓ Regelkreis stabil
✓ bleibende Regelabweichung 1/(1+Kp)
☑ Prüfungen: 3 von 3 bestanden
```

## Modelle und Workspace

| Simulink | MatPerfekt |
|---|---|
| Variable im Blockparameter | `m["Gain1"]["K"] = "2*c1"` oder im Eigenschaftenfeld |
| `out = sim(mdl)` | `var r = Simulate(CurrentModel());` |
| `sim("mdl", "StopTime", "20")`, `Simulink.SimulationInput` mit `setBlockParameter`/`setVariable` | `var r = Sim("pid-regelkreis", ("Regler.Kp", 3), ("Kp", 2), ("StopTime", 20));` oder `Sim("tank", new { c2 = 0.3 })`. Modell aus dem Projekt (Name mit oder ohne Ordner und Endung; ein offenes Modell in seinem aktuellen Stand) oder aus dem Skript (`Sim(m, …)`). Parameter gelten nur für diesen Lauf: `"Block.Parameter"` (auch Maskenparameter eines Submodells, `"Strecke.K"`), Workspace-Variable, oder `StopTime`, `Step`, `Solver`, `RelTol`, `MaxStep`. Legt keine Variablen an, gut für Schleifen |
| Endzustand speichern, Anfangszustand laden (`SaveFinalState`, `LoadInitialState` mit Operating Point) | `var a = Sim("pid-regelkreis", ("StopTime", 6), ("SaveFinalState", true));` liefert `a.FinalState` (`SimState`: Zeit `T`, Zustände `X`, Speicher aller Blöcke, auch Totzeiten, Verzögerungen, Zustandsautomaten und eigene C#-Blöcke). `Sim("pid-regelkreis", ("InitialState", a.FinalState))` rechnet ab `a.FinalState.T` bis zur Stoppzeit weiter, genau wie am Stück. Schrittweite und Blöcke müssen gleich sein, Parameter dürfen sich ändern. `x.Save("zustand")` / `SimState.Load("zustand")` (Datei `zustand.simstate.json` im Projekt). Im Modelleditor: Felder „Endzustand“ und „Anfangszustand“ unter den Einstellungen (Workspace-Variablen) |
| `out.h` (To Workspace) | `r.Out["h"].T`, `r.Out["h"].Y`, ab dem nächsten Lauf auch `h.T`, `h.Y` |
| Modell im Skript bauen | `var m = new Model(10, 0.01); var g = m.Add("PT1", new { K = 2, T = 0.5 }, "Strecke"); m.Connect(a, g);`, `m.Chain(a, b, c)`; Position mit `g.X`, `g.Y` (sonst automatisch) |
| Outport-Logging (`yout`) | Ein Ausgang (Outport, Typ `SubOut`) im obersten Modell zeichnet sein Signal auf: nach dem Lauf als Variable mit dem Namen des Blocks im Workspace, bei `Sim`/`Simulate` in `r.Out["y"]`. Andere Zeichen als Buchstaben und Ziffern werden zu `_`. Auch bei Läufen auf dem Gerät |
| `add_block` mit einer Übertragungsfunktion | `var (ein, aus) = m.Add(G, "Strecke");` (TransferFcn; mit Totzeit davor ein TransportDelay) |
| Modell anzeigen | `Show(m)` (im Tutorial-Versuch: Blockbild im Versuchsbereich) |
| Schrittweise simulieren (Simulation Pacing, Tune) | `var sim = Start(m); sim.Advance(dt); sim["x"], sim.T, sim.Out["x"], sim.Time; sim.Restart()`. Geänderte Parameter (`g["K"] = 3`) gelten ab dem nächsten `Advance` |
| Solver wählen | `m.Solver = "rk4"`, `"heun"` oder `"euler"` (feste Schrittweite), `"ode45"` mit variabler Schrittweite; `m.RelTol = 1e-6` setzt dessen Toleranz, `m.Step` ist dann das Ausgaberaster; `m.ZeroCrossing = false` schaltet die Nulldurchgangserkennung ab (Relais, Schalter, Sättigung, Dreipunktglied schalten dann erst auf dem Raster) |
| `linearize(mdl, io, op)` (Simulink Control Design) | `var G = Linearize("pid-regelkreis", "Sollwert", "Strecke");` Ergebnis ist ein `Ss` minimaler Ordnung. Eingang: Signal, auf das eine Störung addiert wird (`"Block"` oder `"Block:1"` für Ausgang 1, in Submodellen `"Submodell/Block"`), Ausgang: gemessenes Signal. `t: 20` linearisiert um den Zustand der Simulation bei 20 s (Vorgabe: Anfangswerte), `openInput: true` schneidet den Kreis am Eingang auf (wie `openinput`), `parameters:` wie bei `Sim`. Totzeiten außerhalb von Schleifen bleiben exakt (`G.InputDelay`), in Schleifen nähert Padé sie (`pade: 3`, mit Hinweis). Diskrete Blöcke bleiben eingefroren (Hinweis) |
| `frestimate(mdl, io, sinestream(w))` (Simulink Control Design), Bode-Plotter in BORIS | `var H = Frestimate("pid-regelkreis", "Sollwert", "Strecke", Logspace(-1, 1, 20));` addiert je Kreisfrequenz einen Sinus auf das Eingangssignal (Signale wie bei `Linearize`), wartet das Einschwingen ab (`settle:` in s, Vorgabe Stoppzeit des Modells, mindestens 3 Perioden) und misst per Fourier-Analyse über `periods:` Perioden (Vorgabe 4) Betrag und Phase. `amplitude:` (Vorgabe 1), `parameters:` wie bei `Sim`. Ergebnis: `Frd` mit `H.W`, `H.H`, `H.Mag`, `H.PhaseDeg`; `Bode(H, G)` zeichnet Messung und Modell. Bei Nichtlinearitäten (Begrenzung, Lose) die Beschreibungsfunktion für diese Amplitude |
| `[A,B,C,D] = linmod(mdl)` | `var lm = Linmod("pid-regelkreis", new[] { "Sollwert" }, new[] { "Strecke", "Regler" });` mit `lm.A`, `lm.B`, `lm.C`, `lm.D`, `lm.States`, `lm.Y0` (Werte im Arbeitspunkt); `lm[1, 0]` ist die Übertragung von Eingang 0 zu Ausgang 1 als `Ss` |
| `opspec = operspec(mdl)`, `op = findop(mdl, opspec)`, `linearize(mdl, io, op)` | `var op = Findop("tank", Operspec().FreeInput("Zulauf").Output("Füllstand", 9));` sucht den stationären Arbeitspunkt: alle Ableitungen null, Zielwerte erreicht. `Input(signal, wert)` setzt ein Signal fest, `FreeInput(signal, start)` lässt es suchen, `Output(signal, ziel)` gibt einen Zielwert vor. Ohne Vorgaben gelten die Quellen des Modells zur Zeit `t:`, `parameters:` wie bei `Sim`. Ergebnis: `op.States`, `op.X`, `op.U`, `op.Y`, `op["Name"]`, `op.Converged`, `op.Unsteady` (Zustände ohne Ruhelage). `Linearize(…, op: op)` und `Linmod(…, op: op)` linearisieren genau um diesen Punkt |

### Beispiele

```csharp test
// Frequenzgang des Regelkreises vom Sollwert zum Istwert: mit Sinus gemessen und linearisiert
var w = new[] { 0.3, 1.0, 3.0 };
var H = Frestimate("pid-regelkreis", "Sollwert", "Strecke", w, settle: 30);
var F = Freqresp(Linearize("pid-regelkreis", "Sollwert", "Strecke"), w);
for (int k = 0; k < w.Length; k++)
    Print($"ω = {w[k]}: gemessen |H| = {H.Mag[k]:F4}, ∠ {H.PhaseDeg[k]:F2}°; linearisiert |F| = {F[k].Magnitude:F4}, ∠ {F[k].Phase * 180 / Math.PI:F2}°");
```

```text
ω = 0.3: gemessen |H| = 0.8921, ∠ -12.90°; linearisiert |F| = 0.8921, ∠ -12.90°
ω = 1: gemessen |H| = 0.8951, ∠ -17.56°; linearisiert |F| = 0.8951, ∠ -17.56°
ω = 3: gemessen |H| = 0.7413, ∠ -90.01°; linearisiert |F| = 0.7413, ∠ -90.01°
```

```csharp test
// Arbeitspunkt des Tanks h' = c1·u − c2·√h: Zulauf für die Füllhöhe 9 suchen, dann genau dort linearisieren
var u0 = 1.0; var c1 = 0.5; var c2 = 0.25;   // Variablen des Modells
var op = Findop("tank", Operspec().FreeInput("Zulauf", 1).Output("Füllstand", 9));
Print(op);
var G = Linearize("tank", "Zulauf", "Füllstand", op: op);
Print($"Pol {Num(Pole(G)[0].Real)} = −c2/(2·√9)");
```

```text
Arbeitspunkt gefunden (9 Schritte, Rest 2.2204E-16)
Zustände:
  Füllstand = 9
Eingänge:
  Zulauf = 1.5   (gesucht)
Ausgänge:
  Füllstand = 9
Pol -0.041667 = −c2/(2·√9)
```

```csharp test
// Outport-Logging: Ein Ausgang im obersten Modell erscheint nach dem Lauf unter seinem Namen
var m = new Model(2, 0.01);
var u = m.Add("Step", new { Zeit = 0, Endwert = 1 }, "Sprung");
var g = m.Add("PT1", new { K = 2, T = 0.5 }, "Strecke");
var y = m.Add("SubOut", null, "y");
m.Chain(u, g, y);
Print($"y(2 s) = {Num(Simulate(m).Out["y"].Y[^1])}");
```

```text
y(2 s) = 1.9634
```

```csharp test
// Nulldurchgänge (ode45): Das Relais schaltet bei t = 0,237 s ein, ∫ u dt bis 1 s ist dann genau 0,763.
// Ohne Erkennung schaltet es erst auf dem Raster (0,3 s); m.ZeroCrossing = false wie im Ribbon abgeschaltet
foreach (var zc in new[] { true, false })
{
    var m = new Model(1, 0.1) { Solver = "ode45", ZeroCrossing = zc };
    var rel = m.Add("Relay", new { Ein_ab = 0.237, Aus_ab = 0.1, Wert_Ein = 1, Wert_Aus = 0 }, "Relais");
    m.Chain(m.Add("Clock", null, "t"), rel, m.Add("Integrator", null, "Int"), m.Add("SubOut", null, "y"));
    Print($"ZeroCrossing = {zc}: ∫ u dt = {Num(Simulate(m).Out["y"].Y[^1])}");
}
```

```text
ZeroCrossing = True: ∫ u dt = 0.763
ZeroCrossing = False: ∫ u dt = 0.7
```

```csharp test
// XY-Graph: Lissajous-Figur aus zwei Sinussignalen (1 Hz und 2 Hz). Im Skript wie ein Scope mit zwei Kanälen x, y
var m = new Model(1, 0.005);
var xy = m.Add("XYGraph", new { Gleich_skaliert = 1 }, "XY");
m.Connect(m.Add("Sine", new { Frequenz_Hz = 1 }, "x"), xy.In(0));
m.Connect(m.Add("Sine", new { Frequenz_Hz = 2 }, "y"), xy.In(1));
var r = Simulate(m);
double[] x = r["XY"][0], y = r["XY"][1];
Plot(x, y);
Print($"{x.Length} Punkte, x von {Num(x.Min())} bis {Num(x.Max())}, y von {Num(y.Min())} bis {Num(y.Max())}");
```

```text
201 Punkte, x von -1 bis 1, y von -1 bis 1
```

```csharp test
// Simulieren mit geänderten Parametern (offenes Modell: PID-Regelkreis, Sollwertsprung bei 1 s)
var r = Sim(CurrentModel(), ("Regler.Kp", 3), ("StopTime", 20));
Print($"Kanäle im Scope: {r["Scope"].Length}, Ende bei {Num(r.T[^1])} s");
```

```text
Kanäle im Scope: 3, Ende bei 20 s
```

```csharp test
// Maske: Das Modell maske-strecke hat ein Submodell „Strecke“ (PT1) mit den Maskenparametern K und T.
// Im Skript setzt man sie wie Blockparameter, nur für diesen Lauf
foreach (var k in new[] { 1.0, 2, 4 })
    Print($"K = {k}: y(5 s) = {Num(Sim("maske-strecke", ("Strecke.K", k), ("Strecke.T", 0.25)).Out["y"].Y[^1])}");
```

```text
K = 1: y(5 s) = 1
K = 2: y(5 s) = 2
K = 4: y(5 s) = 4
```

```csharp test
// Systemzustand speichern und laden: bis 6 s rechnen, Endzustand merken, dann mit anderem Kp weiterrechnen.
// Ohne Änderung ergibt das genau den Lauf am Stück
var ganz = Sim("pid-regelkreis");
var a = Sim("pid-regelkreis", ("StopTime", 6), ("SaveFinalState", true));
Print(a.FinalState);
var b = Sim("pid-regelkreis", ("InitialState", a.FinalState));
Print($"Weiter ab t = {Num(b.T[0])} s, Ende gleich: {b["Scope"][1][^1] == ganz["Scope"][1][^1]}");
var c = Sim("pid-regelkreis", ("InitialState", a.FinalState), ("Regler.Kp", 1));
Print($"Mit Kp = 1 ab 6 s: y(15 s) = {c["Scope"][1][^1]:F3}");
```

```text
Simulationszustand bei t = 6 s (4 Zustände, 5 Blöcke)
Weiter ab t = 6 s, Ende gleich: True
Mit Kp = 1 ab 6 s: y(15 s) = 1.000
```

```csharp test
// Strecke vom Reglerausgang bis zur Regelgröße, Kreis am Reglerausgang aufgeschnitten
var G = Linearize(CurrentModel(), "Regler", "Strecke", openInput: true);
Print(Tf(G));
```

```text
         1
  ---------------
  s^2 + 0.8 s + 1
```

```csharp test
// Modell im Skript bauen und simulieren
var m = new Model(10, 0.01);
var u = m.Add("Step", new { Zeit = 0, Endwert = 1 }, "Sprung");
var g = m.Add("PT1", new { K = 2, T = 0.5 }, "Strecke");
var sc = m.Add("Scope", null, "Scope");
m.Chain(u, g, sc);
var r = Simulate(m);
Print($"Endwert {Num(r["Scope"][0][^1])}");
```

```text
Endwert 2
```

```csharp test
// Diskreter PID-Regler (Abtastzeit 0,1 s, Tustin) mit zwei Freiheitsgraden und Begrenzung an einer PT1-Strecke.
// Sollwertgewicht b < 1 nimmt den Stoß des P-Anteils auf Sollwertsprünge heraus: weniger Überschwingen, gleiche Störantwort
var m = new Model(8, 0.01);
var w = m.Add("Step", new { Zeit = 0, Endwert = 1 }, "Sollwert");
var r = m.Add("DiscretePID", new { Eingang = 1, Kp = 3, Ki = 4, b = 1, Abtastzeit = 0.1, Methode = 2, Begrenzung = 1, u_min = 0, u_max = 5 }, "Regler");
var g = m.Add("PT1", new { K = 1, T = 1 }, "Strecke");
var y = m.Add("SubOut", null, "y");
m.Connect(w, r.In(0)).Connect(g, r.In(1)).Connect(r, g).Connect(g, y);
foreach (var b in new[] { 1.0, 0.3 })
{
    var yb = Sim(m, ("Regler.b", b)).Out["y"].Y;
    Print($"b = {Num(b)}: Maximum {Num(yb.Max())}, y(8 s) = {Num(yb[^1])}");
}
```

```text
b = 1: Maximum 1.0318, y(8 s) = 1
b = 0.3: Maximum 1, y(8 s) = 1
```

```csharp test
// Logik und Simulation beenden: Der Lauf endet, sobald der Behälter (Integrator) 1 erreicht.
// Der Zulauf ist ein PWM-Signal (Tastgrad 0,25 mit 5 Hz), ein Mehrfachschalter wählt Halt, Zulauf oder Vollgas
var m = new Model(100, 0.01);
var d = m.Add("Constant", new { Wert = 0.25 }, "Tastgrad");
var pwm = m.Add("PwmGenerator", new { Frequenz_Hz = 5, Amplitude = 2 }, "PWM");
var k = m.Add("Constant", new { Wert = 2 }, "Wahl");
var s = m.Add("MultiportSwitch", new { Eingaenge = 3 }, "Schalter");
var halt = m.Add("Constant", new { Wert = 0 }, "Halt");
var voll = m.Add("Constant", new { Wert = 2 }, "Vollgas");
var tank = m.Add("Integrator", null, "Behälter");
var cmp = m.Add("CompareToConstant", new { Operator = 5, Konstante = 1 }, "voll?");
var stop = m.Add("StopSimulation", null, "Ende");
var y = m.Add("SubOut", null, "h");
m.Chain(d, pwm);
m.Connect(k, s.In(0)).Connect(halt, s.In(1)).Connect(pwm, s.In(2)).Connect(voll, s.In(3));
m.Chain(s, tank, cmp, stop);
m.Connect(tank, y);
var h = Simulate(m).Out["h"];
Print($"voll nach {Num(h.T[^1])} s (mittlerer Zulauf 0,5 je s), h = {Num(h.Y[^1])}");
```

```text
voll nach 2 s (mittlerer Zulauf 0,5 je s), h = 1
```

```csharp test
// Signalverlauf (Signal Editor): Sollwertprofil aus Punkten. Im Modelleditor zeichnet man es mit der Maus
// (Eigenschaften ▸ Verlauf); hier dieselben Punkte im Skript: Rampe auf 2 bis 3 s, halten, Sprung auf 1 bei 6 s
var m = new Model(8, 0.5);
var w = m.Add("SignalEditor", new { Zeiten = new[] { 0.0, 3, 6, 6 }, Werte = new[] { 0.0, 2, 2, 1 } }, "Sollwert");
var treppe = m.Add("SignalEditor", new { Zeiten = new[] { 0.0, 2, 4 }, Werte = new[] { 1.0, 3, 0 }, Interpolation = 1, Ende = 1 }, "Treppe");
m.Connect(w, m.Add("SubOut", null, "w")).Connect(treppe, m.Add("SubOut", null, "z"));
var r = Simulate(m);
Print("w: " + string.Join(" ", r.Out["w"].Y.Where((_, i) => i % 2 == 0).Select(Num)));
Print("z: " + string.Join(" ", r.Out["z"].Y.Where((_, i) => i % 2 == 0).Select(Num)));
```

```text
w: 0 0.66667 1.3333 2 2 2 1 1 1
z: 1 1 3 3 1 1 3 3 1
```

```csharp test
// Dieselbe Strecke dreimal: Nullstellen/Pole (Polpaar −1 ± 2j), Zustandsraum und diskret mit Ts = 0,1 s (ZOH-Diskretisierung aus C2d).
// Goto/From verteilen den Sprung ohne Leitungen
var G = Zpk(new Complex[0], new[] { new Complex(-1, 2), new Complex(-1, -2) }, 5);
var S = Ss(G);
var Gd = Tf(C2d(G, 0.1));
var m = new Model(6, 0.01);
var u = m.Add("Step", new { Zeit = 0, Endwert = 1 }, "Sprung");
var go = m.Add("Goto", new { Name = "u" }, "Goto");
m.Connect(u, go);
var blocks = new[] {
    m.Add("ZeroPole", new { Pole = new[] { -1.0 }, Pole_Im = new[] { 2.0 }, K = 5 }, "zp"),
    m.Add("StateSpace", new { A = S.A.ToArray(), B = S.B.ToArray(), C = S.C.ToArray(), D = new[] { S.D[0, 0] } }, "ss"),
    m.Add("DiscreteTransferFcn", new { Zaehler = Gd.Num, Nenner = Gd.Den, Abtastzeit = 0.1 }, "zd") };
foreach (var b in blocks)
{
    var f = m.Add("From", new { Name = "u" });
    var y = m.Add("SubOut", null, "y_" + b.Id);
    m.Chain(f, b, y);
}
var r = Simulate(m);
foreach (var b in blocks) Print($"{b.Id}: y(1 s) = {Num(r.Out["y_" + b.Id].Y[100])}, y(6 s) = {Num(r.Out["y_" + b.Id].Y[^1])}");
```

```text
zp: y(1 s) = 0.98584, y(6 s) = 0.99857
ss: y(1 s) = 0.98584, y(6 s) = 0.99857
zd: y(1 s) = 0.98584, y(6 s) = 0.99857
```

## Dateien (CSV und Text)

Skripte lesen und schreiben Dateien im Projektordner (`.csv`, `.txt`, `.dat`, `.tsv`, `.log`). Namen gehen mit oder ohne Ordner (`"messung.csv"`, `"daten/messung.csv"`). Geschriebene Dateien stehen sofort im Projekt und sind im selben Lauf wieder lesbar.

| MATLAB | MatPerfekt |
|---|---|
| `M = readmatrix("m.csv")` | `var M = Readmatrix("m.csv");` Trenner (Komma, Semikolon mit Dezimalkomma wie deutsches Excel, Tabulator, Leerzeichen) und Kopfzeilen werden erkannt, leere Felder werden NaN; `delimiter:`, `headerLines:` erzwingen |
| `T = readtable("m.csv")`, `T.Zeit` | `var T = Readtable("m.csv");` mit `T["Zeit"]` (Spalte nach Name aus der Kopfzeile, sonst `Var1` …), `T[0]`, `T.Data`, `T.Names`, `T.Height`. Textspalten (z. B. „Richtung“ auf/ab in der CSV von „Kennlinie messen“) werden NaN, die Zeilen bleiben Daten (Test: `FilesTests.TextspalteWieKennlinieMessen`) |
| `writematrix(M, "m.csv")` | `Writematrix(M, "m.csv")`, `Writematrix(M, "m.csv", ";")` (Semikolon schreibt Dezimalkomma) |
| `writetable(table(t, y), "m.csv")` | `Writetable(Table(("t", t), ("y", y)), "m.csv")` mit Kopfzeile |
| `readlines`, `writelines` | `Readlines("log.txt")`, `Writelines(zeilen, "log.txt")` |

### Beispiele

```csharp test
// messung.csv liegt im Projekt (Semikolon, Dezimalkomma): Sprungantwort einer PT1-Strecke
var m = Readtable("messung.csv");
Print(m);
Print(m["y in V"]);
// Ergebnis schreiben und wieder lesen
Writetable(Table(("t", m[0]), ("y2", m[1].Select(v => 2 * v).ToArray())), "auswertung/doppelt.csv");
Print(Readmatrix("doppelt.csv"));
```

```text
5×2 Tabelle: t in s, y in V
[0 0.39 0.63 0.78 0.86]
     0     0
   0.5  0.78
     1  1.26
   1.5  1.56
     2  1.72
```

## Workspace speichern und laden (save, load, .mat)

`Save` schreibt Variablen in eine Workspace-Datei `*.mpws` im Projekt, `Load` liest sie wieder, auch aus MATLAB-Dateien `.mat`. Im Command Window gehen auch `save versuch`, `save versuch u y`, `load dryer` und `load dryer u2 y2`. Über der Variablentabelle stehen die Knöpfe **Speichern…** und **Laden…**; ein Doppelklick auf eine `.mpws`- oder `.mat`-Datei im Explorer zeigt, was darin steht, und fragt, bevor gleichnamige Variablen ersetzt werden.

| MATLAB | MatPerfekt |
|---|---|
| `save versuch` | `Save("versuch")`: alle übertragbaren Variablen in `versuch.mpws` |
| `save versuch u y` | `Save("versuch", "u", "y")` |
| `load versuch` | `Load("versuch")`: erst `versuch.mpws`, dann `versuch.mat`; gleichnamige Variablen werden ersetzt |
| `load dryer u2 y2` | `Load("dryer.mat", "u2", "y2")` |
| `S = load("versuch")`, `S.u` | `var s = Load("versuch");` mit `s.Get<double>("u")`, `s.Fields`, `s["u"]` |

- Steht der Dateiname als Text im Skript, sind die geladenen Variablen gleich danach im selben Skript nutzbar (`Load("dryer.mat"); Plot(u2);`).
- Übertragbar sind Zahlen, Vektoren, Matrizen, Text, komplexe Zahlen, `Tf`, `Ss`, `TimeSeries`, Simulationsergebnisse, `IdData`, Tabellen, `Struct` (geschachtelt, auch als Array) und `object[]`. Modelle, Funktionen und eigene Klassen bleiben weg; `Save` nennt sie.
- Format: JSON (`"format": "MatPerfekt-Workspace"`), lange Zahlenreihen (ab 16 Werten) als Base64 (Float64, little endian), NaN und ±Inf als Text. Dasselbe Format benutzt „Workspace konservieren“ im Tutorial.
- **.mat** (MAT-Datei Level 5, gespeichert mit `-v6` oder `-v7`, auch komprimiert): double, single, Ganzzahlen (werden double), logical, komplex, char (auch Umlaute, Textmatrix als `string[]`), struct (geschachtelt, struct-Arrays als `Struct[]`), cell (als `object[]`), sparse (wird voll). MATLAB-Objekte (z. B. `iddata`) und Funktionshandles werden mit Hinweis übersprungen, `-v7.3` (HDF5) und v4 mit Meldung abgelehnt. `.mat` schreiben kann MatPerfekt nicht.

### Beispiele

```csharp test
// Messung speichern, Workspace leeren, nur y wieder laden
double[] u = { 0, 1, 1, 1 };
double[] y = { 0, 0.39, 0.63, 0.78 };
double Ts = 0.5;
Save("versuch", "u", "y");
var s = Load("versuch", "y");
Print(s);
Print(s.Get<double[]>("y")[^1]);
```

```text
struct mit 1 Feld: y
0.78
```

```csharp test
// Was nicht übertragbar ist (Funktionen, Modelle, eigene Klassen), nennt Save
var G = Tf(new[] { 2.0 }, new[] { 1.0, 3 });
var st = new Struct();
st["name"] = "Strecke";
st["K"] = 2.0;
Func<double, double> f = x => x * x;
Save("alles", "G", "st", "f");
var w = Load("alles");
Print(string.Join(", ", w.Fields));
Print(w.Get<Struct>("st").Get<string>("name"));
```

```text
Save: nicht gespeichert (Typ nicht übertragbar): f (Func<double, double>)
G, st
Strecke
```

## Matrizen und lineare Algebra

| MATLAB | MatPerfekt |
|---|---|
| `A = [1 2; 3 4]` im Command Window | `A = [[1, 2], [3, 4]]` (ohne Typ wird daraus eine Matrix) |
| `v = [1 2 3]`, `v = [1; 2; 3]` im Command Window | `v = [1, 2, 3]`, `v = [[1], [2], [3]]` |
| `A = [1 2; 3 4]` im Skript | `Matrix A = [[1, 2], [3, 4]];` (dieselbe Schreibweise, im Skript mit Typ) |
| `v = [1 2 3]`, `v = [1; 2; 3]` im Skript | `Matrix v = [1, 2, 3];`, `Matrix v = [[1], [2], [3]];` |
| `eye(n)`, `zeros(r,c)`, `ones(r,c)`, `diag(v)` | `Eye(n)`, `Zeros(r, c)`, `Ones(r, c)`, `Diag(1, 2, 3)` |
| `A'`, `A*B`, `A.*B`, `A./B`, `A^n` | `A.T`, `A * B`, `A.Times(B)`, `A.Over(B)`, `A.Pow(n)` |
| `A\b`, `inv(A)`, `det(A)` | `Solve(A, b)` bzw. `A.Solve(b)`, `Inv(A)`, `Det(A)`. Nicht quadratisch: kleinste Quadrate bzw. Basislösung wie MATLAB |
| `eig(A)`, `expm(A)`, `rank(A)`, `rank(A,tol)`, `trace(A)` | `Eig(A)`, `Expm(A)` (Higham 2005 wie MATLAB), `Rank(A)`, `Rank(A, tol)`, `Trace(A)` |
| `[V,D] = eig(A)` | `var (V, D) = EigVectors(A);` (komplex, Math.NET `Matrix<Complex>`; reell: `V.Real()`); symmetrisch: `var (V, D) = EigSym(A);` (reell) |
| `[U,T] = schur(A)`, `schur(A,'complex')` | `var (U, T) = Schur(A);` (reelle Schur-Form), `SchurComplex(A)` |
| `rcond(A)` | `Rcond(A)`; `A\b` und `inv` warnen wie MATLAB bei (fast) singulären Matrizen und rechnen weiter |
| `kron(A,B)`, `dot(a,b)`, `cross(a,b)` | `Kron(A, B)`, `Dot(a, b)`, `Cross(a, b)` |
| `sum(A,1)`, `sum(A,2)`, `prod(A,1)`, `cumsum(A)`, `cumprod(A)` | `Sum(A, 1)`, `Sum(A, 2)`, `Prod(A, 1)`, `Cumsum(A)`, `Cumprod(A)`; `"omitnan"` als letzter Parameter. Für Vektoren wie bisher `Sum(v)` |
| `max(A,[],1)`, `max(A,[],2)`, `max(A,B)`, `min(…)` | `Max(A, [], 1)`, `Max(A, [], 2)`, `Max(A, B)` (elementweise, auch mit Zahl), ebenso `Min`; NaN wird übergangen |
| `norm(A)`, `norm(A,1)`, `norm(A,Inf)`, `norm(A,"fro")`, `cond(A)`, `cond(A,1)` | `Norm(A)` (Matrix: 2-Norm), `Norm(A, 1)`, `Norm(A, double.PositiveInfinity)`, `Norm(A, "fro")`, `Cond(A)`, `Cond(A, 1)` |
| `[U,S,V] = svd(A)`, `s = svd(A)`, `[Q,R] = qr(A)`, `chol(A)` | `var (U, S, V) = Svd(A);`, `SingularValues(A)`, `var (Q, R) = Qr(A);`, `Chol(A)` |
| `[L,U,P] = lu(A)` | `var (L, U, P) = Lu(A);` (P·A = L·U) |
| `pinv(A)`, `null(A)`, `null(A,tol)`, `orth(A)` | `Pinv(A)`, `Null(A)`, `Null(A, tol)`, `Orth(A)`, `Orth(A, tol)` |
| `magic(n)`, `hilb(n)`, `pascal(n)`, `eps(x)` | `Magic(n)`, `Hilb(n)`, `Pascal(n)`, `Eps(x)` |
| `[A B; C D]` | `Matrix.Block(new[,] { { A, B }, { C, D } })` |
| `A(i,j)` (1-basiert) | `A[i, j]` (0-basiert) |

Funktionen gehen auch klein geschrieben: `inv(A)`, `sin(x)`, `pi`. Hat eine Variable denselben Namen, gilt die Variable.

Gerechnet wird mit [Math.NET Numerics](https://numerics.mathdotnet.com). Alles daraus ist in Skripten verfügbar, zum Beispiel `A.ToMathNet().ConditionNumber()` oder `MathNet.Numerics.SpecialFunctions.Gamma(3)`.

### Beispiele

```csharp test
Matrix A = [[4, 1], [2, 3]];
Matrix b = [[1], [2]];
Print(Eig(A));
Print(Det(A));
Print(Solve(A, b));
```

```text
[2  5]
10
  0.1
  0.6
```

```csharp test
Matrix A = [[0, 1], [0, 0]];
Matrix B = [[0], [1]];
var (K, S, P) = Lqr(A, B, Eye(2), Eye(1));
Print(K);
```

```text
[1 1.7321]
```

## Polynome und Vektoren

| MATLAB | MatPerfekt |
|---|---|
| `roots(p)`, `poly(r)`, `poly(A)` | `Roots(p)`, `PolyFromRoots(r)`, `CharPoly(A)` |
| `polyval(p,x)`, `polyfit(x,y,n)`, `conv(p,q)` | `Polyval(p, x)`, `Polyfit(x, y, n)`, `Conv(p, q)` |
| `linspace`, `logspace`, `a:h:b` | `Linspace(a, b, n)`, `Logspace(a, b, n)`, `Arange(a, b, h)` |
| `interp1(x,y,xq)`, `interp1(x,y,xq,"pchip")`, `…,"linear","extrap")`, `…,"pchip",27)` | `Interp1(x, y, xq)`, `Interp1(x, y, xq, "pchip")`, `Interp1(x, y, xq, "linear", "extrap")`, `Interp1(x, y, xq, "pchip", 27)`; auch `"nearest"`, `"previous"`, `"next"`. Ein Wert: `Interp(t, y, x)` |
| `trapz(y)`, `trapz(x,y)`, `trapz(x,Y,2)` | `Trapz(y)`, `Trapz(x, y)`, `Trapz(x, Y, 2)` |
| `cumtrapz(y)`, `cumtrapz(x,y)` | `Cumtrapz(y)`, `Cumtrapz(x, y)` (erster Wert 0) |
| `diff(x)`, `diff(x,2)`, `diff(A,1,2)`, `gradient(y,h)`, `gradient(y,x)` | `Diff(x)`, `Diff(x, 2)`, `Diff(A, 1, 2)`, `Gradient(y, h)`, `Gradient(y, x)` (innen zentrale, am Rand einseitige Differenzen) |
| `spline(x,y,xq)`, `interp1(x,y,xq,"spline")` | `Spline(x, y, xq)`: kubischer Spline mit not-a-knot-Rand, mit zwei Werten mehr in y eingespannt (erster und letzter sind die Randsteigungen); `Interp1(x, y, xq, "spline")` |
| `fzero(f,x0)`, `fzero(f,[a b])` | `Fzero(x => Cos(x) - x, 1)`, `Fzero(f, [a, b])`: Brent-Dekker, mit Startwert sucht es erst ein Intervall mit Vorzeichenwechsel |
| `fminbnd(f,a,b)` | `Fminbnd(f, a, b)` (goldener Schnitt mit Parabeln nach Brent, `tolX:` Vorgabe 1e-4) |
| `fminsearch(f,x0)`, `optimset("TolX",…,"TolFun",…)` | `Fminsearch(x => …, [x1, x2])` bzw. mit einer Variablen `Fminsearch(x => …, x0)`; `tolX:`, `tolFun:` (Vorgabe 1e-4), `maxIter:`, `maxFunEvals:` (200·n). Nelder-Mead mit denselben Schritten wie MATLAB |
| `integral(f,a,b)`, `integral(f,0,Inf)` | `Integral(f, a, b)`, Grenzen auch `double.PositiveInfinity`/`NegativeInfinity`; `absTol:`, `relTol:` (1e-10, 1e-6). Adaptives Gauß-Kronrod 7-15 |
| `mean`, `median`, `std`, `var` | `Mean(x)`, `Median(x)`, `Std(x)`, `Var(x)`; Matrix spaltenweise: `Std(A)`, `Std(A, 0, 2)` je Zeile, `Var(A, 1)` geteilt durch n, `Std(A, [1, 1, 0.5])` gewichtet, `Std(A, "omitnan")` ohne NaN |
| `rand`, `randn`, `randi`, `rng(seed)` | `Rand()`, `Rand(n)`, `Rand(m, n)`, `Randn(…)` (normalverteilt), `Randi(max, n)`, `Randi(min, max, n)`, `Rng(42)` für eine feste Folge, `Rng("shuffle")`. Die Zahlenfolge ist eine andere als in MATLAB |
| `[N,edges] = histcounts(x)`, `histcounts(x,nbins)`, `histcounts(x,edges)`, `…,'BinWidth',w`, `…,'Normalization','pdf'` | `var (n, edges) = Histcounts(x)`, `Histcounts(x, 20)`, `Histcounts(x, [0, 1, 2, 5])`, `HistcountsWidth(x, 0.5)`, `Histcounts(x, 20, "pdf")`. Klassen wie MATLAB (Breite nach Scott auf 1, 2, 3, 5 · 10^k gerundet, ganze Zahlen je eine Klasse); Normierung `count`, `probability`, `percentage`, `countdensity`, `pdf`, `cumcount`, `cdf` |
| `histogram(x)`, `histogram(x,nbins)` | `Histogram(x)`, `Histogram(x, 20, "Name", normalization: "pdf")`, `Histogram(x, edges)`: Balken von Kante zu Kante im aktuellen Diagramm, gibt die Zählung zurück |
| `cov(x)`, `cov(x,y)`, `cov(A)`, `corrcoef(x,y)`, `corrcoef(A)` | `Cov(x)`, `Cov(x, y)` (2×2), `Cov(A)` (Spalten sind Variablen), `Cov(x, y, 1)` geteilt durch n; `Corrcoef(x, y)`, `Corrcoef(A)` |
| `prctile(x,p)`, `quantile(x,p)`, `mode(x)` | `Prctile(x, [25, 50, 75])`, `Quantile(x, 0.9)` (Regel wie MATLAB: Stützstellen bei (i − 0,5)/n), `Mode(x)` (bei Gleichstand der kleinste) |
| `fft(x)`, `fft(x,n)`, `ifft(X)`, `abs(fft(x))`, `angle(X)` | `Fft(x)`, `Fft(x, n)`, `Ifft(X)`, `Abs(Fft(x))`, `Angle(X)` |
| `y = filter(b,a,x)`, `[y,zf] = filter(b,a,x,zi)` | `Filter(b, a, x)`, `Filter(b, a, x, zi, out var zf)` (Direktform II transponiert wie MATLAB, b und a in Potenzen von z⁻¹) |
| `[r,lags] = xcorr(x,y,maxlag,scale)` | `var r = Xcorr(x, y, maxlag, "coeff");` mit `r.R`, `r.Lags`; ohne y Autokorrelation; scale `"none"`, `"biased"`, `"unbiased"`, `"normalized"`/`"coeff"` |
| `[pxx,f] = pwelch(x,window,noverlap,nfft,fs)`, `hamming(n)`, `hann(n)` | `var p = Pwelch(x, fs: 1000);` mit `p.Pxx`, `p.F`; Vorgaben wie MATLAB (Hamming, 8 Segmente mit 50 % Überlappung, nfft ≥ 256), `windowLength:` oder `window:`, einseitig; `Hamming(n)`, `Hann(n)` |
| `[t,y] = ode45(@(t,y) [y(2); -y(1)], [0 10], [1; 0])` | `var (t, y) = Ode45((t, y) => [y[1], -y[0]], [0, 10], [1, 0]);` Wie MATLAB vier Ausgabepunkte je Schritt (`refine: 4`, stetige Erweiterung), `refine: 1` nur die Schritte; mit mehr als zwei Zeiten in tspan (`Linspace(0, 10, 101)`) Ergebnisse genau zu diesen Zeiten. Toleranzen: `relTol`, `absTol` (Vorgabe 1e-3, 1e-6) |
| `ode23`, `ode23s`, `ode15s` | `Ode23(f, tspan, y0)` (Bogacki-Shampine 3(2)), für steife Systeme `Ode23s` (Rosenbrock 2(3), Jacobi-Matrix je Schritt) und `Ode15s` (NDF Ordnung 1–5, Ordnung und Schritt veränderlich, `maxOrder:`); gleiche Parameter wie `Ode45`, `refine` Vorgabe 1 wie MATLAB. Jacobi-Matrizen per Vorwärtsdifferenzen |
| `plot(t, y(:,1))` | `Plot(t, y.GetColumn(0))` |

### Beispiele

```csharp test
// Polvorgabe mit zwei Eingängen: Pole von A − B·K liegen auf den Vorgaben
Matrix A = [[0, 1, 0], [0, 0, 1], [-6, -11, -6]];
Matrix B = [[0, 0], [1, 0], [0, 1]];
var K = Place(A, B, new[] { new Complex(-2, 1), new Complex(-2, -1), -5 });
Print(Eig(A - B * K));
```

```text
[-5  -2 - 1i  -2 + 1i]
```

```csharp test
// Kalman-Beobachter für ẋ = −x + w, y = x + v mit Q = R = 1: L = √2 − 1
Matrix one = [[1]];
var (L, P, E) = Lqe([[-1]], one, one, one, one);
Print($"L = {Num(L[0, 0])}, Pol {Num(E[0])}");
Print(Gram(Tf(new[] { 1.0 }, new[] { 1.0, 1 })));
```

```text
L = 0.41421, Pol -1.4142
[0.5]
```

```csharp test
Print(Roots([1.0, -3, 2]));
Print(Polyval([1.0, -3, 2], 4));
Print(Conv([1.0, 1], [1.0, 2]));
```

```text
[1  2]
6
[1 3 2]
```

```csharp test
// Messdaten glätten und auswerten: Tiefpass 1. Ordnung, Verzögerung per Kreuzkorrelation, Spektrum
Print(Filter([1], [1, -0.2], [2, 1, 6, 2, 4, 3]));
var r = Xcorr([1, 2, 3]);
Print(r.R);
Print(r.Lags);
double fs = 1000;
var x = Linspace(0, 3.999, 4000).Select(t => 2 * Sin(2 * PI * 100 * t)).ToArray();
var p = Pwelch(x, fs: fs);
Print($"Spitze bei {Num(Math.Round(p.F[Array.IndexOf(p.Pxx, p.Pxx.Max())]))} Hz, Leistung {Num(Math.Round(p.Pxx.Sum() * (p.F[1] - p.F[0]), 2))}");
```

```text
[2 1.4 6.28 3.256 4.6512 3.9302]
[3 8 14 8 3]
[-2 -1 0 1 2]
Spitze bei 100 Hz, Leistung 2
```

```csharp test
// Nullstelle, Minimum, Integral und Spline
Print(Fzero(x => Cos(x) - x, 1));
Print(Fminbnd(x => x * x * x - 2 * x, 0, 2));        // √(2/3)
Print(Integral(x => Exp(-x * x), double.NegativeInfinity, double.PositiveInfinity));
Print(Spline([0, 1, 2, 3], [0, 1, 8, 27], [1.5, 4]));  // x³ exakt
Print(Diff([1, 4, 9, 16]));
Print(Cumtrapz([0, 1, 2], [0, 2, 4]));
```

```text
0.73909
0.8165
1.7725
[3.375 64]
[3 5 7]
[0 1 4]
```

```csharp test
// Parameteroptimierung: PI-Regler für 1/(s+1)³ nach dem Gütekriterium ISE (Integral der quadrierten Regelabweichung)
var G = Tf([1], [1, 3, 3, 1]);
var t = Linspace(0, 30, 601);
double Ise(double[] p)
{
    if (p[0] <= 0 || p[1] <= 0) return 1e6;              // nur positive Kp, Ki zulassen
    var T = Feedback(Tf([p[0], p[1]], [1, 0]) * G, 1);
    var e = StepResponse(T, t).Y.Select(y => (1 - y) * (1 - y)).ToArray();
    return Trapz(t, e);
}
var k = Fminsearch(Ise, [1, 0.5]);
Print($"Kp = {Num(k[0])}, Ki = {Num(k[1])}, ISE = {Num(Ise(k))}");
```

```text
Kp = 2.7504, Ki = 0.49982, ISE = 1.3333
```

```csharp test
// Batch-Betrieb am Modell (wie in BORIS): Kp und Ki des PID-Blocks nach ITAE = ∫ t·|w − y| dt einstellen, jeder Aufruf ein Sim
double Itae(double[] p)
{
    if (p[0] <= 0 || p[1] <= 0) return 1e6;
    var r = Sim("pid-regelkreis", ("Regler.Kp", p[0]), ("Regler.Ki", p[1]));
    var e = r.T.Select((t, i) => t * Abs(r["Scope"][0][i] - r["Scope"][1][i])).ToArray();
    return Trapz(r.T, e);
}
var k = Fminsearch(Itae, [2, 1]);
Print($"Kp = {k[0]:F2}, Ki = {k[1]:F2}: ITAE {Itae([2, 1]):F3} → {Itae(k):F3}");
```

```text
Kp = 1.02, Ki = 1.70: ITAE 3.177 → 0.847
```

```csharp test
// Histogramm normalverteilter Messwerte mit Dichte darüber, Kennwerte der Stichprobe
Rng(1);
var x = Randn(2000).Map(v => 5 + 0.2 * v);
var h = Histogram(x, 30, "Messung", normalization: "pdf");
var u = Linspace(4.2, 5.8, 161);
Plot(u, u.Map(v => Exp(-Math.Pow((v - 5) / 0.2, 2) / 2) / (0.2 * Sqrt(2 * PI))), "Normalverteilung");
Print($"{h.N.Length} Klassen, Breite {Num(h.BinWidth[0])}");
// feste Daten: Klassen und Kennwerte wie in MATLAB
var (n, edges) = Histcounts([1, 2, 2, 3, 3, 3, 4, 9]);
Print(n); Print(edges);
Print(Prctile([1, 2, 3, 4], [25, 50, 75]));
Print(Corrcoef([1, 2, 3, 4], [2, 4, 5, 9])[0, 1]);
```

```text
30 Klassen, Breite 0.046
[1 2 3 1 0 0 0 0 1]
[0.5 1.5 2.5 3.5 4.5 5.5 6.5 7.5 8.5 9.5]
[1.5 2.5 3.5]
0.96476
```

```csharp test
// Harmonischer Oszillator: y'' = −y, nach π wieder bei −1
var (t, y) = Ode45((t, y) => [y[1], -y[0]], [0, Math.PI], [1, 0]);
Print(Num(Math.Round(y[y.Rows - 1, 0], 3)));
```

```text
-1
```

## Systeme (Control System Toolbox)

| MATLAB | MatPerfekt |
|---|---|
| `s = tf('s'); G = 4/(s^2+2*s+10)` | `var s = Tf("s"); var G = 4 / (s*s + 2*s + 10);` |
| `tf(num,den)`, `tf(num,den,Ts)`, `zpk(z,p,k)`, `ss(A,B,C,D)` | `Tf(num, den)`, `Tf(num, den, Ts)`, `Zpk(z, p, k)`, `Ss(A, B, C, D)` |
| `tf(sys)`, `ss(sys)`, `minreal(G)` | `Tf(sys)`, `Ss(sys)`, `Minreal(G)` (Zustandsmodell: entfernt nicht steuerbare und nicht beobachtbare Zustände, bleibt `Ss`) |
| `ss2ss(sys,T)`, `canon(sys,'modal')`, `canon(sys,'companion')` | `Ss2ss(sys, T)` (z = T·x), `Canon(sys, "modal")` (komplexe Pole als Block [σ ω; −ω σ]), `Canon(sys, "companion")`; Transformation mit `Canon(sys, "modal", out var T)` |
| `[sysb,g] = balreal(sys)`, `hsvd(sys)`, `balred(sys,r)` | `var b = Balreal(sys);` mit `b.Sys`, `b.G` (Hankel-Singulärwerte), `b.T`, `b.Ti`; `Hsvd(sys)`, `Balred(sys, r)` (wie MATLAB mit gleicher statischer Verstärkung, `Balred(sys, r, "truncate")` schneidet ab) |
| `initial(sys,x0)` | `Initial(sys, x0)` zeichnet die Antwort auf den Anfangszustand, `InitialResponse(sys, x0, tFinal)` rechnet nur |
| `series`, `parallel`, `feedback(G,H)` | `Series(a, b)` bzw. `a * b`, `Parallel(a, b)` bzw. `a + b`, `Feedback(G, H)` |
| `append(G1,G2)`, `series`/`parallel`/`feedback` mit `ss` | `Append(G1, G2)` (Ein- und Ausgänge hintereinander); mit `Ss`-Argumenten bleiben `Series(a, b)`, `Parallel(a, b)`, `Feedback(g, h, sign)` Zustandsmodelle und dürfen mehrere Ein- und Ausgänge haben |
| `G.InputName = 'u'; G.OutputName = 'y'`, `sumblk('e = r - y')`, `connect(C,G,S,'r','y')` | `Named(G, "u", "y")`, `Sumblk("e = r - y")` (mit Breite: `Sumblk("e = r - y", 2)` für e(1), e(2)), `Connect([C, G, S], "r", "y")` oder mit mehreren Signalen `Connect([…], ["r"], ["y", "u"])`; ein Eingang hängt am Ausgang gleichen Namens |
| `G = [G11 G12; G21 G22]`, `ss(G)`, `G(i,j)`, `tf(sys)`, `dcgain(sys)` | `Ss(new Lti[,] { { G11, G12 }, { G21, G22 } })` (minimal realisiert), `sys[i, j]` (ab 0), `TfMatrix(sys)`, `DcGainMatrix(sys)`; `Step` und `Impulse` zeichnen für jeden Kanal ein Diagramm |
| `pole`, `zero`, `dcgain`, `damp`, `isstable` | `Pole(G)`, `Zero(G)`, `DcGain(G)`, `Damp(G)`, `IsStable(G)` |
| `G.InputDelay = 2`, `exp(-2*s)*G`, `pade(G,n)` | `G * Exp(-2 * s)` (Totzeit, in Reihe addiert), `G.InputDelay`, `Pade(G, n)`; Bode, Margin, Step, Lsim rechnen die Totzeit exakt, `Feedback` braucht `Pade` |
| `pidstd(Kp,Ti,Td,N)` | `Pidstd(kp, ti, td, n)`: K<sub>P</sub>·(1 + 1/(T<sub>I</sub>s) + T<sub>D</sub>s/(T<sub>D</sub>/N·s + 1)), ohne ti kein I-Anteil |
| `C = pidtune(G,type,wc)`, `[C,info] = pidtune(…)` | `var r = Pidtune(G, "PI");` mit Typ `"P"`, `"I"`, `"PI"`, `"PD"`, `"PID"`, `"PIDF"` (D-Anteil mit Filter), `wc:` Durchtrittsfrequenz in rad/s (0: automatisch, dann das wc mit dem größten Ki, höchstens etwa bis zur Bandbreite der Strecke), `phaseMargin:` (Vorgabe 60°). Ergebnis: `r.Kp`, `r.Ki`, `r.Kd`, `r.Tf`, Normalform `r.Ti`, `r.Td`, `r.C` als `Tf`, `r.CrossoverFrequency`, `r.PhaseMargin`, `r.Stable`. Bei PID/PIDF gilt T<sub>I</sub> = 4·T<sub>D</sub>, bei PIDF T<sub>f</sub> = T<sub>D</sub>/10. `Sim("modell", r.For("Regler"))` setzt die Werte in einen PID-Block
| `pidTuner(G,type)` | `PidTuner(G, "PIDF")` neben dem Skript: Reglertyp, Durchtrittsfrequenz ω<sub>D</sub> und Phasenreserve einstellen, Führungs- und Störsprung rechnen sofort nach (gestrichelt der Startentwurf), Kennwerte darunter. `PidTuner(G, "PI", "Regler")` oder `PidTuner("Regler")` (Strecke aus dem offenen Modell per `Linearize`) mit Taster „In Block Regler übernehmen“, der die Werte in den PID-Block schreibt (Rückgängig geht) |
| `c2d(G,Ts,'zoh')`, `c2d(G,Ts,'tustin')`, `'foh'`, `'matched'`, `c2d(G,Ts,opt)` mit PrewarpFrequency | `C2d(G, Ts)`, `C2d(G, Ts, "tustin")`, `"foh"` (Rampen-Halteglied), `"matched"` (Pole und Nullstellen nach z = e^(sT)), `C2d(G, Ts, "prewarp", ω)` (Tustin, bei ω exakt) |
| `d2c(Gd)`, `d2d(Gd,Ts2)` | `D2c(Gd)`, `D2c(Gd, "tustin")`, `D2d(Gd, Ts2)` (neue Abtastzeit, `"zoh"` oder `"tustin"`) |
| `ctrb`, `obsv`, `acker` | `Ctrb(A, B)`, `Obsv(A, C)`, `Acker(A, B, pole)` |
| `K = place(A,B,p)` | `Place(A, B, pole)` (reell als `double[]` oder komplex als `Complex[]`): auch mit mehreren Eingängen, dann robust nach Kautsky/Nichols/Van Dooren (Eigenvektoren möglichst senkrecht); ein Pol höchstens so oft, wie B Spalten hat |
| `[L,P,E] = lqe(A,G,C,Q,R,N)`, `[M,P,Z,E] = dlqe(A,G,C,Q,R)` | `var (L, P, E) = Lqe(A, G, C, Q, R);` (Kalman-Beobachter, stetig), `var (M, P, Z, E) = Dlqe(A, G, C, Q, R);` (zeitdiskret, Korrektur mit M) |
| `gram(sys,'c')`, `gram(sys,'o')` | `Gram(sys)`, `Gram(sys, "o")` (stabile Systeme, stetig und zeitdiskret) |
| `lyap(A,Q)`, `lyap(A,B,C)`, `dlyap(A,Q)`, `dlyap(A,B,C)` | `Lyap(A, Q)` (A·X + X·A' + Q = 0), `Lyap(A, B, C)`, `Dlyap(A, Q)` (A·X·A' − X + Q = 0), `Dlyap(A, B, C)` |
| `[X,K,L] = icare(A,B,Q,R,S)`, `idare(…)` | `var (X, K, L) = Care(A, B, Q, R, S);`, `Dare(…)`; R und S dürfen fehlen. Dare braucht ein reguläres R |
| `[K,S,P] = lqr(A,B,Q,R,N)`, `lqr(sys,Q,R)`, `dlqr(A,B,Q,R,N)` | `var (K, S, P) = Lqr(A, B, Q, R);`, `Lqr(sys, Q, R)` (zeitdiskretes `sys` rechnet wie `dlqr`), `Dlqr(A, B, Q, R)` |
| `norm(sys)`, `norm(sys,Inf)`, `[ninf,fpeak] = hinfnorm(sys)`, `getPeakGain` | `Norm(G)` (H2-Norm, ∞ bei Durchgriff oder instabil), `Norm(G, "inf")` bzw. `Norm(G, double.PositiveInfinity)` (Spitzenwert des Frequenzgangs, bei mehreren Kanälen des größten Singulärwerts; instabil wie MATLAB die L∞-Norm), `var h = Hinfnorm(G);` mit `h.Gamma` und `h.Fpeak` (∞ bei instabilem G), `PeakGain(G)`. Rechnet exakt (Bruinsma–Steinbuch), MATLABs `norm(sys,Inf)` ohne Toleranz nur auf 1 % |
| `loopsens(P,C)` (Robust Control Toolbox) | `var l = Loopsens(P, C);` mit `l.So`, `l.To`, `l.Lo`, `l.Si`, `l.Ti`, `l.Li`, `l.PSi`, `l.CSo`, `l.Stable`, `l.Poles` und den Robustheitsmaßen `l.Ms` = ‖S‖∞, `l.Mt` = ‖T‖∞ (1/Ms ist der kleinste Abstand der Ortskurve von −1) |
| `k = ureal('k',2,'PlusMinus',0.5)`, `'Range'`, `'Percentage'`, `usample` | `var k = Ureal("k", 2, 0.5);`, `Ureal("k", 2, [1.5, 3])`, `UrealPercent("k", 2, 20)`; `k.Samples(5)` (gleichmäßig, Ränder eingeschlossen), `k.Random(n, seed)`; `Usample(k, 5, v => Tf([v], [1, 1]))` gibt eine Systemfamilie für `Bode`, `Step`, `Nyquist` (Namen „k = …“ für die Legende) |
| `fis = mamfis; addInput; addMF; addRule; evalfis(fis,x)`, `plotmf`, `gensurf` (Fuzzy Logic Toolbox, Mamdani) | `var fis = Mamfis("pd").AddInput("e", -1, 1).AddMF("e", "N", "trimf", -2, -1, 0)…AddRule("if e is N then u is NB");`, `fis.Eval(e, de)`, `fis.Plotmf("e")`, `fis.Gensurf()`, `Fis.Parse(text)`/`fis.ToText()` (dasselbe Format wie im Block „Fuzzy-Regler“), `Evalmf`, `Trimf`, `Defuzz`. Siehe `docs/fuzzy.md` |
| LTspice/PSpice: Netzliste rechnen (`.op`, `.dc`, `.ac`, `.tran`, `.step`, `.meas`) | `var r = Spice("rc.cir");` oder `Spice(netzlisteAlsText)`, `r.Tran["out"]`, `r.Ac.ComplexOf("out")`, `r.Meas["t63"]`, `Plot(r)`, `Plot(r.Tran, "out")`. Siehe `docs/schaltung.md` |
| `db = canDatabase("f.dbc")`, `pack`/`unpack`, `canSignalTimetable` (Vehicle Network Toolbox) | `var db = Dbc.Load("f");` oder `Dbc.Parse(text)`, `db.Encode("Motor", new { Drehzahl = 1000 })` → `CanFrame`, `db.Decode(frame)`, `db.Describe(frame)`, `db.Signals(CanLog.Load("fahrt.log"))` (candump-Format) → Zeitreihe je „Botschaft.Signal“. Siehe `docs/can.md` |
| `mpc(plant,Ts,p,m)`, `mpcmove`, `sim(mpcobj,N,r)`, MPC Designer, `quadprog` (Model Predictive Control Toolbox, Optimization Toolbox) | `var mpc = new Mpc(G, Ts, p, m);` mit Gewichten und Grenzen (`UMin`, `UMax`, `DuMin`, `DuMax`, `YMin`, `YMax`), `mpc.Move(ym, r)`, `mpc.Sim(tEnd, r)`, `MpcDesigner(G)`; `Quadprog(H, f, A, b, Aeq, beq, lb, ub)`. Siehe `docs/mpc.md` |
| `kalman`, `estim`, `lqg`, `extendedKalmanFilter`, `unscentedKalmanFilter`, `complementaryFilter`, `imufilter` | `Kalman(sys, Qn, Rn)`, `Estim(sys, L)`, `Lqg(sys, QXU, QWV)`, Filterobjekte `KalmanFilter`, `ExtendedKalmanFilter`, `UnscentedKalmanFilter` (`Predict`, `Correct`), `ComplementaryFilter`, `ImuFilter`, `Quaternion`. Siehe `docs/zustandsschaetzung.md` |

### Beispiele

```csharp test
// Van der Pol: 60 Schritte, wie MATLAB vier Ausgabepunkte je Schritt; refine: 1 gibt nur die Schritte
Func<double, double[], double[]> vdp = (t, y) => [y[1], (1 - y[0] * y[0]) * y[1] - y[0]];
Print(Ode45(vdp, [0, 20], [2, 0]).T.Length);
Print(Ode45(vdp, [0, 20], [2, 0], refine: 1).T.Length);
Print(Ode45(vdp, Linspace(0, 20, 5), [2, 0]).T);
```

```text
237
60
[0 5 10 15 20]
```

```csharp test
// Steif: Robertson-Reaktion (MATLAB-Doku zu ode15s). Ode15s braucht wenige Schritte, Ode45 sehr viele
Func<double, double[], double[]> rob = (t, y) =>
    [-0.04 * y[0] + 1e4 * y[1] * y[2], 0.04 * y[0] - 1e4 * y[1] * y[2] - 3e7 * y[1] * y[1], 3e7 * y[1] * y[1]];
var (t, y) = Ode15s(rob, [0, 40], [1, 0, 0], 1e-6, 1e-12);
Print($"y(40) = {Num(Math.Round(y[y.Rows - 1, 0], 5))}, {Num(Math.Round(y[y.Rows - 1, 2], 5))}");
var (t45, _) = Ode45(rob, [0, 40], [1, 0, 0], 1e-6, 1e-12, refine: 1);
Print(t.Length < 500 && t45.Length > 10 * t.Length);
```

```text
y(40) = 0.71583, 0.28416
True
```

```csharp test
var s = Tf("s");
var G = 4 / (s * s + 2 * s + 10);
Print(Pole(G));
Print(DcGain(G));
```

```text
[-1 - 3i  -1 + 3i]
0.4
```

```csharp test
// Zustandsraum-Werkzeuge: Modalform, Hankel-Singulärwerte, Reduktion, minimale Realisierung, foh
var s = Tf("s");
var G = (s + 3) / ((s + 1) * (s + 2) * (s + 4));
Print(Canon(Ss(G), "modal").A);
Print(Hsvd(G));
var r = Balred(G, 2);
Print($"Ordnung {r.Order}, DcGain {Num(DcGain(r))} wie G (abgeschnitten: {Num(DcGain(Balred(G, 2, "truncate")))})");
var nichtMinimal = Ss(Matrix.Diag(-1, -2), Matrix.Column(1, 0), Matrix.Row(1, 1), Matrix.Zeros(1, 1));
Print(Minreal(nichtMinimal).Order);
Print(C2d(1 / (s * s + 2 * s + 1), 0.1, "foh"));
```

```text
  -4   0   0
   0  -2   0
   0   0  -1
[0.21884 0.030765 0.00057304]
Ordnung 2, DcGain 0.375 wie G (abgeschnitten: 0.37615)
1
  0.0015858 z^2 + 0.0060353 z + 0.0014349
  ---------------------------------------
         z^2 - 1.8097 z + 0.81873

  Ts = 0.1
```

```csharp test
// Regelkreis über Namen verschalten (wie connect): Führungs- und Stellgrößenverhalten aus einem Modell
var s = Tf("s");
var C = Named((2 * s + 1) / s, "e", "u");
var G = Named((s + 1) / (s * s + 2 * s + 5), "u", "y");
var T = Connect([C, G, Sumblk("e = r - y")], ["r"], ["y", "u"]);
Print($"{T.Ny} Ausgänge, {T.Nu} Eingang, Ordnung {T.Order}");
Print(TfMatrix(T)[0, 0]);
Print(DcGainMatrix(T));
// Mehrgrößenstrecke aus einer Matrix von Übertragungsfunktionen
var P = Ss(new Lti[,] { { 2 / (s + 3), (s + 1) / (s * s + 2 * s + 5) }, { 1 / (0.1 * s + 1), (Tf)0.5 } });
Print(DcGainMatrix(P));
```

```text
2 Ausgänge, 1 Eingang, Ordnung 3
     2 s^2 + 3 s + 1
  ---------------------
  s^3 + 4 s^2 + 8 s + 1
  1
  5
  0.66667      0.2
        1      0.5
```

```csharp test
var G = Tf(new[] { 1.0 }, new[] { 1.0, 1 });
Print(Feedback(10 * G, 1));
```

```text
    10
  ------
  s + 11
```

```csharp test
// PI-Regler für drei gleiche PT1 (T = 1 s)
var G = Tf(new[] { 1.0 }, new[] { 1.0, 3, 3, 1 });
var r = Pidtune(G, "PI");
Print($"{r.Type}: Kp = {Num(r.Kp)}, Ki = {Num(r.Ki)}, Phasenreserve {Num(r.PhaseMargin)}°, ωD = {Num(r.CrossoverFrequency)} rad/s");
```

```text
PI: Kp = 1.1538, Ki = 0.45417, Phasenreserve 60°, ωD = 0.52549 rad/s
```

```csharp test
// Regler in Parallelform erkennen: (2s² + 3s + 1)/s = 3 + 1/s + 2s
var s = Tf("s");
var c = PidOf((2 * s * s + 3 * s + 1) / s);
Print($"{c.Type}: Kp = {Num(c.Kp)}, Ki = {Num(c.Ki)}, Kd = {Num(c.Kd)}");
```

```text
PID: Kp = 3, Ki = 1, Kd = 2
```

```csharp test
// Robustheit: Resonanzspitze, Empfindlichkeiten und eine unsichere Streckenverstärkung
var G = Tf([1.0], [1, 0.2, 1]);
var h = Hinfnorm(G);
Print($"H∞ = {Num(h.Gamma)} bei ω = {Num(h.Fpeak)} rad/s, H2 = {Num(Norm(G))}");
var P = Tf([1.0], [1, 2, 1]); var C = Tf([2.0, 1], [1, 0]);
var l = Loopsens(P, C);
Print($"{l}, kleinster Abstand von −1: {Num(1 / l.Ms)}");
var k = Ureal("k", 1, 0.5);
foreach (var v in k.Samples(3)) Print($"k = {Num(v)}: Ms = {Num(Loopsens(v * P, C).Ms)}");
```

```text
H∞ = 5.0252 bei ω = 0.98995 rad/s, H2 = 1.5811
Regelkreis stabil, Ms = 1.3884, Mt = 1, kleinster Abstand von −1: 0.72025
k = 0.5: Ms = 1.2135
k = 1: Ms = 1.3884
k = 1.5: Ms = 1.542
```

## Antworten und Diagramme

Funktionen ohne `Response` im Namen zeichnen in das aktuelle Diagramm und geben die Daten zurück; die `…Response`-Varianten rechnen nur.

| MATLAB | MatPerfekt |
|---|---|
| `step(G1,G2)`, `[y,t] = step(G)` | `Step(G1, G2)`, `var r = StepResponse(G); r.T, r.Y` |
| `impulse`, `lsim(G,u,t)`, `lsim(G,u,t,"zoh")` | `Impulse(G)`, `Lsim(G, u, t)` (glatte Eingänge linear verbunden wie MATLAB, Sprünge gehalten), `Lsim(G, u, t, "zoh")` |
| `stepinfo(G)` | `StepInfo(G)` (RiseTime, SettlingTime, Overshoot, Peak, PeakTime …) |
| Wendetangente (kein MATLAB-Befehl) | `var w = InflectionTangent(G);` oder `InflectionTangent(y, t, yEnd)`, verrauschte Messung mit Glättungsfenster: `InflectionTangent(y, t, window: 1)` (Steigung als Ausgleichsgerade über 1 s, wie das Werkzeug „Tangente“ im Diagramm): `w.TE` (Ersatztotzeit T<sub>E</sub>), `w.TB` (Ausgleichszeit T<sub>B</sub>), `w.Ratio`, Wendepunkt `w.Tw`, `w.Yw` |
| `bode(G)`, `[mag,phase,w] = bode(G)` | `Bode(G)`, `BodeResponse(G)` |
| `margin(G)`, `[Gm,Pm,Wcg,Wcp] = margin(G)` | `MarginPlot(G)`, `var m = Margin(G); m.Gm, m.Pm, m.Wcg, m.Wcp` |
| `allmargin(G)` | `var a = Allmargin(G);` alle Durchtritte: `a.GainMargin`, `a.GMFrequency`, `a.PhaseMargin`, `a.PMFrequency`, `a.DelayMargin` (in s, zeitdiskret in Abtastschritten; bei negativer Phasenreserve mit φ + 360°), `a.Stable` (geschlossener Kreis). Mit Totzeit nur bis zur oberen Grenze des Bode-Rasters, `Allmargin(G, maxFrequency: 300)` sucht weiter. `Margin` nimmt daraus die kleinsten Reserven |
| `bandwidth(G)`, `bandwidth(G,dbdrop)` | `Bandwidth(G)`, `Bandwidth(G, -6)`: erste Frequenz, bei der der Betrag 3 dB (bzw. dbdrop) unter den stationären Wert fällt; unendlich, wenn nie, NaN mit Integrator |
| `nichols(G)`, `sigma(G)` | `Nichols(G)` (Betrag in dB über der Phase, kritischer Punkt bei −180°/0 dB), `Sigma(G)` (Singulärwerte; bei einem Ein- und Ausgang der Betrag in dB) |
| `nyquist`, `pzmap`, `rlocus` | `Nyquist(G)`, `Pzmap(G)`, `Rlocus(G)` |
| `[r,k] = rlocus(G)`, `rlocfind` | `var rl = RlocusData(G)` mit `rl.K[i]` und `rl.Poles[i][ast]` (Äste stetig sortiert), `Rlocfind(G, re, im)` gibt K für einen Pol an der Stelle und die Pole dazu, `Breakaway(G)` die Verzweigungspunkte mit K |
| `controlSystemDesigner(G)`, `sisotool` | `SisoTool(G)`, `SisoTool(G, C, "Regler")` oder `SisoTool("Regler")` neben dem Skript: Wurzelortskurve mit ziehbarem Pol des Regelkreises (setzt K), Reglerpole und -nullstellen zum Hinzufügen und Ziehen (reell oder als Paar), Integrator, schraffierte Vorgaben für Überschwingen und Ausregelzeit, Bode mit Reserven, Sprungantwort. „In Block übernehmen“ als PID (`PidOf(C)` erkennt die Form) oder als Transfer Fcn (`m.Replace(id, "TransferFcn", …)`) |
| `linearSystemAnalyzer(G1,G2)`, `ltiview` | `LinearSystemAnalyzer(G1, G2)` neben dem Skript: bis zu vier Felder, Diagrammart je Feld umstellbar (`AnalyzerPlots`: Sprung, Impuls, Bode-Betrag, Bode-Phase, Nyquist, Nichols, Pol-Nullstellen), Systeme per Schalter ein- und ausblenden, Kennwerte (Anstiegszeit, Ausregelzeit, Überschwingen, Endwert, Reserven) darunter. Startfelder: `LinearSystemAnalyzer(["Sprungantwort", "Nyquist"], G1, G2)`. Nur Systeme mit einem Ein- und Ausgang (Kanal mit `sys[i, j]`). Beispiel `skripte/17-systemanalysator` |
| `figure`, `subplot(m,n,p)`, `plot`, `semilogx` | `Figure()`, `Subplot(m, n, p)`, `Plot(x, y, "Name")`, `Semilogx(x, y)` |
| `title`, `xlabel`, `ylabel`, `axis` | `Title`, `XLabel`, `YLabel`, `Axis(xmin, xmax, ymin, ymax)` |
| `title(…,'Interpreter','latex')`, `sgtitle` | Formelsatz wie MATLAB: `Title(@"Sprungantwort, \omega_0 = 2")` (Vorgabe `"tex"`: griechische Buchstaben, `\cdot`, `\infty`, `\leq`, `x^2`, `x_{max}`, `\bf`, `\it`, `\color{red}`; ohne Klammern gilt `^`/`_` für ein Zeichen), `YLabel(@"$\frac{y}{K}$", interpreter: "latex")` (Formeln in `$…$` mit zusätzlich `\frac`, `\sqrt`, `\sqrt[n]`, `\dot`, `\ddot`, `\hat`, `\bar`, `\vec`, `\tilde`, `\mathrm`, `\sin` …, Abständen `\,` `\;` `\quad`, verschachtelten Indizes), `interpreter: "none"` zeigt den Text genau so. Ebenso `XLabel`, `Text(x, y, txt, interpreter: …)`, `Legend("a", @"$\dot{x}$", "Interpreter", "latex")`, `Sgtitle(txt, interpreter)` über allen Teilbildern. Unbekannte Befehle bleiben sichtbar stehen. Scope-Fenster und Daten-Inspektor: Signalnamen mit TeX (`x_1`, `\omega`), dort gilt ein Index ohne Klammern fürs ganze Wort (`q_zu`). Bildschirm und SVG-Export setzen gleich |
| `axis tight`, `axis auto`, `axis equal`, `axis normal` | `Axis("tight")` (Grenzen genau an den Daten), `Axis("auto")`, `Axis("equal")` oder `AxisEqual()`, `Axis("normal")` |
| `stairs`, `plot(x,y,'x')` | `Plot(x, y, "Name", "stairs")`, `Plot(x, y, "Name", "x")` |
| `hold on`, `hold off` | `Hold()`, `Hold(false)` oder `Hold("off")`: der nächste Plot ersetzt die Linien (Beschriftungen bleiben). **Anders als in MATLAB** ergänzt `Plot` ohne `Hold` (wie hold on) |
| `legend('a','b')`, `legend off`, `legend('Location','northwest')` | `Legend("a", "b")` benennt die Linien der Reihe nach, `Legend("off")`, `Legend(true, "nw")` (Ecken ne, nw, se, sw) |
| `grid on`, `grid off` | `Grid()`, `Grid(false)`: ohne Gitter nur Rahmen und Teilstriche |
| `plot(x,y,'r--o')` (LineSpec) | `Plot(x, y, "Name", "r--o")`: Farbe `r g b c m y k w`, Linie `-` `--` `:` `-.`, Marker `o x + * s d ^ v .` in beliebiger Reihenfolge; nur Marker (`"o"`) zeichnet keine Linie |
| `theme(fig,"dark")`, Stylesheets (matplotlib `plt.style.use`) | `Plotstyle("bericht")` setzt einen Plot-Stil aus dem Projekt (`stile/bericht.mpstyle.json`, Ordner und Endung dürfen fehlen, wenn der Name eindeutig ist) für die aktuelle Figure; `Plotstyle("dunkel")` dunkler Standard, `Plotstyle("standard")` ohne Stil. Angaben im Skript (Farbe, Linienart, `Grid`, `Legend`) gehen vor. Format und Editor: [plot-style.md](plot-style.md); im Diagramm auch über den Knopf „Stil“ |
| `xlim`, `ylim` | `Xlim(0, 5)`, `Ylim(-1, double.NaN)` (NaN: automatisch) |
| `yyaxis left/right` | `Yyaxis("right")`: danach zeichnen `Plot`, `YLabel` und `Ylim` an der rechten Achse; `Yyaxis("left")` zurück |
| `errorbar(x,y,err)`, `errorbar(x,y,neg,pos)` | `Errorbar(x, y, err, "Name")`, `Errorbar(x, y, neg, pos)` |
| `bar(y)`, `bar(x,y)` | `Bar(y)`, `Bar(x, y, "Name")`; mehrere `Bar` stehen nebeneinander |
| `text(x,y,txt)` | `Text(x, y, "Text")` |
| `exportgraphics(gcf,'bild.svg')` | `Exportgraphics("bilder/bild.svg")` schreibt die aktuelle Figure als SVG in den Projektordner, mit `.pdf` als PDF-Vektorgrafik (z. B. für LaTeX); PNG und SVG (mit Zeichnungen) auch über die Knöpfe am Diagramm und im Scope-Fenster |
| `[X,Y] = meshgrid(x,y)`, `Z = X.*exp(-X.^2-Y.^2)`, `peaks(n)` | `var (X, Y) = Meshgrid(x, y);` (beide y.Length × x.Length), `var Z = Map2(X, Y, (x, y) => x * Exp(-x*x - y*y));`, `Peaks(49)`, `Peaks(X, Y)` |
| `surf(X,Y,Z)`, `mesh(X,Y,Z)`, `surf(Z)`, `plot3(x,y,z)` | `Surf(X, Y, Z)` (Vierecke nach z eingefärbt), `Mesh(X, Y, Z)` (nur Kanten), `Surf(Z)`, `Surf(x, y, Z)` mit Vektoren, `Plot3(x, y, z, "Name", style)`; gezeichnet in Parallelprojektion von hinten nach vorn (Maleralgorithmus, keine sich durchdringenden Flächen). Ziehen mit der Maus dreht wie `rotate3d` |
| `view(az,el)`, `view(2)`, `view(3)`, `zlabel`, `zlim` | `View(30, 45)`, `View(2)` (Draufsicht), `View(3)` (−37,5°, 30°, Vorgabe), `ZLabel("z")`, `Zlim(-1, 1)` |
| `colormap jet`, `colorbar` | `Colormap("jet")` (parula, jet, turbo, viridis, hot, cool, gray), `Colorbar()` |
| `contour(X,Y,Z)`, `contour(Z,n)`, `contour(X,Y,Z,levels)`, `C = contourc(x,y,Z,levels)` | `Contour(X, Y, Z)` (etwa zehn runde Höhen), `Contour(Z, n)` (n Höhen gleichmäßig zwischen Minimum und Maximum, wie MATLAB), `Contour(X, Y, Z, new[] { 0.5, 1.0 })`, Farben aus der Colormap; `Contourc(x, y, Z, levels)` rechnet nur. Ergebnis: Linienzüge mit `Level`, `X`, `Y` (geschlossen: letzter Punkt = erster) |

### Beispiele

```csharp test
// System-Analysator: zwei Systeme, Sprungantwort und Nyquist; die Felder lassen sich danach umstellen
var s = Tf("s");
var a = 1 / (s * s + 0.4 * s + 1); a.Name = "D = 0.2";
var b = 1 / (s + 1); b.Name = "PT1";
LinearSystemAnalyzer(["Sprungantwort", "Nyquist"], a, b);
Print(string.Join(", ", AnalyzerPlots));
```

```text
Sprungantwort, Impulsantwort, Bode-Betrag, Bode-Phase, Nyquist, Nichols, Pol-Nullstellen, —
```

```csharp test
// margin(tf(1,[1 2 1 0])) aus der MATLAB-Doku
var m = Margin(Tf(new[] { 1.0 }, new[] { 1.0, 2, 1, 0 }));
Print($"Gm = {Num(m.Gm)}, Pm = {Num(m.Pm)}°, Wcg = {Num(m.Wcg)}, Wcp = {Num(m.Wcp)}");
```

```text
Gm = 2, Pm = 21.386°, Wcg = 1, Wcp = 0.68233
```

```csharp test
// Wendetangente am PT3: Ersatztotzeit T_E und Ausgleichszeit T_B
var w = InflectionTangent(Tf(new[] { 1.0 }, new[] { 1.0, 3, 3, 1 }));
Print($"T_E = {Num(w.TE)} s, T_B = {Num(w.TB)} s");
```

```text
T_E = 0.80547 s, T_B = 3.6945 s
```

```csharp test
// Verrauschte Sprungantwort (PT2 mit T1 = T2 = 1 s, K = 2, ±3 % Rauschen): Wendetangente mit Glättungsfenster 1 s.
// Tabelle für PT2: T_E = 0,28 s, T_B = 2,72 s. Ohne Fenster bestimmt das Rauschen die Steigung.
var rnd = new Random(1);
var t = Linspace(0, 15, 1501);
var y = t.Select(x => 2 * (1 - (1 + x) * Math.Exp(-x)) + 0.06 * (2 * rnd.NextDouble() - 1)).ToArray();
Plot(t, y, "gemessen");
var w = InflectionTangent(y, t, window: 1);
Print($"geglättet: T_E = {Num(Math.Round(w.TE, 2))} s, T_B = {Num(Math.Round(w.TB, 2))} s");
var roh = InflectionTangent(y, t);
Print($"ohne Fenster: T_B = {Num(Math.Round(roh.TB, 2))} s");
```

```text
geglättet: T_E = 0.27 s, T_B = 2.78 s
ohne Fenster: T_B = 0.33 s
```

```csharp test
// 3D: Fläche, Blickrichtung, Farbskala; Höhenlinien eines Paraboloids sind Kreise mit Radius √h
var (X, Y) = Meshgrid(Linspace(-2, 2, 41));
var Z = Map2(X, Y, (x, y) => x * x + y * y);
Surf(X, Y, Z); View(30, 40); Colorbar(); ZLabel("x² + y²");
foreach (var l in Contourc(Linspace(-2, 2, 41), Linspace(-2, 2, 41), Z, [1.0, 4.0]))
    Print($"Höhe {Num(l.Level)}: {l.X.Length} Punkte, Radius {Num(Math.Sqrt(l.X[0] * l.X[0] + l.Y[0] * l.Y[0]))}");
Print(Num(Peaks(49)[24, 24]));
```

```text
Höhe 1: 77 Punkte, Radius 0.99889
Höhe 4: 157 Punkte, Radius 1.9996
0.98101
```

#### Zeichnen in Diagrammen: Geraden, Tangenten, Schnittpunkte

Über jedem Skript-Diagramm und im Scope-Fenster steht dieselbe Leiste:

- **Gerade**: von Punkt zu Punkt ziehen; mit Umschalt waagerecht oder senkrecht, nur klicken gibt eine Waagerechte. Die Gerade läuft über das ganze Diagramm, die zwei eckigen Griffe bleiben ziehbar.
- **Waagrechte** / **Senkrechte**: in das Diagramm klicken, die Linie liegt bei diesem y bzw. t; ziehen (an der Linie oder am Griff links bzw. oben) verschiebt sie, mit Umschalt rastet die Waagrechte auf dem Kurvenwert unter der Maus ein, die Senkrechte auf einem Abtastzeitpunkt. Der Wert steht an der Linie („y = 1,264“, „t = 5 s“), die Schnittpunkte mit den Kurven mit Koordinaten (Waagrechte bei 63 % des Endwerts → Zeitkonstante; Senkrechte → Kurvenwerte zu dieser Zeit); mit Geraden und Tangenten schneiden sie sich wie jede Gerade. **Wert per Tastatur:** Doppelklick auf die Beschriftung („y = …“, „t = …“) öffnet ein Eingabefeld; Enter übernimmt (Komma oder Punkt, „y =“ und Einheit dürfen stehen bleiben), Esc bricht ab, Strg+Z nimmt zurück (Test: `e2e-drawings`, `drawings.test.ts`). Bei eingeschränkten Achsen (Axis, XLim/YLim, Zoom, laufendes Zeitfenster im Scope) reichen Waagrechte, Senkrechte, Geraden und Tangenten immer von Rand zu Rand des sichtbaren Bereichs, auch im PNG/SVG-Export; Schnittpunkte stehen nur im Bild, wenn sie im sichtbaren Bereich liegen.
- **Tangente**: auf eine Kurve klicken. Der **runde Griff ist der Berührpunkt**: Er gleitet beim Ziehen auf der Kurve, die Tangente geht durch diesen Kurvenpunkt und hat dort die Steigung der Kurve (Ableitung). Die zwei **Leisten oben am blassen Band** sind die Ränder des **Ausgleichsfensters**: Die Steigung kommt aus einem lokalen Ausgleichspolynom 3. Grades (kleinste Quadrate) über die Werte im Band, abgeleitet genau im Berührpunkt. Anfangs ist das Band schmal (1 % des sichtbaren Bereichs, mindestens sechs Abtastwerte), so stimmt die Steigung auch an steilen Flanken; bei verrauschten Messungen zieht man es breiter, höchstens auf ein Zehntel des sichtbaren Bereichs. Steigung, Berührstelle und Fensterbreite stehen an der Tangente; beim Überfahren eines Griffs erklärt ein Tooltip, was er tut.
- **Wendepunkt**: legt die gewählte Tangente an die Stelle größter Steigung ihrer Kurve (Fensterbreite bleibt). Ohne gewählte Tangente legt er eine neue Wendetangente: bei nur einer Kurve sofort, bei mehreren Kurven bleibt der Knopf gedrückt, bis man die gewünschte Kurve anklickt.
- **Mehrere Kurven**: Eine neue Tangente liegt auf der Kurve, die dem Klick am nächsten ist. **Tab** (oder der Knopf **Kurve ⇄**) setzt die gewählte Tangente auf die nächste Kurve, Umschalt+Tab auf die vorige; Berührstelle und Fenster bleiben, danach gibt **Wendepunkt** den Wendepunkt dieser Kurve. Der runde Griff hat die Farbe seiner Kurve, die Beschriftung beginnt mit ihrem Namen („langsam: Steigung …“).
- **Schnittpunkte** aller Geraden und Tangenten (auch mit Hilfslinien aus dem Skript) stehen mit Koordinaten im Bild; auf einer Tangente zusätzlich der Abstand Δ zwischen ihren Schnittpunkten.
- **Abdocken** (Skript-Diagramm): eigenes Browserfenster, etwa für den zweiten Bildschirm, mit denselben Werkzeugen und Zeichnungen; es zeigt bei jedem Skriptlauf das neue Diagramm dieser Nummer. **Andocken** (oder Fenster schließen) bringt es zurück neben das Skript.
- **Dunkel** (Scope-Fenster): dunkle Darstellung wie in Simulink statt hell wie die übrige Oberfläche; gilt für alle Scope-Fenster und bleibt gemerkt. PNG und SVG sind immer hell (für Berichte).
- Jeder Knopf hat ein Symbol; der Tooltip nennt Name und Bedienung. Wird das Fenster schmal, zeigt die Leiste nur noch die Symbole.
- **Löschen** (Entf), **↶** (Strg+Z), Esc beendet das Werkzeug. **PNG** und **SVG** speichern das Bild mit den Zeichnungen, beim Scope hell auf weißem Grund.

Wendetangente von Hand (wie im Beispiel oben): Waagerechte durch Anfangs- und Endwert, **Wendepunkt**, Fenster mit den Leisten
verbreitern, bis die Tangente nicht mehr zittert. Der linke Schnittpunkt minus Sprungzeit ist T<sub>E</sub>, das Δ auf der Tangente ist T<sub>B</sub>.
Im Scope bleiben die Zeichnungen im Modell gespeichert, in Skript-Diagrammen bis zum nächsten Lauf mit gleichem Diagramm. Geprüft durch
`web/test/drawings.test.ts` (dasselbe PT2: T<sub>E</sub> und T<sub>B</sub> mit Fenster auf 5 % genau, ohne Fenster über 20 % daneben; steile Flanke
y = tanh((t − 4)/0,07): Steigung mit dem Anfangsfenster auf 1 % der Ableitung, Tangente durch den Kurvenpunkt).

```csharp test
// Wurzelortskurve von 1/(s(s+1)(s+2)): Verzweigungspunkt und Stabilitätsgrenze
var G = Tf(new[] { 1.0 }, new[] { 1.0, 3, 2, 0 });
Print(Breakaway(G)[0]);
Print(Num(Rlocfind(G, 0, Math.Sqrt(2)).K));
```

```text
s = -0.42265 bei K = 0.3849
6
```

```csharp test
// Ohne Phasendurchgang (Phase erreicht −180° erst bei ω → ∞) wie MATLAB: Gm = Inf bei Wcg = Inf
var m = Margin(Tf(new[] { 4.0 }, new[] { 1.0, 2, 10 }));
Print($"Gm = {Num(m.Gm)}, Wcg = {Num(m.Wcg)}, Pm = {Num(m.Pm)}°");
```

```text
Gm = Inf, Wcg = Inf, Pm = Inf°
```

```csharp test
// Bedingt stabiler Kreis: zwei Phasendurchgänge, die Verstärkung darf weder zu klein noch zu groß werden
var s = Tf("s");
var L = 100 * (s + 1) * (s + 1) / (s * s * s * (s + 10) * (s + 10));
Print(Allmargin(L));
```

```text
  GainMargin  = [0.82876  12.066] bei [1.2984  7.7016] rad/s
  PhaseMargin = [4.2419]° bei [1.4472] rad/s
  DelayMargin = [0.051158] bei [1.4472] rad/s
  Stable = ja
```

```csharp test
// Mit Totzeit gibt es unendlich viele Phasendurchgänge: gesucht wird bis zur oberen Grenze des Bode-Rasters (hier 100 rad/s),
// maxFrequency legt die Grenze selbst fest
var G = Tf(new[] { 2.0 }, new[] { 1.0, 1 });
G.InputDelay = 0.5;
Print(Allmargin(G).GMFrequency.Length);
Print(Allmargin(G, maxFrequency: 30).GMFrequency);
```

```text
8
[3.6732 15.834 28.345]
```

```csharp test
Print(Num(Bandwidth(Tf(new[] { 1.0 }, new[] { 1.0, 1 }))));
Print(Num(Bandwidth(Tf(new[] { 1.0 }, new[] { 1.0, 0.8, 1 }), -6)));
```

```text
0.99763
1.5924
```

```csharp test
// Nichols-Diagramm des offenen Kreises (ohne Ausgabe)
Nichols(Tf(new[] { 1.0 }, new[] { 1.0, 2, 1, 0 }));
```

```csharp test
// Diagramme: Sprungantwort und Bode (ohne Ausgabe, muss nur fehlerfrei laufen)
var G = Tf(new[] { 1.0 }, new[] { 1.0, 0.8, 1 });
Subplot(2, 1, 1); Step(G);
Subplot(2, 1, 2); Bode(G);
```

```csharp test
// Messreihe mit Fehlerbalken und Modell, Legende links oben, ohne Gitter, als SVG ins Projekt
var t = new[] { 0.0, 1, 2, 3, 4 };
Errorbar(t, new[] { 0.02, 0.61, 0.88, 0.93, 0.99 }, new[] { 0.05, 0.05, 0.04, 0.04, 0.03 }, "Messung");
var tm = Linspace(0, 4, 81);
Plot(tm, tm.Map(x => 1 - Math.Exp(-x)), "Modell");
Legend(true, "nw"); Grid(false); Xlim(0, 4.2);
Text(2.2, 0.5, "T = 1 s");
Exportgraphics("bilder/messung.svg");
```

```csharp test
// Formelsatz: TeX ist die Vorgabe, LaTeX-Formeln stehen in $…$ (verbatim-Strings @"…" sparen die doppelten Backslashes)
var G = Tf([4], [1, 2, 4]);
var r = StepResponse(G, 6);
Plot(r.T, r.Y.Map(v => v / DcGain(G)), @"$\frac{y(t)}{K}$");
Plot(r.T, Gradient(r.Y, r.T[1] - r.T[0]), @"$\dot{y}(t)$");
Legend(@"$\frac{y(t)}{K}$", @"$\dot{y}(t)$", "Interpreter", "latex");
Title(@"Sprungantwort, \omega_0 = 2, D = 0.5");
XLabel("t in s");
YLabel(@"$\frac{y}{K}$, $\dot{y}$ in $\mathrm{s}^{-1}$", interpreter: "latex");
Text(3, 0.5, @"T_{an} \approx 1.6 s");
Exportgraphics("bilder/formelsatz.svg");
```

```csharp test
// Zwei y-Achsen: Drehzahl links, Strom rechts; Hold(false) ersetzt die linke Linie
var t = Linspace(0, 2, 41);
Plot(t, t.Map(x => 1000 * (1 - Math.Exp(-3 * x))), "vorläufig");
Hold(false);
Plot(t, t.Map(x => 1500 * (1 - Math.Exp(-3 * x))), "Drehzahl");
YLabel("n in 1/min");
Yyaxis("right");
Plot(t, t.Map(x => 2 * Math.Exp(-3 * x) + 0.3), "Strom");
YLabel("I in A"); Ylim(0, 2.5);
Yyaxis("left"); XLabel("t in s");
```

```csharp test
// Plot-Stil aus dem Projekt (stile/bericht.mpstyle.json): schwarze Linien, Linienart wechselt je Linie; LineSpec wie MATLAB
Plotstyle("bericht");
var t = Linspace(0, 6, 121);
foreach (var D in new[] { 0.3, 0.7, 1.0 })
    Plot(t, StepResponse(Tf([1], [1, 2 * D, 1]), t).Y, $"D = {D}");
Plot(t, t.Map(x => 1.0), "Sollwert", "k-.");
Title("Sprungantworten PT2"); XLabel("t in s");
Exportgraphics("bilder/bericht.svg");
```

```csharp test
// Balken nebeneinander: zwei Reglereinstellungen je Kennwert
Bar(new[] { 1.0, 2, 3 }, new[] { 12.0, 0.8, 2.1 }, "PI");
Bar(new[] { 1.0, 2, 3 }, new[] { 4.3, 0.5, 1.2 }, "PID");
Title("Überschwingen in %, Anregelzeit, Ausregelzeit in s");
```

## Ergebnisse ins LaTeX-Paper (Latex, Paper)

Ein Skript schreibt Zahlen, Tabellen und Diagramme in das Paper, das in der App „LaTeX“ offen ist (Hilfe:
`docs/latex-editor.md`). Das Skript wird im Paper vermerkt; **Formatierung ▸ Aktualisieren** lässt es noch einmal laufen, die
Werte im Text und die Bilder ändern sich mit.

| MATLAB | MatPerfekt |
|---|---|
| `latex(sym(A))` | `Latex(A)` für Zahl, Vektor, Matrix, `Tf` (Bruch in s oder z, Totzeit als e-Funktion) und `Ss` (A, B, C, D). Zahlen mit Dezimalkomma (`2{,}5`), 5 signifikante Stellen oder `Latex(x, "%.2f")`. Matrizen wie MATLAB: `\left(\begin{array}{cc} 1 & 2\\ 3 & 4 \end{array}\right)`. |
| – | `Paper.Value("Kp", kp, "%.2f", "s")`: Makro `\Kp` in `werte.tex` (`\newcommand`), im Text `\Kp{}`, in Formeln `\Kp`. `paper.tex` bindet `werte.tex` mit `\input{werte}` ein und bleibt ohne MatPerfekt übersetzbar. Einheit mit schmalem Abstand. `Paper.Value("Gs", Latex(G))` legt LaTeX-Text ab. Namen nur aus Buchstaben (LaTeX). |
| – | `Paper.Table("messung", M, kopf, "Unterschrift", "%.3f")` oder mit einer Tabelle aus `Readtable`: `table` mit `tabular` in `tabellen/messung.tex`, einbinden mit `\input{tabellen/messung}`, Verweis `\ref{tab:messung}`. `Paper.TableTex(…)` liefert nur den Text. |
| `exportgraphics` | `Paper.Figure("sprung")` (aktuelle Figure) oder `Paper.Figure(2, "sprung", 560, 300)`: PDF-Vektorgrafik `bilder/sprung.pdf`, verknüpft; einfügen mit Formatierung ▸ Bild oder `\includegraphics{bilder/sprung.pdf}`. |
| – | `Paper.Compile()`: Paper nach dem Lauf übersetzen, Fehler und Seitenzahl im Command Window. |

Ohne offenes Paper melden die `Paper.…`-Befehle „Kein Paper offen“. Was neu ins Paper kommt und noch nicht im Text
steht, nennt das Command Window nach dem Lauf (mit dem passenden `\input`/`\includegraphics`).

### Beispiele

```csharp test
// Kennwerte und Übertragungsfunktion ins Paper: im Text \Kp{} und \Tn{}, in einer Formel $G(s) = \Gs$
var G = Tf([2], [1, 0.8, 1]);
var (kp, tn) = (1.8, 0.75);
Paper.Value("Kp", kp, "%.1f");
Paper.Value("Tn", tn, null, "s");
Paper.Value("Gs", Latex(G));
Console.WriteLine(Latex(G));
Console.WriteLine(Latex(new Matrix(new double[,] { { 1, 2 }, { 3, 4 } })));
```

```csharp test
// Pole als Tabelle und Sprungantwort als Bild, danach das Paper übersetzen
var G = Tf([2], [1, 0.8, 1]);
var p = Pole(G);
var M = new Matrix(p.Length, 2);
for (int i = 0; i < p.Length; i++) { M[i, 0] = p[i].Real; M[i, 1] = p[i].Imaginary; }
Paper.Table("pole", M, new[] { "Re", "Im" }, "Pole der Strecke", "%.3f");
Step(G); Title("Sprungantwort"); XLabel("t in s");
Paper.Figure("sprung");
Paper.Compile();
```

## Systemidentifikation (System Identification Toolbox, Auswahl)

Modelle aus Messdaten, etwa aus „To Workspace“ nach einem Lauf auf dem Gerät. Die Daten beginnen in Ruhe im Arbeitspunkt; gerechnet wird mit den
Abweichungen davon. Angepasst wird der Ausgangsfehler (Simulation mit dem gemessenen Eingang) mit Levenberg-Marquardt, die Startwerte kommen aus der Wendetangente (T<sub>E</sub>, T<sub>B</sub>).

| MATLAB | MatPerfekt |
|---|---|
| `data = iddata(y,u,Ts)` | `var d = new IdData(y, u, ts)`, `new IdData(t, y, u)`, `new IdData(yWs, uWs)` aus zwei Signalen von „To Workspace“, Sprungantwort: `IdData.Step(t, y, amplitude, stepTime)` oder `IdData.Step(simout, 1, 2)`. Arbeitspunkt: `{ Y0 = …, U0 = … }` (Vorgabe: erste Werte, bei `Step` ist U0 = 0) |
| `sys = procest(data,'P1D')` | `var p = Procest(d, "P1D")`: `p.Kp`, `p.Tp1`, `p.Tp2`, `p.Tp3`, `p.Td`, `p.Tw`, `p.Zeta`, `p.Tz`, `p.Fit` (%), `p.Sys` (Tf mit Totzeit). Typen P1, P2, P3 mit D (Totzeit), U (schwingfähig, nur P2), I (Integrator), Z (Nullstelle), z. B. `"P2U"`, `"P3DI"` |
| `sys = tfest(data,np,nz)`, `tfest(data,np,nz,NaN)` | `var G = Tfest(d, np, nz)` (Vorgabe nz = np − 1), `Tfest(d, 2, 0, double.NaN)` schätzt die Totzeit mit, `Tfest(d, 2, 0, 0.5)` nimmt sie fest. Ergebnis stabil, `G.Sys`, `G.Fit` |
| `compare(data,sys1,sys2)` | `Compare(d, p, G)` zeichnet Messung und Modellantworten, gibt den Fit je Modell in % zurück |

Ein `ProcModel` oder `IdModel` geht überall, wo ein System gebraucht wird (`Bode(p)`, `Pidtune(p, "PI")`).

Die zeitdiskreten Polynommodelle (`Arx`, `Armax`, `Oe`, `Bj`), Zustandsmodelle (`N4sid`, `Ssest`), `Greyest`, Datenaufbereitung,
nichtparametrische Schätzung, Prüfen (`Resid`, `Aic`, `Fpe`), rekursive Schätzung (`RecursiveArx`) und das Fenster
`SystemIdentification(d)` beschreibt `docs/systemidentifikation.md`.

### Beispiele

```csharp test
// Sprungantwort einer PT3-Strecke „messen“ und ein Ersatzmodell mit Totzeit anpassen (Küpfmüller)
var t = Linspace(0, 20, 2001);
var y = StepResponse(Tf(new[] { 3.0 }, new[] { 1.0, 3, 3, 1 }), t).Y;
var p = Procest(IdData.Step(t, y), "P1D");
Print($"Kp = {Num(p.Kp)}, Tp1 = {Num(p.Tp1)} s, Td = {Num(p.Td)} s, Fit {Num(Math.Round(p.Fit, 1))} %");
var w = InflectionTangent(y, t);
Print($"Wendetangente zum Vergleich: T_E = {Num(w.TE)} s, T_B = {Num(w.TB)} s");
```

```text
Kp = 3.0241, Tp1 = 2.0633 s, Td = 1.1049 s, Fit 93.4 %
Wendetangente zum Vergleich: T_E = 0.80546 s, T_B = 3.6946 s
```

```csharp test
// Übertragungsfunktion mit zwei Polen aus einem Sprung bei t = 1 s
var t = Linspace(0, 10, 1001);
var u = t.Select(x => x >= 1 ? 1.0 : 0).ToArray();
var y = LsimResponse(Tf(new[] { 2.0 }, new[] { 1.0, 3, 2 }), u, t).Y;
var G = Tfest(new IdData(t, y, u), 2, 0);
Print(G.Sys);
Print($"Fit {Num(Math.Round(G.Fit, 2))} %");
```

```text
        2
  -------------
  s^2 + 3 s + 2
Fit 100 %
```

```csharp test
// Schwingfähige Strecke als P2U, Vergleich zweier Modelle mit der Messung
var t = Linspace(0, 15, 1501);
var d = IdData.Step(t, StepResponse(Tf(new[] { 4.0 }, new[] { 1.0, 1.2, 4 }), t).Y);
var p2u = Procest(d, "P2U");
Print($"Tw = {Num(p2u.Tw)} s, Zeta = {Num(p2u.Zeta)}");
var fits = Compare(d, p2u, Procest(d, "P1D"));
Print($"Fit P2U {Num(Math.Round(fits[0], 1))} %, P1D {Num(Math.Round(fits[1], 1))} %");
```

```text
Tw = 0.5 s, Zeta = 0.3
Fit P2U 100 %, P1D 50.6 %
```

## Tests

`dotnet/MatPerfekt.Tests/LinAlgReferenceTests.cs` und `LinAlgExtensionTests.cs` prüfen die lineare Algebra an Fällen aus den Testsuiten von numpy und SciPy (Matrixexponential nach Burkardt, CAREX/DAREX-Sammlung für Riccati-Gleichungen), siehe `docs/lineare-algebra-bewertung.md`.

`dotnet/MatPerfekt.Tests/MatlabDocTests.cs` prüft die Funktionen an Beispielen aus der MATLAB-Dokumentation (z. B. `margin(tf(1,[1 2 1 0]))`, `feedback(G,H)`, `inv`, `expm`, `rank(magic(4))`) und an analytisch bekannten Lösungen.

## Grafikobjekte: Patch, Hgtransform, Animatedline (Animation mit Diagramm-Mitteln)

Wie in MATLAB lassen sich Diagramme als einfache Animationsfläche nutzen (`dotnet/MatPerfekt.Compiler/Api/Hg.cs`).
Gezeichnet wird zweidimensional; z und Drehungen um x/y gehen nur über die Matrix ein.

| MATLAB | MatPerfekt |
|---|---|
| `p = patch(x,y,c)`, `'EdgeColor'`, `'FaceAlpha'` | `var p = Patch(x, y, "#2563eb", edge: "none", alpha: 0.5, width: 1)` gefülltes Vieleck; ohne Farbe die nächste Linienfarbe |
| `t = hgtransform`, `hgtransform('Parent',t)` | `var t = Hgtransform();`, `var u = Hgtransform(t);` Gruppe im aktuellen Diagramm, auch verschachtelt |
| `t.Matrix = makehgtform('translate',[x y 0],'zrotate',phi)` | `t.Matrix = Makehgtform("translate", new[] { x, y, 0 }, "zrotate", phi)`; Arten `translate`, `scale`, `xrotate`, `yrotate`, `zrotate`, der Reihe nach multipliziert (die letzte wirkt zuerst). `t.Visible = false` verbirgt die Kinder |
| `patch(...,'Parent',t)`, `plot(...,'Parent',t)`, `text(...,'Parent',t)` | `Patch(t, x, y, …)`, `Plot(t, x, y, color, width, style, label)`, `Text(t, x, y, "Text")` |
| `h = animatedline('Color',c,'MaximumNumPoints',n)`, `addpoints(h,x,y)`, `clearpoints(h)` | `var h = Animatedline("#888", width: 2, maxPoints: n)`, `h.AddPoints(x, y)` (Zahlen oder Vektoren), `h.ClearPoints()`; auch `Animatedline(t, …)` in einer Gruppe |
| `drawnow`, `drawnow limitrate` | `Drawnow()`: Im Skript-Editor erscheint der Zwischenstand der Diagramme schon während des Laufs (höchstens etwa 30 Bilder je Sekunde, ohne Änderung nichts). In Rückrufen von `Interact`/`Live` ohne Wirkung, dort gehen die Diagramme nach jedem Takt ohnehin an die Oberfläche |
| `pause(s)` | `Pause(s)` wartet (höchstens 10 s je Aufruf), in Rückrufen von `Interact`/`Live` ohne Wirkung |

In `Live` (Tutorial und Skript-Editor) verändern `t.Matrix = …` und `h.AddPoints(…)` die Diagramme des Laufs weiter,
ohne sie neu aufzubauen. Ein neuer `Plot` außerhalb einer Gruppe ersetzt die Diagramme wie bisher. Größeres Beispiel:
`examples/skripte/16-segelboot-plot.cs` (das Segelboot aus dem Tutorial-Versuch `boot`, nur mit Plot-Mitteln).

### Beispiele

```csharp test
// Dreieck auf einem Kreis: Gruppe drehen und verschieben, Spur als wachsende Linie
Figure("Kreisfahrt");
AxisEqual(); Axis(-7, 7, -7, 7);
var t = Hgtransform();
Patch(t, new[] { 1.0, -0.6, -0.6 }, new[] { 0.0, 0.6, -0.6 }, "#2563eb", "none");
var spur = Animatedline("#999", maxPoints: 50);
for (double phi = 0; phi < 2 * Math.PI; phi += 0.1)
{
    double x = 5 * Math.Cos(phi), y = 5 * Math.Sin(phi);
    t.Matrix = Makehgtform("translate", new[] { x, y, 0 }, "zrotate", phi + Math.PI / 2);
    spur.AddPoints(x, y);
    Drawnow();
}
var M = Makehgtform("translate", new[] { 1.0, 2, 0 }, "zrotate", Math.PI / 2);
var p = M * Mat("1; 0; 0; 1");
Print($"({Num(Math.Round(p[0, 0], 9))}, {Num(Math.Round(p[1, 0], 9))})");
```

```text
(1, 3)
```
