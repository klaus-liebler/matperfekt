// Linear oder gleichprozentig? Ventil und Heizkörper in Reihe: Die gleichprozentige Kennlinie gleicht den Heizkörper aus.
double Heizkoerper(double v, double a = 0.2) => v / (a + (1 - a) * v);
var art = Choice("Ventil", "linear", "gleichprozentig");
var hub = Slider("Hub", 0, 100, 20, "%", 0);
var x = Linspace(0, 100, 201);

Interact(() => {
    Func<double, double> f = art == "linear" ? h => h / 100 : h => Math.Pow(25, h / 100 - 1);
    double v = 100 * f(hub), q = 100 * Heizkoerper(v / 100);
    var kette = x.Map(h => 100 * Heizkoerper(f(h)));
    var steigung = Enumerable.Range(0, 160).Select(i => (kette[i + 21] - kette[i + 20]) / 0.5).ToArray();
    void Bild(int nr, string titel, string xName, double[] y, double px, double py) {
        Subplot(1, 3, nr);
        Plot(x, y, null, null, "#0082c8");
        Point(px, py, $"{py:F0} %", "#d96a00");
        Title(titel); XLabel(xName); Axis(0, 100, 0, 105);
    }
    Bild(1, "Durchfluss in %", "Hub in %", x.Map(h => 100 * f(h)), hub, v);
    Bild(2, "Wärme in %", "Durchfluss in %", x.Map(h => 100 * Heizkoerper(h / 100)), v, q);
    Bild(3, "Kette: Wärme in %", "Hub in %", kette, hub, q);
    Readout("Wärmeabgabe", q, "%", 0);
    Readout("Steilste zu flachster Stelle (10 bis 90 % Hub)", $"{steigung.Max() / steigung.Min():F1} zu 1".Replace('.', ','));
});
