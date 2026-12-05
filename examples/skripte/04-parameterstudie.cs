// Ein Modell im Skript bauen und mit mehreren Reglerverstärkungen simulieren

Figure("PI-Regler an PT2-Strecke");
foreach (var kp in new[] { 0.5, 1.0, 2.0, 4.0 })
{
    var m = new Model(stopTime: 15, step: 0.01);
    var soll = m.Add("Step", new { Zeit = 1, Endwert = 1 });
    var diff = m.Add("Sum", new { Vorzeichen2 = -1 });
    var regler = m.Add("PID", new { Kp = kp, Ki = 0.5 });
    var strecke = m.Add("TransferFcn", new { Zaehler = new[] { 1.0 }, Nenner = new[] { 1.0, 1.4, 1 } });
    var scope = m.Add("Scope", new { Eingaenge = 2 });
    m.Chain(soll, diff, regler, strecke, scope);
    m.Connect(strecke, diff.In(1));   // Rückführung
    m.Connect(regler, scope.In(1));   // Stellgröße

    var r = Simulate(m);
    var y = r[scope][0];
    Subplot(2, 1, 1, "Regelgröße"); Plot(r.T, y, $"Kp = {kp}");
    Subplot(2, 1, 2, "Stellgröße"); Plot(r.T, r[scope][1], $"Kp = {kp}");
    Print($"Kp = {kp}: Überschwingen {Max(0, 100 * (Max(y) - 1)):F1} %");
}
XLabel("t in s");
