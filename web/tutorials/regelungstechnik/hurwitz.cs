// Schneller mit Hurwitz: Koeffizienten des Nennerpolynoms einstellen, Pole und Sprungantwort vergleichen.
var a = new[] { 2.0, 4, 5, 3, 1 }.Select((v, i) => Slider($"a_{i}", -1, 10, v, "", 1)).ToArray();
var t = Linspace(0, 30, 1500);

// Hurwitz-Bedingungen bis Ordnung 4 für a_0 + a_1 s + … + a_n s^n (aufsteigende Potenzen)
(bool Stabil, (string Bedingung, bool Ok)[] Pruefungen) Hurwitz(double[] k)
{
    int n = k.Length - 1;
    double A(int i) => i < k.Length ? k[i] : 0;
    var p = new List<(string, bool)> { ("a_i > 0", k.All(c => c > 0)) };
    if (n == 3) p.Add(("a_1 a_2 − a_0 a_3 > 0", A(1) * A(2) - A(0) * A(3) > 0));
    if (n == 4) p.Add(("a_1 a_2 a_3 − a_0 a_3² − a_4 a_1² > 0", A(1) * A(2) * A(3) - A(0) * A(3) * A(3) - A(4) * A(1) * A(1) > 0));
    return (p.All(c => c.Item2), p.ToArray());
}

Interact(() => {
    var k = a.Select(s => s.Value).ToList();
    while (k.Count > 0 && Math.Abs(k[^1]) < 1e-9) k.RemoveAt(k.Count - 1);
    if (k.Count < 2) { Title("Kein Polynom in s"); Readout("Grad", "0"); return; }
    var g = Tf(new[] { k[0] != 0 ? k[0] : 1 }, Enumerable.Reverse(k).ToArray());
    var h = Hurwitz(k.ToArray());
    var p = Pole(g);
    double r = Math.Min(Math.Max(p.Max(q => q.Magnitude), 1) * 1.2, 12);
    Subplot(1, 2, 1);
    XBand(-1e6, 0, "#e9f4ea"); XLine(0); YLine(0);
    foreach (var q in p) Point(q.Real, q.Imaginary, null, "#d96a00", "x");
    Title("Pole in der s-Ebene"); XLabel("Realteil in 1/s"); Axis(-r, r * 0.6, -r, r); AxisEqual();
    Subplot(1, 2, 2);
    Plot(t, StepResponse(g, t).Y.Map(v => Math.Clamp(v, -1e6, 1e6)), null, null, "#0082c8");
    Title("Sprungantwort"); XLabel("t in s"); Axis(double.NaN, double.NaN, -1, 3);
    Readout("Hurwitz", h.Stabil ? "stabil" : "nicht stabil", h.Stabil);
    foreach (var c in h.Pruefungen) Readout(c.Bedingung, c.Ok ? "erfüllt" : "verletzt", c.Ok);
});
