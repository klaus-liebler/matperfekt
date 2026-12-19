// Schwingversuch nach Ziegler und Nichols am geschlossenen Kreis mit der Druckstrecke
const double Ende = 60;
var KP = Slider("K_P im Schwingversuch", 20, 350, 80, "%/bar", 0);
var TK = Slider("Ihre Schwingungsdauer T_krit", 2, 15, 4, "s", 1);
var art = Choice("Regler daraus", new[] { "P", "PI", "PID" }, "PI");
var s = Tf("s");
Model Kreis(out BlockRef regler) {
    var m = new Model(Ende, 0.01);
    var e = m.Add("Sum", new { Vorzeichen2 = -1 }, "e");
    regler = m.Add("PIDT1", new { Struktur = 1, Kp = 80, I_aktiv = 0, D_aktiv = 0 }, "Regler");
    var strecke = m.Add(0.05 / ((6 * s + 1) * (2 * s + 1) * (s + 1)), "Druckstrecke");
    m.Connect(m.Add("Step", new { Zeit = 0, Endwert = 1 }, "w"), e.In(0)); m.Chain(e, regler, strecke.In); m.Connect(strecke.Out, e.In(1));
    m.Connect(strecke.Out, m.Add("ToWorkspace", new { Variable = "x" }));
    return m;
}
var versuch = Kreis(out var rv); var ergebnis = Kreis(out var re);

Interact(() => {
    rv["Kp"] = KP.Value;
    var v = Simulate(versuch).Out["x"];
    // Scheitel der Schwingung um den Mittelwert K/(1 + K)
    double mitte = 0.05 * KP / (1 + 0.05 * KP);
    var gipfel = Enumerable.Range(1, v.Y.Length - 2).Where(i => v.Y[i] >= v.Y[i - 1] && v.Y[i] > v.Y[i + 1] && v.Y[i] > mitte + 1e-3).ToList();
    double? abnahme = gipfel.Count >= 3 ? (v.Y[gipfel[2]] - mitte) / (v.Y[gipfel[1]] - mitte) : null;
    double? dauer = gipfel.Count >= 3 ? (v.T[gipfel[^1]] - v.T[gipfel[1]]) / (gipfel.Count - 2) : null;
    bool krit = abnahme is double a && Math.Abs(a - 1) < 0.05;
    Subplot(2, 1, 1);
    Plot(v.T, v.Y, null, null, krit ? "#12946a" : "#0082c8");
    Title(krit ? "Schwingversuch: Dauerschwingung" : "Schwingversuch mit P-Regler"); Axis(0, Ende, -1, 3);

    double kp = art == "P" ? 0.5 * KP : art == "PI" ? 0.45 * KP : 0.6 * KP;
    double tn = art == "PI" ? 0.85 * TK : 0.5 * TK, tv = 0.12 * TK;
    re["Kp"] = kp; re["I_aktiv"] = art != "P"; re["Tn"] = tn; re["D_aktiv"] = art == "PID"; re["Tv"] = tv; re["T1"] = tv / 5;
    Subplot(2, 1, 2);
    YLine(1, "w");
    var x = Simulate(ergebnis).Out["x"];
    Plot(x.T, x.Y, null, null, "#d96a00");
    Title($"{art}-Regler mit Ihren Werten"); XLabel("t in s"); Axis(0, Ende, -0.2, 2.2);

    Readout("Amplitude von Schwingung zu Schwingung", abnahme is double q ? $"{Decimal(100 * (q - 1), 0)} %" : "klingt sofort ab");
    Readout("K_krit", krit ? $"gefunden: {Decimal(KP, 0)} %/bar" : abnahme > 1 ? "überschritten, der Kreis ist instabil" : "noch nicht erreicht", krit);
    Readout("T_krit", TK, "s", 1, krit && dauer is double T && Math.Abs(T - TK) < 0.05 * T);
    Readout("Reglerwerte", $"K_P = {Decimal(kp, 0)} %/bar{(art != "P" ? $", T_N = {Decimal(tn, 1)} s" : "")}{(art == "PID" ? $", T_V = {Decimal(tv, 2)} s" : "")}");
    Readout("Überschwingen", Math.Max(0, 100 * (x.Y.Max() - (art == "P" ? 0.05 * kp / (1 + 0.05 * kp) : 1))), "%", 0);
});
