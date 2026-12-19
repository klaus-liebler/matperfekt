// P-, I- und PI-Regler: was jeder Anteil zur Stellgröße beiträgt. Der Regler ist aus Einzelblöcken gebaut.
const double Ende = 120, W = 2;
var art = Choice("Regler", new[] { "P", "I", "PI" }, "PI");
var KP = Slider("K_P", 5, 120, 40, "%/bar", 0);
var TN = Slider("Nachstellzeit T_N", 2, 40, 8, "s", 1);
var s = Tf("s");

var m = new Model(Ende, 0.02);
var w = m.Add("Constant", new { Wert = W }, "w");
var e = m.Add("Sum", new { Vorzeichen2 = -1 }, "e");
var p = m.Add("Gain", new { K = 40 }, "P_Anteil");
var ki = m.Add("Gain", new { K = 5 }, "K_P_durch_T_N");
var i = m.Add("Integrator", new { Startwert = 0 }, "I_Anteil");
var y = m.Add("Sum", new { Vorzeichen2 = 1 }, "y");
var leck = m.Add("Step", new { Zeit = Ende / 2, Endwert = 20 }, "Leck");
var summe = m.Add("Sum", new { Vorzeichen2 = -1 });
var strecke = m.Add(0.05 / ((6 * s + 1) * (2 * s + 1) * (s + 1)), "Druckstrecke");
m.Connect(w, e.In(0)); m.Chain(e, p); m.Chain(e, ki, i); m.Connect(p, y.In(0)); m.Connect(i, y.In(1));
m.Connect(y, summe.In(0)); m.Connect(leck, summe.In(1)); m.Connect(summe, strecke.In); m.Connect(strecke.Out, e.In(1));
foreach (var (name, b) in new[] { ("x", strecke.Out), ("p", p), ("i", i), ("y", y) }) m.Connect(b, m.Add("ToWorkspace", new { Variable = name }));

Interact(() => {
    TN.Enabled = art != "P";
    p["K"] = art == "I" ? 0 : KP.Value;
    ki["K"] = art == "P" ? 0 : KP / TN;
    var r = Simulate(m).Out;
    var t = r["x"].T; var x = r["x"].Y;
    Subplot(2, 1, 1);
    XLine(Ende / 2, "Leck 20 %");
    Plot(new[] { 0.0, Ende }, new[] { W, W }, "Sollwert w", "dash", "#4a5560");
    Plot(t, x, "Druck x", null, "#0082c8");
    Title("Druck in bar"); Axis(0, Ende, 0, 3.5);
    Subplot(2, 1, 2);
    XLine(Ende / 2, null);
    if (art != "I") Plot(t, r["p"].Y, "P-Anteil", null, "#12946a");
    if (art != "P") Plot(t, r["i"].Y, "I-Anteil", null, "#8a4fbf");
    Plot(t, r["y"].Y, "Stellgröße y", null, "#d96a00", 2.5);
    Title("Stellgröße und ihre Anteile in %"); XLabel("t in s"); Axis(0, Ende, -40, 120);
    int halb = t.Length / 2;
    double vor = W - x[halb - 1], nach = W - x[^1];
    Readout("Regeldifferenz vor dem Leck", vor, "bar", 2, Math.Abs(vor) < 0.04);
    Readout("Regeldifferenz am Ende", nach, "bar", 2, Math.Abs(nach) < 0.04);
    Readout("Überschwingen", Math.Max(0, 100 * (x[..halb].Max() - W) / W), "%", 0);
    Readout("P-Anteil und I-Anteil am Ende", $"{Decimal(r["p"].Y[^1], 0)} % und {Decimal(r["i"].Y[^1], 0)} %");
});
