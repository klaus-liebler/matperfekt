export const sampleScript = `// MatPerfekt – C#-Skript (wie ein MATLAB-Skript, aber in C#)
// Ausführen mit F5 oder Strg+Enter. Übersetzt wird mit Roslyn direkt im Browser.
//
// Modelle bauen:   var m = new Model(stopTime, step); var b = m.Add("Typ", new { Parameter = Wert });
//                  m.Connect(a, b); m.Connect(a.Out(0), s.In(1)); m.Chain(a, b, c);
// Simulieren:      var r = Simulate(m);   r.T, r[scope][eingang]
// Darstellen:      Figure("Titel"); Subplot(2, 1, 1); Plot(x, y, "Name"); Plot(r); XLabel/YLabel/Title; Print(wert);
// Diagramm:        Show(m) öffnet das Modell, CurrentModel() liest es; Blocks() listet alle Blocktypen.
// Vektoren:        Linspace(a, b, n), Arange(a, b, schritt), x.Map(v => ...), Max, Min, Mean, Interp

// Regelstrecke PT2 mit PI-Regler: Sprungantworten für drei Reglerverstärkungen
var kps = new[] { 0.5, 1.0, 2.0 };
Figure("PI-Regler an PT2: Parameterstudie");
foreach (var kp in kps)
{
    var m = new Model(stopTime: 15, step: 0.01);
    var w = m.Add("Step", new { Zeit = 1, Endwert = 1 });
    var e = m.Add("Sum", new { Vorzeichen2 = -1 });
    var c = m.Add("PID", new { Kp = kp, Ki = 0.5 });
    var g = m.Add("TransferFcn", new { Zaehler = new[] { 1.0 }, Nenner = new[] { 1.0, 1.4, 1 } });
    var s = m.Add("Scope", new { Eingaenge = 2 });
    m.Chain(w, e, c, g, s);          // Regelgröße auf Scope-Eingang 1
    m.Connect(g, e.In(1));           // Rückführung
    m.Connect(c, s.In(1));           // Stellgröße auf Scope-Eingang 2

    var r = Simulate(m);
    var y = r[s][0];
    Subplot(2, 1, 1, "Regelgröße y");  Plot(r.T, y, $"Kp = {kp}");
    Subplot(2, 1, 2, "Stellgröße u");  Plot(r.T, r[s][1], $"Kp = {kp}");
    Print($"Kp = {kp}: Überschwingen {100 * (Max(y) - 1):F1} %, y(15 s) = {y.Last():F3}");
    if (kp == 1.0) Show(m); // dieses Modell im Diagramm öffnen
}
XLabel("t in s");

// Bode-Diagramm von G(s) = 1 / (s² + 1.4 s + 1): Betrag und Phase untereinander
var lw = Linspace(-2, 2, 200);                 // log10(ω)
var omega = lw.Map(v => Pow(10, v));
Figure("Bode-Diagramm");
Subplot(2, 1, 1); Plot(lw, omega.Map(o => -10 * Log10(Pow(1 - o * o, 2) + Pow(1.4 * o, 2))), "|G|"); YLabel("dB");
Subplot(2, 1, 2); Plot(lw, omega.Map(o => -Atan2(1.4 * o, 1 - o * o) * 180 / PI), "arg G"); YLabel("Grad"); XLabel("log10(ω)");
`;
