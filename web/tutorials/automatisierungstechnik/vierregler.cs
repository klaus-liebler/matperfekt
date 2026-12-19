// P, I, PI und PID an derselben Druckstrecke: Sollwertsprung auf 2 bar, nach 60 s ein Leck von 20 %
const double Ende = 120, W = 2;
var einstellungen = new (string Name, double KP, double KI, double KD, string Farbe, Toggle An)[] {
    ("P", 60, 0, 0, "#12946a", Toggle("P", true)),
    ("I", 0, 1.1, 0, "#8a4fbf", Toggle("I", true)),
    ("PI", 50, 5.5, 0, "#0082c8", Toggle("PI", true)),
    ("PID", 100, 11, 130, "#d96a00", Toggle("PID", true)),
};
var s = Tf("s");
var m = new Model(Ende, 0.02);
var w = m.Add("Constant", new { Wert = W }, "w");
var e = m.Add("Sum", new { Vorzeichen2 = -1 }, "e");
// Parallelform: Kp + Ki/s + Kd·s
var regler = m.Add("PIDT1", new { Struktur = 0, Kp = 1, Ki = 1, Kd = 0, T1 = 0.2 }, "Regler");
var leck = m.Add("Step", new { Zeit = Ende / 2, Endwert = -20 }, "Leck");
var summe = m.Add("Sum", new { Vorzeichen2 = 1 });
var strecke = m.Add(0.05 / ((6 * s + 1) * (2 * s + 1) * (s + 1)), "Druckstrecke");
m.Connect(w, e.In(0)); m.Chain(e, regler); m.Connect(regler, summe.In(0)); m.Connect(leck, summe.In(1)); m.Connect(summe, strecke.In);
m.Connect(strecke.Out, e.In(1));
m.Connect(strecke.Out, m.Add("ToWorkspace", new { Variable = "x" })); m.Connect(regler, m.Add("ToWorkspace", new { Variable = "y" }));

Interact(() => {
    var laeufe = einstellungen.Where(r => r.An).Select(r => {
        regler["Kp"] = r.KP; regler["Ki"] = r.KI; regler["Kd"] = r.KD;
        var o = Simulate(m).Out;
        return (r.Name, r.Farbe, T: o["x"].T, X: o["x"].Y, Y: o["y"].Y);
    }).ToList();
    Subplot(2, 1, 1);
    Band(0.95 * W, 1.05 * W, "#e9f4ea"); XLine(Ende / 2, "Leck");
    Plot(new[] { 0.0, Ende }, new[] { W, W }, "w", "dash", "#4a5560");
    foreach (var r in laeufe) Plot(r.T, r.X, r.Name, null, r.Farbe);
    Title("Druck in bar"); Axis(0, Ende, 0, 2.9);
    Subplot(2, 1, 2);
    XLine(Ende / 2, null);
    foreach (var r in laeufe) Plot(r.T, r.Y, r.Name, null, r.Farbe);
    Title("Stellgröße in %"); XLabel("t in s"); Axis(0, Ende, 0, 220);
    foreach (var r in laeufe) {
        int halb = r.T.Length / 2;
        int aus = Array.FindLastIndex(r.X[..halb], q => Math.Abs(q - W) > 0.05 * W) + 1;
        double ueber = Math.Max(0, 100 * (r.X.Max() - W) / W), rest = W - r.X[^1];
        Readout($"{r.Name}: Überschwingen, ausgeregelt, Rest", $"{Decimal(ueber, 0)} %, {(aus < halb ? Decimal(r.T[aus], 0) + " s" : "nie")}, {Decimal(rest, 2)} bar", Math.Abs(rest) < 0.05);
    }
    if (laeufe.Count == 0) Readout("Auswahl", "kein Regler gewählt");
});
