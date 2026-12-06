// PID-Regler im Regelkreis: Führungssprung, nach 30 s eine Störung; Anteile des Reglers und Messrauschen.
var KR = Slider("K_PR", 0.2, 12, 2.5, "", 1);
var TN = Slider("Nachstellzeit T_N", 1, 20, 5, "s", 1);
var TV = Slider("Vorhaltzeit T_V", 0.1, 4, 1, "s", 1);
var mitI = Toggle("I-Anteil");
var mitD = Toggle("D-Anteil");
var laut = Toggle("Messrauschen");
var s = Tf("s");

// PID-Regler aus seinen drei Anteilen, damit man jeden einzeln sieht: P = K_PR·e, I = K_PR/T_N·∫e dt, D = K_PR·T_V·ė (mit Verzögerung T_V/5)
var m = new Model(60, 0.01);
var w = m.Add("Constant", new { Wert = 1 }, "w");
var e = m.Add("Sum", new { Vorzeichen2 = -1 }, "e");
var P = m.Add("Gain", new { K = 2.5 }, "P");
var Ki = m.Add("Gain", new { K = 0.5 }, "Ki");
var I = m.Add("Integrator", null, "I");
var D = m.Add("DT1", new { K = 2.5, T = 0.2 }, "D");
var pi = m.Add("Sum", new { Vorzeichen2 = 1 });
var y = m.Add("Sum", new { Vorzeichen2 = 1 }, "y");
var z = m.Add("Step", new { Zeit = 30, Endwert = -0.5 }, "z");
var u = m.Add("Sum", new { Vorzeichen2 = 1 });
var g = m.Add(1 / ((4 * s + 1) * (1.5 * s + 1) * (0.5 * s + 1)), "Strecke");
var rauschen = m.Add("Noise", new { Standardabweichung = 0.01, Abtastzeit = 0.02 }, "Rauschen");
var messung = m.Add("Sum", new { Vorzeichen2 = 1 }, "Messung");
m.Connect(w, e.In(0));
m.Connect(e, P); m.Chain(e, Ki, I); m.Connect(e, D);
m.Connect(P, pi.In(0)); m.Connect(I, pi.In(1)); m.Connect(pi, y.In(0)); m.Connect(D, y.In(1));
m.Connect(y, u.In(0)); m.Connect(z, u.In(1)); m.Connect(u, g.In);
m.Connect(g.Out, messung.In(0)); m.Connect(rauschen, messung.In(1)); m.Connect(messung, e.In(1));
foreach (var (block, name) in new[] { (g.Out, "x"), (y, "y"), (P, "p"), (I, "i"), (D, "d") })
    m.Connect(block, m.Add("ToWorkspace", new { Variable = name }));

Interact(() => {
    TN.Enabled = mitI;
    TV.Enabled = mitD;
    P["K"] = KR.Value;
    Ki["K"] = mitI ? KR / TN : 0;
    D["K"] = mitD ? KR * TV : 0; D["T"] = 0.2 * TV;
    rauschen["Standardabweichung"] = laut ? 0.01 : 0;
    var r = Simulate(m).Out;
    double[] t = r["x"].T, x = r["x"].Y, yy = r["y"].Y, p = r["p"].Y, i = r["i"].Y, d = r["d"].Y;
    // Kennwerte des Führungssprungs (bis zur Störung nach 30 s), Toleranz ±5 %
    var q = StepInfo(x[..3000], t[..3000], 1, 0.05);
    Subplot(2, 1, 1);
    Plot(new[] { 0.0, 60 }, new[] { 1.0, 1 }, "w", "dash", "#4a5560");
    Plot(t, x, "x", null, "#0082c8");
    Title("Regelgröße x"); Axis(0, 60, -0.1, 2);
    Subplot(2, 1, 2);
    Plot(t, yy, "y", null, "#d96a00", 3);
    Plot(t, p, "P-Anteil", null, "#0082c8", 1.5);
    if (mitI) Plot(t, i, "I-Anteil", null, "#12946a", 1.5);
    if (mitD) Plot(t, d, "D-Anteil", null, "#8a4fc7", 1.5);
    Title("Stellgröße y"); XLabel("t in s"); Axis(0, 60, -2, 4);
    Readout("Überschwingen", q.Overshoot, "%", 0);
    if (double.IsNaN(q.SettlingTime)) Readout("Ausregelzeit (±5 %)", "wird nicht erreicht"); else Readout("Ausregelzeit (±5 %)", q.SettlingTime, "s", 1);
    Readout("Regeldifferenz am Ende", 1 - x[^1], "", 2);
    Readout("Größte Stellgröße", yy.Max(), "", 1);
});
