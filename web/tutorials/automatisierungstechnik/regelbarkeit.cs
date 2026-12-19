// Regelbarkeit über T_B/T_E: Strecke aus Totzeit T_E und P-T1 mit T_B = 10 s, PI-Regler nach CHR (Führung, aperiodisch)
var v = Slider("Verhältnis T_B/T_E", 1.5, 20, 10, "", 1, log: true);
const double TB = 10, Ende = 200;
var m = new Model(Ende, 0.02);
var w = m.Add("Step", new { Zeit = 0, Endwert = 1 }, "w");
var e = m.Add("Sum", new { Vorzeichen2 = -1 }, "e");
var regler = m.Add("PID", new { Struktur = 1, Kp = 1, Tn = 12, D_aktiv = 0 }, "Regler");
var z = m.Add("Step", new { Zeit = Ende / 2, Endwert = -0.5 }, "z");
var summe = m.Add("Sum", new { Vorzeichen2 = 1 });
var tot = m.Add("TransportDelay", new { Totzeit = 1 }, "T_E");
var pt1 = m.Add("PT1", new { K = 1, T = TB }, "T_B");
m.Connect(w, e.In(0)); m.Chain(e, regler); m.Connect(regler, summe.In(0)); m.Connect(z, summe.In(1)); m.Chain(summe, tot, pt1); m.Connect(pt1, e.In(1));
m.Connect(pt1, m.Add("ToWorkspace", new { Variable = "x" })); m.Connect(regler, m.Add("ToWorkspace", new { Variable = "y" }));

Interact(() => {
    double TE = TB / v, Kp = 0.35 * TB / TE;
    tot["Totzeit"] = TE; regler["Kp"] = Kp; regler["Tn"] = 1.2 * TB;
    var r = Simulate(m);
    var t = r.Out["x"].T; var x = r.Out["x"].Y; var y = r.Out["y"].Y;
    int halb = t.Length / 2;
    Subplot(2, 1, 1);
    Band(0.95, 1.05, "#e9f4ea"); YLine(1, "w"); XLine(Ende / 2, "Störung");
    Plot(t, x, null, null, "#0082c8");
    Title("Regelgröße x"); Axis(0, Ende, 0, 1.4);
    Subplot(2, 1, 2);
    Plot(t, y, null, null, "#d96a00");
    Title("Stellgröße y"); XLabel("t in s"); Axis(0, Ende, 0, Math.Max(2, Math.Min(8, y.Max() * 1.1)));
    int an = Array.FindIndex(x, q => q >= 0.95);
    Readout("Regelbarkeit", v > 10 ? "gut" : v >= 3 ? "mäßig" : "schwer", v >= 3);
    Readout("Ersatztotzeit T_E", TE, "s", 1);
    Readout("K_P·K_S nach CHR", Kp, "", 2);
    if (an > 0) Readout("95 % erreicht nach", t[an], "s", 0); else Readout("95 % erreicht nach", "mehr als 100 s");
    Readout("Einbruch durch die Störung", 100 * (x[halb] - x[halb..].Min()), "%", 0);
});
