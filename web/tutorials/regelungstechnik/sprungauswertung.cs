// Sprungantwort auswerten: Wendetangente (T_E, T_B), Ormanns (P-T2) oder 63 % (P-T1). Die Griffe im Diagramm ziehen.
var zufall = new Random();
double Rausch() => Math.Sqrt(-2 * Math.Log(1 - zufall.NextDouble())) * Math.Cos(2 * Math.PI * zufall.NextDouble());
string[] Verfahren = { "Wendetangente", "Ormanns (P-T2)", "63 % (P-T1)" };
var s = Tf("s");
// Strecke K/((T1 s + 1)(T2 s + 1)…)
Tf Strecke(double k, double[] zeiten) => k / zeiten.Aggregate((Tf)1, (g, T) => g * (T * s + 1));
// Zeitkonstanten eines P-T2 nach Ormanns aus den Zeiten bei 30 % und 70 %; null, wenn es kein P-T2 ist
double[] Ormanns(double t30, double t70)
{
    double r = 0.45 - t30 / t70;
    if (!(r >= 0)) return null;
    double t1 = 0.5 * (t70 / 1.2 + (t30 + t70) / 0.6 * Math.Sqrt(r));
    return new[] { t1, t70 / 1.2 - t1 };
}
var verfahren = Choice("Verfahren", Verfahren);
const double Start = 110, Watt = 500;
double[] zk = null, t = null, rein = null, stoer = null;
double KP = 0;
// Griffe: a, b für die Tangente, t30 und t70 für Ormanns, T für 63 %
var ga = Handle("a", 0, Start, "#d96a00"); var gb = Handle("b", 0, Start, "#d96a00");
var g30 = Handle("t30", 0, Start, "#d96a00"); var g70 = Handle("t70", 0, Start, "#d96a00"); var gT = Handle("T", 0, Start, "#d96a00");

void NeueStrecke(double[] zeiten, double beiwert) {
    (zk, KP) = (zeiten, beiwert);
    double summe = zk.Sum();
    t = Linspace(0, 6.5 * summe, 700);
    rein = StepResponse(Strecke(KP * Watt, zk), t).Y.Map(q => Start + q);
    stoer = t.Map(_ => 0.006 * KP * Watt * Rausch());
    (ga.X, gb.X, g30.X, g70.X, gT.X) = (0.3 * summe, 2.4 * summe, 0.5 * summe, 1.5 * summe, 0.7 * summe);
    foreach (var h in new[] { ga, gb, g30, g70, gT }) (h.XMin, h.XMax) = (0, t[^1]);
}
NeueStrecke(new[] { 4.0, 3, 1.5 }, 0.14);
Button("Neue Strecke", () => NeueStrecke(Enumerable.Range(0, 1 + zufall.Next(4)).Select(_ => 1 + 7 * zufall.NextDouble()).ToArray(), 0.08 + 0.12 * zufall.NextDouble()));
var mitModell = Toggle("Modell einzeichnen", true);
var mitRauschen = Toggle("Messrauschen", true);

Interact(() => {
    double dv = KP * Watt;
    gb.X = Math.Max(gb.X, ga.X + 0.02 * t[^1]);
    Plot(t, mitRauschen ? Map(rein, stoer, (a, b) => a + b) : rein, "Messung", null, "#0082c8");
    YLine(Start); YLine(Start + dv);
    Readout("K_P", KP, "K/W", 3);
    double[] modell = null;
    void Marke(Handle h, double anteil, string text) {
        double y = Start + anteil * dv;
        h.Y = y;
        Plot(new[] { 0, h.X, h.X }, new[] { y, y, Start }, null, "dash", "#5f6b76", 1.3);
        Point(0, y, text, "#5f6b76");
        Draw(h);
    }
    if (verfahren == Verfahren[0]) {
        double TE = ga.X, TB = gb.X - ga.X;
        (ga.Y, gb.Y) = (Start, Start + dv);
        Plot(new[] { ga.X, gb.X }, new[] { Start, Start + dv }, "Ihre Tangente", null, "#d96a00");
        Draw(ga); Draw(gb);
        Readout("T_E", TE, "s", 1);
        Readout("T_B", TB, "s", 1);
        if (zk.Length == 1) Readout("Ihre Tangente", "kein Wendepunkt, Verfahren passt nicht", false);
        else {
            var ziel = InflectionTangent(rein, t, Start + dv);
            bool ok = Math.Abs(TE - ziel.TE) < 0.05 * (ziel.TE + ziel.TB) && Math.Abs(TB - ziel.TB) < 0.1 * ziel.TB;
            Readout("Ihre Tangente", ok ? "sitzt" : "berührt den Wendepunkt noch nicht", ok);
        }
        modell = t.Map(x => Start + (x > TE ? dv * (1 - Math.Exp(-(x - TE) / TB)) : 0));
    } else if (verfahren == Verfahren[1]) {
        Marke(g30, 0.3, "30 %");
        Marke(g70, 0.7, "70 %");
        var T = g70.X > 0 ? Ormanns(g30.X, g70.X) : null;
        Readout("t_30", g30.X, "s", 1);
        Readout("t_70", g70.X, "s", 1);
        if (T == null || T.Min() <= 0) Readout("Ergebnis", "vermutlich kein P-T2", false);
        else {
            Readout("T_1", T[0], "s", 1);
            Readout("T_2", T[1], "s", 1);
            modell = StepResponse(Strecke(dv, T), t).Y.Map(q => Start + q);
        }
    } else {
        Marke(gT, 1 - Math.Exp(-1), "63 %");
        double T = Math.Max(gT.X, 0.01);
        Readout("T", T, "s", 1);
        modell = t.Map(x => Start + dv * (1 - Math.Exp(-x / T)));
    }
    if (modell != null && mitModell) {
        Plot(t, modell, "Modell", null, "#12946a");
        double q = modell.Select((m, i) => (m - rein[i]) * (m - rein[i])).Sum() / t.Length;
        Readout("Mittlerer Modellfehler", 100 * Math.Sqrt(q) / dv, "%", 1);
    }
    Title("Ofen in °C, Sprung um 500 W"); XLabel("t in s"); Axis(0, t[^1]);
});
