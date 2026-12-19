// LZI-Prüfstand: Verstärkung, Überlagerung und Zeitverschiebung an Gliedern der Factory-in-a-Box
const double Ende = 20;
var glied = Choice("Übertragungsglied", "Kompressor (P-T1)", "Ventil mit Anschlag bei 1", "Ausfluss q = √h", "Waage mit Tara-Fehler", "Filter, der sich zusetzt");
var test = Choice("Experiment", "Verstärkung", "Überlagerung", "Zeitverschiebung");
var h1 = Slider("Sprunghöhe u_1", 0.2, 2, 0.6, "", 1);
var k = Slider("Faktor k", 1.2, 4, 2, "", 1);
var tv = Slider("Verschiebung", 1, 8, 4, "s", 1);

// Das Glied als kleines Modell: Eingang als Signalverlauf (Treppe), Ausgang v
double[] Antwort(double[] zeiten, double[] werte) {
    var m = new Model(Ende, 0.02);
    var u = m.Add("SignalEditor", new { Zeiten = zeiten, Werte = werte, Interpolation = 1 }, "u");
    var v = m.Add("ToWorkspace", new { Variable = "v" });
    if (glied.Index == 0) m.Chain(u, m.Add("PT1", new { K = 1, T = 1.5 }), v);
    else if (glied.Index == 1) m.Chain(u, m.Add("Saturation", new { Min = -1, Max = 1 }), v);
    else if (glied.Index == 2) m.Chain(u, m.Add("Sqrt"), v);
    else if (glied.Index == 3) {
        var summe = m.Add("Sum", new { Vorzeichen2 = 1 });
        m.Connect(u, summe.In(0)); m.Connect(m.Add("Constant", new { Wert = 0.3 }), summe.In(1)); m.Connect(summe, v);
    } else {
        // Durchlass nimmt mit der Zeit ab: 1 − t/25
        var mal = m.Add("Product");
        m.Connect(u, mal.In(0)); m.Connect(m.Add("Ramp", new { Steigung = -1 / 25.0, Anfangswert = 1 }), mal.In(1)); m.Connect(mal, v);
    }
    return Simulate(m).Out["v"].Y;
}
double[] Eingang(double[] t, double a, double ab, double bis) => t.Map(x => x >= ab && x < bis ? a : 0);

Interact(() => {
    k.Enabled = test == "Verstärkung"; tv.Enabled = test == "Zeitverschiebung";
    var t = Linspace(0, Ende, 1001);
    // u1: Sprung bei 1 s, zurück bei 8 s
    double[] Puls(double a, double v) => Antwort(new[] { 0, 1 + v, 8 + v }, new[] { 0, a, 0 });
    double a1 = h1;
    var v1 = Puls(a1, 0);
    double[] ist, soll, u2; string was;
    if (test == "Verstärkung") {
        ist = Puls(k * a1, 0); soll = v1.Map(x => k * x); u2 = Eingang(t, k * a1, 1, 8); was = "k·u_1";
    } else if (test == "Überlagerung") {
        // zweiter Puls von 4 s bis 12 s mit Höhe 0,8
        ist = Antwort(new[] { 0.0, 1, 4, 8, 12 }, new[] { 0, a1, a1 + 0.8, 0.8, 0 });
        soll = Map(v1, Antwort(new[] { 0.0, 4, 12 }, new[] { 0, 0.8, 0 }), (x, y) => x + y);
        u2 = Map(Eingang(t, a1, 1, 8), Eingang(t, 0.8, 4, 12), (x, y) => x + y); was = "u_1 + u_2";
    } else {
        ist = Puls(a1, tv);
        int n = (int)Math.Round(tv / 0.02);
        soll = v1.Select((_, i) => i < n ? v1[0] : v1[i - n]).ToArray();
        u2 = Eingang(t, a1, 1 + tv, 8 + tv); was = "u_1 verschoben";
    }
    // Einzelne Punkte an den Sprungstellen zählen nicht (Rundung der Zeit)
    double abw = ist.Zip(soll, (a, b) => Math.Abs(a - b)).OrderBy(x => x).ElementAt((int)(0.99 * ist.Length));
    bool ok = abw < 1e-2;
    Subplot(2, 1, 1);
    Plot(t, Eingang(t, a1, 1, 8), "u_1", null, "#0082c8");
    Plot(t, u2, was, null, "#d96a00");
    Title("Eingang"); Axis(0, Ende, -0.2, Math.Max(2, u2.Max() * 1.15));
    Subplot(2, 1, 2);
    Plot(t, soll, "so müsste ein LZI-Glied antworten", null, "#9ccbe6", 7);
    Plot(t, ist, "so antwortet dieses Glied", null, "#1d252c", 1.8);
    Title("Ausgang"); XLabel("t in s"); Axis(0, Ende, -0.2, Math.Max(2, 1.15 * Math.Max(ist.Max(), soll.Max())));
    Readout($"Prinzip „{test}“", ok ? "erfüllt" : "verletzt", ok);
    Readout("Größte Abweichung", ok ? 0 : abw, "", 2);
});
