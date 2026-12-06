// Parameterstudie mit Sim: dasselbe Modell aus dem Projekt mehrmals rechnen, jedes Mal mit anderen Parametern.
// Die Modelldatei bleibt dabei unverändert. Parameter gibt es in drei Formen:
//   ("Regler.Kp", 3)   Blockparameter (Block.Parameter)
//   ("c1", 0.5)        Workspace-Variable, die das Modell in einem Parameter benutzt
//   ("StopTime", 20)   Einstellung: StopTime, Step, Solver, RelTol, MaxStep

// 1. PID-Regelkreis (modelle/pid-regelkreis.mpm.json): Verstärkung des Reglers variieren
Figure("PID-Regelkreis: Einfluss von Kp");
foreach (var kp in new[] { 0.5, 1.0, 2.0, 4.0 })
{
    var r = Sim("pid-regelkreis", ("Regler.Kp", kp));
    var y = r["Scope"][1];   // Eingang 1 des Scopes: Regelgröße
    Subplot(2, 1, 1, "Regelgröße"); Plot(r.T, y, $"Kp = {kp}");
    Subplot(2, 1, 2, "Stellgröße"); Plot(r.T, r["Scope"][2], $"Kp = {kp}");
    Print($"Kp = {kp}: Überschwingen {Max(0, 100 * (Max(y) - 1)):F1} %");
}
XLabel("t in s");

// 2. Tank (modelle/tank.mpm.json): h' = c1·u − c2·√h, die Parameter sind Workspace-Variablen
var u0 = 1.0; var c1 = 0.5; var c2 = 0.25;
Figure("Tank: Einfluss des Ablaufs c2");
var endwerte = new List<double>();
foreach (var ablauf in Linspace(0.15, 0.4, 6))
{
    var r = Sim("tank", ("c2", ablauf), ("StopTime", 120));
    Plot(r.Out["h"].T, r.Out["h"].Y, $"c2 = {ablauf:F2}");
    endwerte.Add(r.Out["h"].Y.Last());
}
XLabel("t in s"); YLabel("Füllstand h");
Print($"Endwerte: {Format(endwerte.ToArray())} (stationär (c1·u0/c2)²)");
