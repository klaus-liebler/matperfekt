// Kennlinie eines Ventilators aufnehmen: Spannung einstellen, Volumenstrom ablesen, Wertepaare notieren, linearen Bereich wählen.
var zufall = new Random();
double Rausch() => Math.Sqrt(-2 * Math.Log(1 - zufall.NextDouble())) * Math.Cos(2 * Math.PI * zufall.NextDouble());
// Wahre Kennlinie: flacher Anlauf, linearer Bereich, technische Grenze
double[] KU = { 0.0, 1.2, 2.2, 7.5, 8.6, 10 }, KX = { 0.0, 4, 35, 262, 290, 295 };
double Ventilator(double u) => Interp1(KU, KX, Math.Clamp(u, 0, 10));

// Versuchsaufbau als Blöcke: Spannung, Kennlinie, Trägheit des Ventilators (P-T1, 0,9 s), Messrauschen
var m = new Model(double.PositiveInfinity, 0.01);
var spannung = m.Add("Constant", new { Wert = 0 }, "Spannung");
var messung = m.Add("Sum", new { Vorzeichen2 = 1 }, "Messgeraet");
m.Chain(spannung, m.Add("Lookup", new { X = KU, Y = KX }, "Kennlinie"), m.Add("PT1", new { K = 1, T = 0.9 }, "Ventilator"), messung);
m.Connect(m.Add("Noise", new { Standardabweichung = 1, Abtastzeit = 0.05 }, "Rauschen"), messung.In(1));
m.Connect(messung, m.Add("ToWorkspace", new { Variable = "x" }));
var sim = Start(m);

var schrieb = Strip("Messgerät: Volumenstrom in m³/h", 15, new[] { "Volumenstrom" }, new[] { "#0082c8" }, -10, 320);
var u = Slider("Spannung am Ventilator", 0, 10, 0, "V", 1);
double x = 0;
var punkte = new List<(double U, double X)>();
Button("Wertepaar notieren", () => punkte.Add((u, x)));
Button("Automatisch messen", () => punkte = Linspace(0, 10, 21).Select(q => (q, Ventilator(q) + 2 * Rausch())).ToList());
Button("Löschen", () => punkte.Clear());
var von = Slider("Linearer Bereich von", 0, 9, 2, "V", 1);
var bis = Slider("bis", 1, 10, 8, "V", 1);

Live(dt => {
    spannung["Wert"] = u.Value;
    sim.Advance(dt);
    x = sim["x"];
    schrieb.Add(sim.Time, x);
});

Interact(() => {
    double lo = von, hi = Math.Max(bis, lo + 0.1);
    var gut = punkte.Where(p => p.U >= lo && p.U <= hi).ToList();
    XBand(lo, hi, "#e9f4ea");
    foreach (var (q, p) in punkte) Point(q, p, null, "#0082c8");
    Title("Kennlinie in m³/h"); XLabel("Spannung in V"); Axis(0, 10.2, -10, 320);
    Readout("Wertepaare", $"{punkte.Count}");
    if (gut.Select(p => p.U).Distinct().Count() >= 2) {
        double mu = gut.Average(p => p.U), mx = gut.Average(p => p.X);
        double m = gut.Sum(p => (p.U - mu) * (p.X - mx)) / gut.Sum(p => (p.U - mu) * (p.U - mu));
        double Gerade(double q) => mx + m * (q - mu);
        Plot(new[] { lo, hi }, new[] { Gerade(lo), Gerade(hi) }, null, null, "#d96a00");
        double rest = gut.Max(p => Math.Abs(Gerade(p.U) - p.X));
        Readout("K_P je Volt", m, "m³/h", 1);
        Readout("Größte Abweichung von der Geraden", rest, "m³/h", 1, rest < 10);
    }
});
