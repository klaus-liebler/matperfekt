// Pole verraten das Verhalten: Pol (und Nullstelle) in der s-Ebene ziehen, die Sprungantwort folgt.
string Polynom(double[] p) {
    var teile = p.Select((c, i) => (c, n: p.Length - 1 - i)).Where(q => Math.Abs(q.c) >= 1e-9).Select(q => {
        double a = Math.Abs(q.c);
        string s = q.n == 0 ? "" : "s" + (q.n > 1 ? "⁰¹²³⁴⁵⁶⁷⁸⁹"[q.n].ToString() : "");
        string zahl = q.n > 0 && Math.Abs(a - 1) < 1e-9 ? "" : a.ToString("0.##").Replace('.', ',');
        return $"{(q.c < 0 ? "−" : "+")} {zahl}{s}";
    }).ToList();
    return teile.Count == 0 ? "0" : string.Join(" ", teile).TrimStart('+', ' ');
}
string Klammer(string p) => p.Contains(' ') ? $"({p})" : p;
var mit = Toggle("Nullstelle");
var doppel = Choice("Pole", "Polpaar", "einzelner reeller Pol");
var pol = Handle("p", -0.5, 1.5, "#d96a00");
(pol.XMin, pol.XMax, pol.YMin, pol.YMax) = (-3, 1, 0, 3);
var null0 = Handle("n", -1, 0, "#0082c8");
(null0.XMin, null0.XMax) = (-3, 1.5);
double Rund(double v) => Math.Round(v * 20) / 20;
var t = Linspace(0, 15, 1000);

Interact(() => {
    double re = Rund(pol.X), im = Rund(pol.Y), n = Rund(null0.X);
    if (n == 0) n = 0.05;
    bool eins = doppel != "Polpaar";
    double oben = eins ? 0 : im;
    double[] den = eins ? new[] { 1, -re } : new[] { 1, -2 * re, re * re + im * im };
    double K = Math.Abs(den[^1]) > 0 ? Math.Abs(den[^1]) : 1;
    var g = Tf(mit ? new[] { -K / n, K } : new[] { K }, den);
    var v = StepResponse(g, t).Y;
    string art = re < 0 ? "stabil" : re > 0 ? "instabil" : oben != 0 ? "Dauerschwingung" : "integrierend";
    (pol.X, pol.Y, null0.X, null0.Y) = (re, oben, n, 0);
    Subplot(1, 2, 1);
    XBand(-1e6, 0, "#e9f4ea"); XLine(0); YLine(0);
    Point(re, -oben, null, "#d96a00", "x", "Pole");
    if (!eins) Point(re, oben, null, "#d96a00", "x");
    Draw(pol);
    if (mit) Draw(null0);
    Title("s-Ebene"); XLabel("Realteil in 1/s"); Axis(-3.2, 1.5, -3.2, 3.2); AxisEqual();
    Subplot(1, 2, 2);
    Plot(t, v, null, null, "#0082c8");
    if (re < 0) YLine(1, "Endwert");
    Title("Sprungantwort"); XLabel("t in s"); Axis(0, 15, -1, 3);
    Readout("Verhalten", art, re < 0);
    Readout("Schwingt", oben != 0 ? "ja" : "nein");
    Readout("G(s)", $"{Klammer(Polynom(g.Num))} / {Klammer(Polynom(g.Den))}");
    if (!eins && re < 0) Readout("Dämpfung d", -re / Math.Sqrt(re * re + im * im), "", 2);
});
