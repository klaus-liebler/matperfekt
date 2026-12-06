// Linearisieren im Kennlinienfeld einer Pumpe: Arbeitspunkt ziehen, Änderungen von Drehzahl und Druck vorgeben.
const double P0 = 65, Nenn = 2580; // p = P0·(n/Nenn)² − V²
double Druck(double n, double V) => P0 * Math.Pow(n / Nenn, 2) - V * V;
var dn = Slider("Drehzahländerung Δn", -800, 800, 100, "1/min", 0);
var dp = Slider("Druckänderung Δp", -20, 20, 0, "kPa", 1);
var ap = Handle("Arbeitspunkt", 4, 50);
(ap.XMin, ap.XMax, ap.YMin, ap.YMax) = (1, 9, 5, 70);
var V = Linspace(0, 10, 200);
(double[] X, double[] Y) Kurve(double n) { var x = V.Where(q => Druck(n, q) >= 0).ToArray(); return (x, x.Map(q => Druck(n, q))); }
const string Hell = "#9ccbe6", X = "#0082c8", Y = "#d96a00";

Interact(() => {
    double V0 = ap.X, p0 = ap.Y;
    double n0 = Nenn * Math.Sqrt((p0 + V0 * V0) / P0);
    double Kp = -1 / (2 * V0);
    double Kn = P0 * n0 / (Nenn * Nenn * V0);
    double pNeu = p0 + dp;
    double echt = Math.Sqrt(Math.Max(P0 * Math.Pow((n0 + dn) / Nenn, 2) - pNeu, 0));
    double linear = V0 + Kn * dn + Kp * dp;
    foreach (var n in new[] { 1000, 1400, 1800, 2200, 2600, 3000 }) {
        var (x, y) = Kurve(n);
        Plot(x, y, null, null, Hell, 1.4);
        Point(0, Druck(n, 0), $"{n} 1/min", Hell);
    }
    var (kx, ky) = Kurve(n0);
    Plot(kx, ky, "Kennlinie", null, X);
    Plot(new[] { V0 - 2, V0 + 2 }, new[] { p0 - 2 / Kp, p0 + 2 / Kp }, "Tangente", null, Y);
    Point(echt, pNeu, null, X, "s", "neu laut Kennfeld");
    Point(linear, pNeu, null, Y, label: "neu laut linearem Modell");
    Draw(ap);
    Title("Druckdifferenz in kPa"); XLabel("Volumenstrom in m³/h"); Axis(0, 10, 0, 100);
    double fehler = 100 * Math.Abs(linear - echt) / Math.Max(echt, 0.1);
    Readout("Arbeitspunkt", $"{V0:F1} m³/h, {p0:F0} kPa, {n0:F0} 1/min".Replace('.', ','));
    Readout("K_n je 100 1/min", 100 * Kn, "m³/h", 2);
    Readout("K_p je kPa", Kp, "m³/h", 2);
    Readout("Fehler", fehler, "%", 1, fehler < 10);
});
