// Wendetangentenverfahren von Hand: zwei Griffe legen die Tangente, dazu Messrauschen und die Auswertung des Rechners
var rauschen = Slider("Messrauschen", 0, 5, 0.5, "%", 1);
var steigung = Toggle("Steigung der Messung zeigen", false);
var rechner = Toggle("Auswertung des Rechners zeigen", false);
var zufall = new Random(3);
double Normal() => Math.Sqrt(-2 * Math.Log(1 - zufall.NextDouble())) * Math.Cos(2 * Math.PI * zufall.NextDouble());
var s = Tf("s");
var t = Linspace(0, 50, 501);
double[] rein = null, stoer = null;
var ga = Handle("a", 1, 0, "#d96a00"); var gb = Handle("b", 25, 1, "#d96a00");
foreach (var g in new[] { ga, gb }) (g.XMin, g.XMax) = (0, 50);
void Neu(double t1, double t2, double t3) {
    rein = StepResponse(1 / ((t1 * s + 1) * (t2 * s + 1) * (t3 * s + 1)), t).Y;
    stoer = t.Map(_ => Normal());
    (ga.X, gb.X) = (1, 25);
}
Neu(6, 4, 2);
Button("Neue Strecke", () => Neu(4 + 5 * zufall.NextDouble(), 2 + 3 * zufall.NextDouble(), 1 + 2 * zufall.NextDouble()));

Interact(() => {
    gb.X = Math.Max(gb.X, ga.X + 1);
    (ga.Y, gb.Y) = (0, 1);
    var x = Map(rein, stoer, (a, b) => a + rauschen / 100 * b);
    double TE = ga.X, TB = gb.X - ga.X;
    var wahr = InflectionTangent(rein, t, 1);
    if (steigung) Subplot(2, 1, 1);
    Plot(t, x, "Messung", null, "#0082c8");
    Plot(new[] { ga.X, gb.X }, new[] { 0.0, 1 }, "Ihre Tangente", null, "#d96a00");
    YLine(0); YLine(1, "Endwert");
    if (rechner) Plot(new[] { wahr.TE, wahr.TE + wahr.TB }, new[] { 0.0, 1 }, "Rechner, geglättet", "dash", "#12946a", 2);
    Draw(ga); Draw(gb);
    Title("Sprungantwort, auf den Endwert bezogen"); XLabel("t in s"); Axis(0, 50, -0.15, 1.2);
    if (steigung) {
        Subplot(2, 1, 2);
        Plot(t[1..], t[1..].Select((q, i) => (x[i + 1] - x[i]) / (t[i + 1] - t[i])).ToArray(), "Steigung von Messpunkt zu Messpunkt", null, "#8a4fbf", 1.2);
        int wende = Enumerable.Range(1, t.Length - 1).MaxBy(i => rein[i] - rein[i - 1]);
        XLine(t[wende], "Wendepunkt");
        Title("dx/dt in 1/s"); XLabel("t in s"); Axis(0, 50);
    }
    bool ok = Math.Abs(TE - wahr.TE) < 0.04 * (wahr.TE + wahr.TB) && Math.Abs(TB - wahr.TB) < 0.1 * wahr.TB;
    Readout("T_E", TE, "s", 1);
    Readout("T_B", TB, "s", 1);
    Readout("T_B/T_E", TB / Math.Max(TE, 0.01), "", 1);
    Readout("Ihre Tangente", ok ? "sitzt" : "berührt den Wendepunkt noch nicht", ok);
    if (rechner) Readout("Rechner", $"T_E = {Decimal(wahr.TE, 1)} s, T_B = {Decimal(wahr.TB, 1)} s");
});
