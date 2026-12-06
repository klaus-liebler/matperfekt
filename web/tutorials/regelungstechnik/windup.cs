// Wind-up: Tempomat am Berg. Das Gaspedal steht am Anschlag, der I-Anteil wächst weiter; Gegenmaßnahmen im Vergleich.
var methoden = new Dictionary<string, string> { ["keine"] = "none", ["I-Anteil begrenzen"] = "clamp", ["Integrator anhalten"] = "hold", ["Löschen bei e = 0"] = "reset" };
var methode = Choice("Gegenmaßnahme", methoden.Keys.ToArray());
var berg = Slider("Steigung kostet", 10, 80, 65, "%", 0);
var TN = Slider("Nachstellzeit T_N", 3, 30, 8, "s", 0);
var t = Linspace(0, 150, 3001);

Interact(() => {
    // gerechnet wird mit Abweichungen vom Arbeitspunkt: 100 km/h bei 50 % Gas
    var r = new PidController(1.5, TN, min: -50, max: 50, antiWindup: methoden[methode]);
    var i = new double[t.Length];
    var res = SimulateLoop(Lag(2, 15, 0.5), r, t, _ => 0, inputDisturbance: s => s >= 10 && s < 60 ? -berg : 0, onStep: k => i[k] = r.I + 50);
    var v = res.X.Map(q => q + 100);
    double iMax = i.Max();
    Subplot(2, 1, 1);
    XBand(10, 60, "#eef0f2"); YLine(100); XLine(10, "Berg");
    Plot(t, v, null, null, "#0082c8");
    Title("Geschwindigkeit in km/h"); Axis(0, 150, 50, 175);
    Subplot(2, 1, 2);
    Band(0, 100, "#e9f4ea");
    Plot(t, i, "Arbeitspunkt + I-Anteil", null, "#12946a", 1.5);
    Plot(t, res.Y.Map(q => q + 50), "y", null, "#d96a00");
    Title("Gaspedal in %"); XLabel("t in s"); Axis(0, 150, -30, Math.Max(130, iMax * 1.05));
    Readout("Langsamste Fahrt", v.Min(), "km/h", 0);
    Readout("Schnellste Fahrt", v.Max(), "km/h", 0);
    Readout("Größter I-Anteil", iMax - 50, "%", 0);
});
