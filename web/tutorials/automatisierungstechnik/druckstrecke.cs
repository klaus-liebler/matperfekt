// Übung: verrauschte Sprungantwort der Druckstrecke von Hand auswerten (Kompressor von 40 % auf 60 %)
const double DY = 20;
var zufall = new Random();
double Normal() => Math.Sqrt(-2 * Math.Log(1 - zufall.NextDouble())) * Math.Cos(2 * Math.PI * zufall.NextDouble());
var s = Tf("s");
var t = Linspace(-5, 50, 551);
double[] rein = null, messung = null; double KS = 0, start = 0; double wTE = 0, wTB = 0;
var gA = Handle("Anfangswert", -4, 1.5, "#12946a"); var gE = Handle("Endwert", 43, 3.3, "#12946a");
var ga = Handle("a", 4, 2, "#d96a00"); var gb = Handle("b", 25, 3, "#d96a00");
(ga.XMin, ga.XMax, gb.XMin, gb.XMax) = (0, 45, 1, 50);
void Neu(double k, double t1, double t2, double t3, double anfang) {
    (KS, start) = (k, anfang);
    var g = k * DY / ((t1 * s + 1) * (t2 * s + 1) * (t3 * s + 1));
    var pos = Linspace(0, 50, 501);
    var y = StepResponse(g, pos).Y;
    rein = Enumerable.Repeat(0.0, 50).Concat(y).Select(q => start + q).ToArray();
    messung = rein.Map(q => q + 0.012 * Normal());
    var w = InflectionTangent(g);
    (wTE, wTB) = (w.TE, w.TB);
    (gA.Y, gE.Y, ga.X, gb.X) = (start - 0.2, start + k * DY + 0.25, 4, 25);
}
Neu(0.05, 6, 2, 1, 2);
Button("Andere Messung", () => Neu(0.03 + 0.04 * zufall.NextDouble(), 4 + 4 * zufall.NextDouble(), 1.5 + 2 * zufall.NextDouble(), 0.5 + zufall.NextDouble(), 1.5 + zufall.NextDouble()));

Interact(() => {
    (gA.X, gE.X) = (-4, 48);
    gb.X = Math.Max(gb.X, ga.X + 1);
    (ga.Y, gb.Y) = (gA.Y, gE.Y);
    Plot(new[] { -5.0, 50 }, new[] { gA.Y, gA.Y }, null, "dash", "#12946a", 1.3);
    Plot(new[] { -5.0, 50 }, new[] { gE.Y, gE.Y }, null, "dash", "#12946a", 1.3);
    XLine(0, "Sprung 40 % auf 60 %");
    Plot(t, messung, "Druck, gemessen", null, "#0082c8", 1.5);
    Plot(new[] { ga.X, gb.X }, new[] { gA.Y, gE.Y }, "Ihre Tangente", null, "#d96a00");
    Draw(gA, "Anfang"); Draw(gE, "Ende"); Draw(ga); Draw(gb);
    Title("Druck in bar"); XLabel("t in s"); Axis(-5, 50, start - 0.4, start + KS * DY + 0.4);
    double dx = gE.Y - gA.Y, K = dx / DY, TE = ga.X, TB = gb.X - ga.X;
    Readout("Δx", dx, "bar", 2);
    Readout("K_S = Δx/Δy", K, "bar/%", 3, Math.Abs(K - KS) < 0.05 * KS);
    Readout("T_E", TE, "s", 1, Math.Abs(TE - wTE) < 0.6);
    Readout("T_B", TB, "s", 1, Math.Abs(TB - wTB) < 0.1 * wTB);
    Readout("T_B/T_E", TB / Math.Max(TE, 0.1), "", 1);
});
