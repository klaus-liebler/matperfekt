// Bode-Diagramm zusammensetzen: Glieder in Reihe addieren sich im Bode-Diagramm; Geraden als Näherung.
var anP = Toggle("P-Glied"); var anI = Toggle("I-Glied"); var anT1 = Toggle("P-T1", true); var anPD = Toggle("PD-Glied"); var anT2 = Toggle("P-T2");
var asym = Toggle("Geraden zeigen", true);
var K = Slider("Verstärkung P-Glied", 0.1, 100, 10, "", 1, log: true);
var w1 = Slider("Eckfrequenz P-T1", 0.01, 100, 1, "1/s", 2, log: true);
var w2 = Slider("Eckfrequenz PD-Glied", 0.01, 100, 10, "1/s", 2, log: true);
var w3 = Slider("Eckfrequenz P-T2", 0.01, 100, 10, "1/s", 2, log: true);
var d = Slider("Dämpfung P-T2", 0.05, 1.5, 0.5);
var ws = Logspace(-2, 2, 400);
// Geradenstücke mit einem Knick um n·20 dB je Dekade; die Phase dreht über zwei Dekaden
(double[] A, double[] P) Knick(double e, int n) => (ws.Map(q => 20 * n * Math.Max(Math.Log10(q / e), 0)), ws.Map(q => 45 * n * Math.Clamp(Math.Log10(q / e) + 1, 0, 2)));

Interact(() => {
    K.Enabled = anP; w1.Enabled = anT1; w2.Enabled = anPD; w3.Enabled = d.Enabled = anT2;
    var teile = new List<(string Name, string Farbe, Tf G, (double[] A, double[] P) Gerade)>();
    if (anP) teile.Add(("P", "#5f6b76", Tf(new[] { K.Value }, new[] { 1.0 }), (ws.Map(_ => 20 * Math.Log10(K)), ws.Map(_ => 0))));
    if (anI) teile.Add(("I", "#12946a", Tf(new[] { 1.0 }, new[] { 1.0, 0 }), (ws.Map(q => -20 * Math.Log10(q)), ws.Map(_ => -90))));
    if (anT1) teile.Add(("P-T1", "#0082c8", Tf(new[] { 1.0 }, new[] { 1 / w1, 1 }), Knick(w1, -1)));
    if (anPD) teile.Add(("PD", "#d96a00", Tf(new[] { 1 / w2, 1 }, new[] { 1.0 }), Knick(w2, 1)));
    if (anT2) teile.Add(("P-T2", "#8a4fc7", Tf(new[] { 1.0 }, new[] { 1 / (w3 * w3), 2 * d / w3, 1 }), Knick(w3, -2)));
    var echt = teile.Select(q => BodeResponse(q.G, ws)).ToList();
    double[] Summe(IEnumerable<double[]> v) => ws.Select((_, i) => v.Sum(q => q[i])).ToArray();
    for (int k = 0; k < 2; k++) {
        Subplot(2, 1, k + 1);
        var v = echt.Select(r => k == 1 ? r.PhaseDeg : r.MagDb).ToList();
        if (teile.Count > 1) for (int j = 0; j < teile.Count; j++) Plot(ws, v[j], teile[j].Name, null, teile[j].Farbe, 1.4);
        Plot(ws, teile.Count > 0 ? Summe(v) : ws.Map(_ => 0), "gesamt", null, "#1d252c", 2.6);
        if (asym) Plot(ws, teile.Count > 0 ? Summe(teile.Select(q => k == 1 ? q.Gerade.P : q.Gerade.A)) : ws.Map(_ => 0), "Geraden", "dash", "#1d252c", 1.3);
        Labels(xscale: "log");
        if (k == 0) { Title("Amplitude in dB"); Axis(0.01, 100, -80, 80); }
        else { Title("Phase in Grad"); XLabel("ω in 1/s"); Axis(0.01, 100, -290, 110); }
    }
    Readout("Reihenschaltung aus", teile.Count > 0 ? string.Join(" · ", teile.Select(q => q.Name)) : "nichts");
});
