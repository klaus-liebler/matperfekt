// P-Regler an der Druckstrecke: bleibende Regeldifferenz über der Reglerverstärkung
const double KS = 0.05, Ende = 60;
var KP = Slider("K_P", 2, 200, 20, "%/bar", 0);
var w = Slider("Sollwert w", 0.5, 3, 2, "bar", 1);
var z = Slider("Leck z", 0, 40, 0, "%", 0);
var s = Tf("s");

var m = new Model(Ende, 0.02);
var fuehr = m.Add("Constant", new { Wert = 2 }, "w");
var e = m.Add("Sum", new { Vorzeichen2 = -1 }, "e");
var regler = m.Add("Gain", new { K = 20 }, "P_Regler");
var leck = m.Add("Step", new { Zeit = Ende / 2, Endwert = 0 }, "z");
var summe = m.Add("Sum", new { Vorzeichen2 = -1 });
var strecke = m.Add(KS / ((6 * s + 1) * (2 * s + 1) * (s + 1)), "Druckstrecke");
m.Connect(fuehr, e.In(0)); m.Chain(e, regler); m.Connect(regler, summe.In(0)); m.Connect(leck, summe.In(1)); m.Connect(summe, strecke.In);
m.Connect(strecke.Out, e.In(1)); m.Connect(strecke.Out, m.Add("ToWorkspace", new { Variable = "x" }));
var kp = Linspace(2, 200, 200);

Interact(() => {
    fuehr["Wert"] = w.Value; regler["K"] = KP.Value; leck["Endwert"] = z.Value;
    var x = Simulate(m).Out["x"];
    double Rest(double k, double stoer) => (w + KS * stoer) / (1 + k * KS);
    double ohne = Rest(KP, 0), mit = Rest(KP, z);
    Subplot(2, 1, 1);
    if (z > 0) XLine(Ende / 2, "Leck öffnet");
    Plot(new[] { 0.0, Ende }, new double[] { w, w }, "Sollwert w", "dash", "#4a5560");
    Plot(x.T, x.Y, "Druck x", null, "#0082c8");
    Plot(new[] { Ende - 1, Ende - 1 }, new[] { w - mit, w }, "bleibende Regeldifferenz", null, "#b3261e", 3.5);
    Title("Druck in bar"); XLabel("t in s"); Axis(0, Ende, 0, Math.Max(1.6 * w, 1));
    Subplot(2, 1, 2);
    Band(0, 0.1 * w, "#e9f4ea");
    Plot(kp, kp.Map(k => Rest(k, 0)), "ohne Leck", null, "#0082c8");
    if (z > 0) Plot(kp, kp.Map(k => Rest(k, z)), "mit Leck", null, "#8a4fbf");
    Point(KP, mit, $"{Decimal(mit, 2)} bar", "#b3261e");
    Title("Bleibende Regeldifferenz in bar"); XLabel("K_P in %/bar"); Axis(0, 200, 0, 1.2 * w);
    Readout("Bleibende Regeldifferenz", mit, "bar", 2, mit <= 0.1 * w);
    Readout("in Prozent von w", 100 * mit / w, "%", 0);
    Readout("Kreisverstärkung K_P·K_S", KP * KS, "", 1);
    Readout("Stellgröße beim Sprung", KP * w, "%", 0, KP * w <= 100);
});
