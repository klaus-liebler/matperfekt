// PID-Regler im Regelkreis: Führungssprung, nach 30 s eine Störung; Anteile des Reglers und Messrauschen.
var KR = Slider("K_PR", 0.2, 12, 2.5, "", 1);
var TN = Slider("Nachstellzeit T_N", 1, 20, 5, "s", 1);
var TV = Slider("Vorhaltzeit T_V", 0.1, 4, 1, "s", 1);
var mitI = Toggle("I-Anteil");
var mitD = Toggle("D-Anteil");
var laut = Toggle("Messrauschen");
var t = Linspace(0, 60, 3001);
double dt = t[1];
var zufall = new Random();
var rauschen = t.Map(_ => 0.02 * (zufall.NextDouble() + zufall.NextDouble() + zufall.NextDouble() - 1.5));

Interact(() => {
    TN.Enabled = mitI;
    TV.Enabled = mitD;
    var r = new PidController(KR, mitI ? TN : double.PositiveInfinity, mitD ? TV : 0);
    double[] p = new double[t.Length], i = new double[t.Length], d = new double[t.Length];
    var res = SimulateLoop(Lag(1, 4, 1.5, 0.5), r, t, _ => 1, inputDisturbance: s => s >= 30 ? -0.5 : 0,
        noise: s => laut ? rauschen[(int)Math.Round(s / dt)] : 0, onStep: k => (p[k], i[k], d[k]) = (r.P, r.I, r.D));
    var q = ControlQuality(t[..1500], res.X[..1500], 1, 0, 0.05);
    Subplot(2, 1, 1);
    Plot(new[] { 0.0, 60 }, new[] { 1.0, 1 }, "w", "dash", "#4a5560");
    Plot(t, res.X, "x", null, "#0082c8");
    Title("Regelgröße x"); Axis(0, 60, -0.1, 2);
    Subplot(2, 1, 2);
    Plot(t, res.Y, "y", null, "#d96a00", 3);
    Plot(t, p, "P-Anteil", null, "#0082c8", 1.5);
    if (mitI) Plot(t, i, "I-Anteil", null, "#12946a", 1.5);
    if (mitD) Plot(t, d, "D-Anteil", null, "#8a4fc7", 1.5);
    Title("Stellgröße y"); XLabel("t in s"); Axis(0, 60, -2, 4);
    Readout("Überschwingen", 100 * Math.Max(q.Overshoot, 0), "%", 0);
    if (double.IsNaN(q.SettlingTime)) Readout("Ausregelzeit (±5 %)", "wird nicht erreicht"); else Readout("Ausregelzeit (±5 %)", q.SettlingTime, "s", 1);
    Readout("Regeldifferenz am Ende", 1 - res.X[^1], "", 2);
    Readout("Größte Stellgröße", res.Y.Max(), "", 1);
});
