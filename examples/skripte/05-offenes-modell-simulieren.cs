// Simuliert das Modell, das gerade geöffnet ist, mit verschiedenen Werten.
// Vorher modelle/pid-regelkreis.mpm.json öffnen und dann hierher zurückkehren.

var m = CurrentModel();
if (!m.Blocks.Any(b => b.Id == "Regler"))
{
    Print("Bitte zuerst modelle/pid-regelkreis.mpm.json öffnen, dann dieses Skript noch einmal starten.");
    return;
}

Figure("PID-Regelkreis: Einfluss des D-Anteils");
foreach (var kd in new[] { 0.0, 1.0, 3.0 })
{
    m["Regler"]["Kd"] = kd;
    var r = Simulate(m);
    var y = r["Scope"][1];            // Eingang 0: Sollwert, 1: Regelgröße, 2: Stellgröße
    Plot(r.T, y, $"Kd = {kd}");
    Print($"Kd = {kd}: höchster Wert {Max(y):F3}");
}
XLabel("t in s");
