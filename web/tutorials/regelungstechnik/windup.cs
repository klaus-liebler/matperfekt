// Wind-up: Tempomat am Berg. Das Gaspedal steht am Anschlag, der Regler rechnet trotzdem weiter; Gegenmaßnahmen im Vergleich.
// Gerechnet wird mit Abweichungen vom Arbeitspunkt: 100 km/h bei 50 % Gas. Das Pedal geht also von −50 bis +50.
var methoden = new[] { "keine", "I-Anteil begrenzen", "Integrator anhalten", "Löschen bei Vorzeichenwechsel" };
var methode = Choice("Gegenmaßnahme", methoden);
var berg = Slider("Steigung kostet", 10, 80, 65, "%", 0);
var TN = Slider("Nachstellzeit T_N", 3, 30, 8, "s", 0);
var s = Tf("s");

var m = new Model(150, 0.05);
var w = m.Add("Constant", new { Wert = 0 }, "w");
var e = m.Add("Sum", new { Vorzeichen2 = -1 }, "e");
// AntiWindup des PID-Blocks: 0 keiner, 1 I-Anteil auf I_min…I_max begrenzen, 2 anhalten an u_min…u_max, 3 löschen
var regler = m.Add("PID", new { Struktur = 1, Kp = 1.5, Tn = 8, D_aktiv = 0, I_min = -50, I_max = 50, u_min = -50, u_max = 50 }, "Regler");
var pedal = m.Add("Saturation", new { Min = -50, Max = 50 }, "Pedal");
var steigung = m.Add("Pulse", new { Amplitude = -65, Periode = 1000, Breite_Prozent = 5, Verzoegerung = 10 }, "Berg");
var summe = m.Add("Sum", new { Vorzeichen2 = 1 });
var auto = m.Add(2 / ((15 * s + 1) * (0.5 * s + 1)), "Auto");
m.Connect(w, e.In(0)); m.Connect(e, regler); m.Connect(regler, pedal); m.Connect(pedal, summe.In(0)); m.Connect(steigung, summe.In(1));
m.Connect(summe, auto.In); m.Connect(auto.Out, e.In(1));
m.Connect(auto.Out, m.Add("ToWorkspace", new { Variable = "v" }));
m.Connect(regler, m.Add("ToWorkspace", new { Variable = "u" }));
m.Connect(pedal, m.Add("ToWorkspace", new { Variable = "y" }));

Interact(() => {
    regler["AntiWindup"] = Array.IndexOf(methoden, methode.Value);
    regler["Tn"] = TN.Value;
    steigung["Amplitude"] = -berg;
    var r = Simulate(m);
    var t = r.Out["v"].T;
    var v = r.Out["v"].Y.Map(q => q + 100);
    var u = r.Out["u"].Y.Map(q => q + 50);
    var y = r.Out["y"].Y.Map(q => q + 50);
    Subplot(2, 1, 1);
    XBand(10, 60, "#eef0f2"); YLine(100); XLine(10, "Berg");
    Plot(t, v, null, null, "#0082c8");
    Title("Geschwindigkeit in km/h"); Axis(0, 150, 50, 175);
    Subplot(2, 1, 2);
    Band(0, 100, "#e9f4ea");
    Plot(t, u, "Reglerausgang", null, "#12946a", 1.5);
    Plot(t, y, "Gaspedal", null, "#d96a00");
    Title("Gaspedal in %"); XLabel("t in s"); Axis(0, 150, -30, Math.Max(130, u.Max() * 1.05));
    Readout("Langsamste Fahrt", v.Min(), "km/h", 0);
    Readout("Schnellste Fahrt", v.Max(), "km/h", 0);
    Readout("Größter Reglerausgang", u.Max(), "%", 0);
});
