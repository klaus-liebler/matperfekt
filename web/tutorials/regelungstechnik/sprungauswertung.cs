// Sprungantwort auswerten: Die Messung kommt von einer Strecke 3. oder 4. Ordnung mit verschiedenen Zeitkonstanten.
// Modelle: Wendetangente nach Küpfmüller (P-T1 mit Totzeit T_E), P-Tn nach Strejc (n gleiche Zeitkonstanten, n aus
// T_E/T_B), Ormanns (P-T2 aus t30 und t70) oder 63 % (P-T1). Die Griffe im Diagramm ziehen.
var zufall = new Random();
double Rausch() => Math.Sqrt(-2 * Math.Log(1 - zufall.NextDouble())) * Math.Cos(2 * Math.PI * zufall.NextDouble());
string[] Verfahren = { "Wendetangente (Küpfmüller)", "P-Tn (Strejc)", "Ormanns (P-T2)", "63 % (P-T1)" };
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
// Strejc-Tabelle: Wendetangente des P-Tn 1/(Ts+1)^n, in Vielfachen von T. Wendepunkt bei t = (n−1)T.
double Fak(int k) => k < 2 ? 1 : k * Fak(k - 1);
(double TE, double TB) Tabelle(int n)
{
    if (n == 1) return (0, 1);
    double tw = n - 1, steig = Math.Pow(tw, n - 1) * Math.Exp(-tw) / Fak(n - 1);
    double yw = 1 - Math.Exp(-tw) * Enumerable.Range(0, n).Sum(k => Math.Pow(tw, k) / Fak(k));
    return (tw - yw / steig, 1 / steig);
}
var strejc = Enumerable.Range(1, 10).Select(Tabelle).ToArray();
// Größtes n, dessen T_E/T_B höchstens das gemessene ist; der Rest von T_E wird zur Totzeit T_t
(int n, double T, double Tt) Strejc(double TE, double TB)
{
    double v = TE / TB;
    int n = 1;
    while (n < strejc.Length && strejc[n].TE / strejc[n].TB <= v) n++;
    double T = TB / strejc[n - 1].TB;
    return (n, T, Math.Max(0, TE - strejc[n - 1].TE * T));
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
    t = Linspace(0, 4 * summe, 700);
    rein = StepResponse(Strecke(KP * Watt, zk), t).Y.Map(q => Start + q);
    stoer = t.Map(_ => 0.006 * KP * Watt * Rausch());
    (ga.X, gb.X, g30.X, g70.X, gT.X) = (0.15 * summe, 1.3 * summe, 0.5 * summe, 1.2 * summe, 0.9 * summe);
    foreach (var h in new[] { ga, gb, g30, g70, gT }) (h.XMin, h.XMax) = (0, t[^1]);
}
NeueStrecke(new[] { 8.0, 5, 3, 1.5 }, 0.14);
// Neue Strecke: 3 oder 4 verschiedene Zeitkonstanten zwischen 1 und 10 s
Button("Neue Strecke", () => NeueStrecke(Enumerable.Range(0, 3 + zufall.Next(2)).Select(_ => 1 + 9 * zufall.NextDouble()).OrderByDescending(x => x).ToArray(), 0.08 + 0.12 * zufall.NextDouble()));
var mitModell = Toggle("Modell einzeichnen", true);
var vergleich = Toggle("Alle Modelle vergleichen", false);
var mitRauschen = Toggle("Messrauschen", true);
var verraten = Toggle("Wahre Strecke verraten", false);

Interact(() => {
    double dv = KP * Watt;
    gb.X = Math.Max(gb.X, ga.X + 0.02 * t[^1]);
    Plot(t, mitRauschen ? Map(rein, stoer, (a, b) => a + b) : rein, "Messung", null, "#0082c8");
    YLine(Start); YLine(Start + dv);
    Readout("K_P", KP, "K/W", 3);
    if (verraten) Readout("Wahre Strecke", $"{zk.Length}. Ordnung, T = {string.Join(" / ", zk.Select(x => x.ToString("0.0")))} s", true);
    double TE = ga.X, TB = gb.X - ga.X;
    // Modelle aus der Stellung der Griffe
    double[] Antwort(Tf g) => StepResponse(g, t).Y.Map(q => Start + q);
    double[] Kuepfmueller() { var g = Strecke(dv, new[] { TB }); g.InputDelay = TE; return Antwort(g); }
    double[] PTn() { var (n, T, Tt) = Strejc(TE, TB); var g = Strecke(dv, Enumerable.Repeat(T, n).ToArray()); g.InputDelay = Tt; return Antwort(g); }
    double[] PT2() { var T = g70.X > 0 ? Ormanns(g30.X, g70.X) : null; return T == null || T.Min() <= 0 ? null : Antwort(Strecke(dv, T)); }
    double[] PT1() => Antwort(Strecke(dv, new[] { Math.Max(gT.X, 0.01) }));
    double Fehler(double[] m) => 100 * Math.Sqrt(m.Select((x, i) => (x - rein[i]) * (x - rein[i])).Sum() / t.Length) / dv;

    double[] modell = null;
    void Marke(Handle h, double anteil, string text) {
        double y = Start + anteil * dv;
        h.Y = y;
        Plot(new[] { 0, h.X, h.X }, new[] { y, y, Start }, null, "dash", "#5f6b76", 1.3);
        Point(0, y, text, "#5f6b76");
        Draw(h);
    }
    if (verfahren == Verfahren[0] || verfahren == Verfahren[1]) {
        (ga.Y, gb.Y) = (Start, Start + dv);
        Plot(new[] { ga.X, gb.X }, new[] { Start, Start + dv }, "Ihre Tangente", null, "#d96a00");
        Draw(ga); Draw(gb);
        Readout("T_E", TE, "s", 1);
        Readout("T_B", TB, "s", 1);
        var ziel = InflectionTangent(rein, t, Start + dv);
        bool ok = Math.Abs(TE - ziel.TE) < 0.05 * (ziel.TE + ziel.TB) && Math.Abs(TB - ziel.TB) < 0.1 * ziel.TB;
        Readout("Ihre Tangente", ok ? "sitzt" : "berührt den Wendepunkt noch nicht", ok);
        if (verfahren == Verfahren[0]) modell = Kuepfmueller();
        else {
            var (n, T, Tt) = Strejc(TE, TB);
            Readout("T_E/T_B", TE / TB, "", 3);
            Readout($"Tabelle n = {n}", strejc[n - 1].TE / strejc[n - 1].TB, "", 3);
            if (n < strejc.Length) Readout($"Tabelle n = {n + 1}", strejc[n].TE / strejc[n].TB, "", 3);
            Readout("n", n, "", 0);
            Readout("T = T_B/(T_B/T)_n", T, "s", 2);
            Readout("Resttotzeit T_t", Tt, "s", 2);
            modell = PTn();
        }
    } else if (verfahren == Verfahren[2]) {
        Marke(g30, 0.3, "30 %");
        Marke(g70, 0.7, "70 %");
        var T = g70.X > 0 ? Ormanns(g30.X, g70.X) : null;
        Readout("t_30", g30.X, "s", 1);
        Readout("t_70", g70.X, "s", 1);
        if (T == null || T.Min() <= 0) Readout("Ergebnis", "vermutlich kein P-T2", false);
        else {
            Readout("T_1", T[0], "s", 1);
            Readout("T_2", T[1], "s", 1);
            modell = PT2();
        }
    } else {
        Marke(gT, 1 - Math.Exp(-1), "63 %");
        Readout("T", Math.Max(gT.X, 0.01), "s", 1);
        modell = PT1();
    }
    if (vergleich) {
        // Jedes Modell aus den Griffen, die gerade stehen (Tangente, 30/70 %, 63 %)
        foreach (var (name, m, farbe) in new[] { ("Küpfmüller", Kuepfmueller(), "#12946a"), ("P-Tn (Strejc)", PTn(), "#8a4fbf"), ("Ormanns", PT2(), "#c23b3b"), ("P-T1 (63 %)", PT1(), "#8c7a00") }) {
            if (m == null) { Readout($"Fehler {name}", "kein Modell", false); continue; }
            Plot(t, m, name, null, farbe);
            Readout($"Fehler {name}", Fehler(m), "%", 1);
        }
    } else if (modell != null && mitModell) {
        Plot(t, modell, "Modell", null, "#12946a");
        Readout("Mittlerer Modellfehler", Fehler(modell), "%", 1);
    }
    Title("Ofen in °C, Sprung um 500 W"); XLabel("t in s"); Axis(0, t[^1]);
});
