// PID-Regler aus Einzelblöcken: Der D-Anteil bremst, verstärkt aber das Messrauschen
const double Ende = 50, W = 1;
var KP = Slider("K_P", 10, 200, 90, "%/bar", 0);
var TN = Slider("Nachstellzeit T_N", 3, 30, 8, "s", 1);
var TV = Slider("Vorhaltzeit T_V", 0, 5, 1.5, "s", 1);
var T1 = Slider("Glättung T_1", 0.05, 2, 0.2, "s", 2);
var rauschen = Toggle("Messrauschen", false);
var s = Tf("s");

var m = new Model(Ende, 0.01);
var w = m.Add("Constant", new { Wert = W }, "w");
var e = m.Add("Sum", new { Vorzeichen2 = -1 }, "e");
var p = m.Add("Gain", new { K = 90 }, "P_Anteil");
var ki = m.Add("Gain", new { K = 5 }, "K_P_durch_T_N");
var i = m.Add("Integrator", new { Startwert = 0 }, "I_Anteil");
var d = m.Add("DT1", new { K = 0, T = 0.2 }, "D_Anteil");
var y = m.Add("Sum", new { Vorzeichen2 = 1, Vorzeichen3 = 1 }, "y");
var strecke = m.Add(0.05 / ((6 * s + 1) * (2 * s + 1) * (s + 1)), "Druckstrecke");
var messung = m.Add("Sum", new { Vorzeichen2 = 1 }, "Messung");
var noise = m.Add("Noise", new { Standardabweichung = 0, Abtastzeit = 0.05 }, "Rauschen");
m.Connect(w, e.In(0)); m.Chain(e, p); m.Chain(e, ki, i); m.Chain(e, d);
m.Connect(p, y.In(0)); m.Connect(i, y.In(1)); m.Connect(d, y.In(2)); m.Connect(y, strecke.In);
m.Connect(strecke.Out, messung.In(0)); m.Connect(noise, messung.In(1)); m.Connect(messung, e.In(1));
foreach (var (name, b) in new[] { ("x", strecke.Out), ("p", p), ("i", i), ("d", d), ("y", y) }) m.Connect(b, m.Add("ToWorkspace", new { Variable = name }));

Interact(() => {
    T1.Enabled = TV > 0;
    p["K"] = KP.Value; ki["K"] = KP / TN; d["K"] = KP * TV; d["T"] = T1.Value;
    noise["Standardabweichung"] = rauschen ? 0.005 : 0;
    var r = Simulate(m).Out;
    var t = r["x"].T; var x = r["x"].Y; var stell = r["y"].Y;
    Subplot(2, 1, 1);
    Plot(new[] { 0.0, Ende }, new[] { W, W }, "Sollwert w", "dash", "#4a5560");
    Plot(t, x, "Druck x", null, "#0082c8");
    Title("Druck in bar"); Axis(0, Ende, 0, 1.8);
    Subplot(2, 1, 2);
    Plot(t, stell, "Stellgröße y", null, "#d96a00", 2.5);
    Plot(t, r["p"].Y, "P", null, "#12946a", 1.3);
    Plot(t, r["i"].Y, "I", null, "#8a4fbf", 1.3);
    Plot(t, r["d"].Y, "D", null, "#c23b3b", 1.3);
    Title("Stellgröße und ihre Anteile in %"); XLabel("t in s"); Axis(0, Ende, -60, 220);
    int aus = Array.FindLastIndex(x, q => Math.Abs(q - W) > 0.05) + 1, ab = t.Length * 4 / 5;
    var ruhe = stell[ab..]; double mittel = ruhe.Average();
    double zittern = Math.Sqrt(ruhe.Average(q => (q - mittel) * (q - mittel)));
    Readout("Überschwingen", Math.Max(0, 100 * (x.Max() - W) / W), "%", 0, x.Max() <= 1.1);
    if (aus < t.Length) Readout("Ausgeregelt nach", t[aus], "s", 1); else Readout("Ausgeregelt nach", "wird nicht erreicht", false);
    Readout("Größte Stellgröße", stell.Max(), "%", 0);
    Readout("Zittern der Stellgröße am Ende", zittern, "%", 1, zittern < 2);
});
