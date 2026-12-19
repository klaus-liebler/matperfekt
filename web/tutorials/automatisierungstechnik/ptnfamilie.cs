// P-Tn-Familie: n gleiche Verzögerungen hintereinander, n = 1 … 6, mit Wendetangente der gewählten Kurve
var n = Slider("Ordnung n", 1, 6, 3, "", 0);
var T = Slider("Zeitkonstante T je Speicher", 0.5, 4, 2, "s", 1);
var summe = Toggle("Summe n·T auf 10 s festhalten", false);
const double Ende = 40;
var farben = new[] { "#0082c8", "#12946a", "#d96a00", "#8a4fbf", "#c23b3b", "#8c7a00" };
double Fak(int k) => k < 2 ? 1 : k * Fak(k - 1);
// Wendetangente von 1/(Ts+1)^n in Vielfachen von T: Wendepunkt bei (n − 1)·T
(double TE, double TB) Tangente(int k) {
    if (k == 1) return (0, 1);
    double tw = k - 1, steig = Math.Pow(tw, k - 1) * Math.Exp(-tw) / Fak(k - 1);
    double yw = 1 - Math.Exp(-tw) * Enumerable.Range(0, k).Sum(i => Math.Pow(tw, i) / Fak(i));
    return (tw - yw / steig, 1 / steig);
}

Interact(() => {
    T.Enabled = !summe;
    // Kette aus sechs P-T1; hinter jedem Glied wird abgegriffen. Bei fester Summe hat jede Kurve ihre eigene Zeitkonstante.
    int N = (int)Math.Round(n);
    for (int k = 1; k <= 6; k++) {
        double tk = summe ? 10.0 / k : T;
        var m = new Model(Ende, 0.02);
        m.Chain(m.Add("Constant", new { Wert = 1 }), m.Add("PTn", new { K = 1, Eingabe = 1, n = k, T = tk }), m.Add("ToWorkspace", new { Variable = "x" }));
        var r = Simulate(m).Out["x"];
        Plot(r.T, r.Y, $"n = {k}", null, farben[k - 1], k == N ? 3.5 : 1.2);
    }
    double tz = summe ? 10.0 / N : T;
    var (te, tb) = Tangente(N);
    double TE = te * tz, TB = tb * tz;
    Plot(new[] { TE, TE + TB }, new[] { 0.0, 1 }, "Wendetangente", "dash", "#1d252c", 1.5);
    YLine(1);
    if (N > 1) XLine(TE, "T_E");
    XLine(TE + TB, "T_E + T_B");
    Title("Sprungantworten"); XLabel("t in s"); Axis(0, Ende, 0, 1.1);
    Readout("T_E", TE, "s", 2);
    Readout("T_B", TB, "s", 2);
    if (N > 1) Readout("T_B/T_E", TB / TE, "", 1); else Readout("T_B/T_E", "keine Ersatztotzeit");
    Readout("Wendepunkt", N > 1 ? $"bei t = {Decimal((N - 1) * tz, 1)} s" : "keiner");
});
