// Statische Kennlinie des Abflusses (Torricelli) und ihre Tangente im Arbeitspunkt
const double k = 20; // Abfluss in cm³/s bei 1 cm Füllstand
double Q(double h) => k * Math.Sqrt(Math.Max(0, h));
var dh = Slider("Abweichung Δh", -8, 10, 3, "cm", 1);
var ap = Handle("Arbeitspunkt", 9, Q(9), "#d96a00");
(ap.XMin, ap.XMax) = (0.5, 19);
var h = Linspace(0, 20, 401);

Interact(() => {
    double h0 = Math.Round(ap.X, 1), q0 = Q(h0), K = k / (2 * Math.Sqrt(h0));
    (ap.X, ap.Y) = (h0, q0);
    double h1 = Math.Clamp(h0 + dh, 0, 20), d = h1 - h0, echt = Q(h1), linear = q0 + K * d;
    double fehler = 100 * (linear - echt) / Math.Max(echt, 1);
    // Bereich, in dem die Tangente höchstens 5 % falsch liegt
    var gut = h.Where(x => x > 0 && Math.Abs(q0 + K * (x - h0) - Q(x)) <= 0.05 * Q(x)).ToArray();
    XBand(gut.Min(), gut.Max(), "#e9f4ea");
    Plot(h, h.Map(Q), "Kennlinie q = k·√h", null, "#0082c8", 2.5);
    Plot(h, h.Map(x => q0 + K * (x - h0)), "Tangente", "dash", "#d96a00");
    Plot(new[] { h1, h1 }, new[] { echt, linear }, "Fehler", null, "#b3261e", 4);
    Point(h1, echt, null, "#0082c8");
    Draw(ap, "Arbeitspunkt");
    Title("Abfluss q in cm³/s"); XLabel("Füllstand h in cm"); Axis(0, 20, 0, 110);
    Readout("Arbeitspunkt", $"h_0 = {Decimal(h0, 1)} cm, q_0 = {Decimal(q0, 1)} cm³/s");
    Readout("Verstärkung K", K, "cm²/s", 2);
    Readout("Δq nach Tangente", K * d, "cm³/s", 1);
    Readout("Δq wirklich", echt - q0, "cm³/s", 1);
    Readout("Fehler der Tangente", fehler, "%", 1, Math.Abs(fehler) <= 5);
    Readout("Höchstens 5 % Fehler", $"{Decimal(gut.Min(), 1)} bis {Decimal(gut.Max(), 1)} cm");
});
