// Vom Kennwertpaar T_E, T_B zum Modell: Totzeit + P-T1 im Vergleich mit dem Original
var strecken = new Dictionary<string, double[]> {
    ["P-T2 (6 s, 3 s)"] = new[] { 6.0, 3 }, ["Druckstrecke, P-T3 (6 s, 2 s, 1 s)"] = new[] { 6.0, 2, 1 }, ["P-T6 (sechsmal 2 s)"] = new[] { 2.0, 2, 2, 2, 2, 2 } };
var wahl = Choice("Original", strecken.Keys.ToArray(), "Druckstrecke, P-T3 (6 s, 2 s, 1 s)");
var Tt = Slider("Totzeit T_t des Modells", 0, 10, 0, "s", 2);
var T = Slider("Zeitkonstante T des Modells", 1, 25, 5, "s", 1);
var s = Tf("s");
var t = Linspace(0, 60, 601);
double[] orig = null; double TE = 0, TB = 0; string aktuell = "";
void Laden() {
    if (aktuell == wahl) return;
    aktuell = wahl;
    var g = 1 / strecken[wahl].Aggregate((Tf)1, (p, q) => p * (q * s + 1));
    orig = StepResponse(g, t).Y;
    var w = InflectionTangent(g);
    (TE, TB) = (w.TE, w.TB);
}
double[] Modell(double tt, double tz) => t.Map(q => q <= tt ? 0 : 1 - Math.Exp(-(q - tt) / tz));
double Fehler(double tt, double tz) => 100 * Math.Sqrt(Modell(tt, tz).Zip(orig, (a, b) => (a - b) * (a - b)).Sum() / Array.FindIndex(orig, q => q > 0.99));
Button("Werte aus der Wendetangente", () => { Laden(); Tt.Value = TE; T.Value = TB; });
Button("Kleinsten Fehler suchen", () => {
    Laden();
    var (a, b) = (TE, TB);
    // Suche auf einem Raster, das jedes Mal enger wird
    for (double breite = TB / 2; breite > 0.02; breite *= 0.6) {
        var (a0, b0) = (a, b);
        (a, b) = (from i in Enumerable.Range(-4, 9) from j in Enumerable.Range(-4, 9)
                  let p = (A: Math.Max(0, a0 + i * breite / 4), B: Math.Max(0.5, b0 + j * breite / 4)) orderby Fehler(p.A, p.B) select p).First();
    }
    Tt.Value = a; T.Value = b;
});

Interact(() => {
    Laden();
    var mod = Modell(Tt, T);
    Subplot(3, 1, new[] { 1, 2 });
    Fill(t, orig, mod, "#fbe3cf");
    Plot(t, orig, "Original", null, "#0082c8", 2.5);
    Plot(t, mod, "Totzeit + P-T1", null, "#d96a00");
    Plot(new[] { TE, TE + TB }, new[] { 0.0, 1 }, "Wendetangente", "dash", "#8b969e", 1.3);
    Title("Sprungantwort"); Axis(0, 60, 0, 1.15);
    Subplot(3, 1, 3);
    Plot(t, Map(mod, orig, (a, b) => 100 * (a - b)), null, null, "#b3261e");
    YLine(0);
    Title("Modell minus Original in %"); XLabel("t in s"); Axis(0, 60, -30, 30);
    Readout("Wendetangente", $"T_E = {Decimal(TE, 2)} s, T_B = {Decimal(TB, 1)} s");
    Readout("Mittlerer Fehler", Fehler(Tt, T), "%", 1, Fehler(Tt, T) < 3);
    Readout("Mit T_E und T_B", Fehler(TE, TB), "%", 1);
});
