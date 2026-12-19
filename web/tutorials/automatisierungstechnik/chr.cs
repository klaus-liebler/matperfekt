// Einstellregeln nach Chien, Hrones und Reswick an der Druckstrecke (K_S = 0,05 bar/%, P-T3 mit 6 s, 2 s, 1 s)
const double KS = 0.05, Ende = 120;
var art = Choice("Reglertyp", new[] { "P", "PI", "PID" }, "PI");
var ziel = Choice("Ziel", "Führung", "Störung");
var verlauf = Choice("Verlauf", "aperiodisch", "20 % Überschwingen");
var fein = Slider("Feinjustage: Faktor für K_P", 0.3, 3, 1, "", 2);
var s = Tf("s");
var G = KS / ((6 * s + 1) * (2 * s + 1) * (s + 1));
var tangente = InflectionTangent(G);

// Tabelle: K_P in T_B/(K_S·T_E), T_N, T_V. Spalten: Störung aperiodisch, Führung aperiodisch, Störung 20 %, Führung 20 %
(double KP, double TN, double TV) Chr(string typ, double TE, double TB, int c) {
    double k = TB / (KS * TE);
    return typ switch {
        "P" => (new[] { 0.3, 0.3, 0.7, 0.7 }[c] * k, double.PositiveInfinity, 0),
        "PI" => (new[] { 0.6, 0.35, 0.7, 0.6 }[c] * k, new[] { 4 * TE, 1.2 * TB, 2.3 * TE, TB }[c], 0),
        _ => (new[] { 0.95, 0.6, 1.2, 0.95 }[c] * k, new[] { 2.4 * TE, TB, 2 * TE, 1.35 * TB }[c], new[] { 0.42, 0.5, 0.42, 0.47 }[c] * TE),
    };
}

// Sollwertsprung um 1 bar, nach der Hälfte der Zeit ein Leck von 10 %; gerechnet mit Abweichungen vom Arbeitspunkt
var m = new Model(Ende, 0.02);
var w = m.Add("Step", new { Zeit = 0, Endwert = 1 }, "w");
var e = m.Add("Sum", new { Vorzeichen2 = -1 }, "e");
var regler = m.Add("PIDT1", new { Struktur = 1 }, "Regler");
var leck = m.Add("Step", new { Zeit = Ende / 2, Endwert = -10 }, "Leck");
var summe = m.Add("Sum", new { Vorzeichen2 = 1 });
var strecke = m.Add(G, "Druckstrecke");
m.Connect(w, e.In(0)); m.Chain(e, regler); m.Connect(regler, summe.In(0)); m.Connect(leck, summe.In(1)); m.Connect(summe, strecke.In); m.Connect(strecke.Out, e.In(1));
m.Connect(strecke.Out, m.Add("ToWorkspace", new { Variable = "x" })); m.Connect(regler, m.Add("ToWorkspace", new { Variable = "y" }));

Interact(() => {
    var (KP, TN, TV) = Chr(art, tangente.TE, tangente.TB, 2 * verlauf.Index + (ziel == "Führung" ? 1 : 0));
    KP *= fein;
    bool mitI = double.IsFinite(TN);
    regler["Kp"] = KP; regler["I_aktiv"] = mitI; regler["Tn"] = mitI ? TN : 1;
    regler["D_aktiv"] = TV > 0; regler["Tv"] = TV; regler["T1"] = Math.Max(0.02, TV / 5);
    var r = Simulate(m).Out;
    var t = r["x"].T; var x = r["x"].Y; int halb = t.Length / 2;
    Subplot(2, 1, 1);
    Band(0.95, 1.05, "#e9f4ea"); XLine(Ende / 2, "Leck 10 %");
    Plot(new[] { 0.0, Ende }, new[] { 1.0, 1 }, "w", "dash", "#4a5560");
    Plot(t, x, "x", null, "#0082c8");
    Title("Druckänderung in bar"); Axis(0, Ende, 0, 1.9);
    Subplot(2, 1, 2);
    XLine(Ende / 2, null);
    Plot(t, r["y"].Y, null, null, "#d96a00");
    Title("Änderung der Stellgröße in %"); XLabel("t in s"); Axis(0, Ende, -20, 200);
    int aus = Array.FindLastIndex(x[..halb], q => Math.Abs(q - 1) > 0.05) + 1;
    double ueber = Math.Max(0, 100 * (x[..halb].Max() - 1));
    Readout("Strecke", $"T_E = {Decimal(tangente.TE, 1)} s, T_B = {Decimal(tangente.TB, 1)} s");
    Readout("K_P", KP, "%/bar", 0);
    if (mitI) Readout("T_N", TN, "s", 1);
    if (TV > 0) Readout("T_V", TV, "s", 2);
    Readout("Überschwingen", ueber, "%", 0);
    if (aus < halb) Readout("Ausgeregelt nach", t[aus], "s", 0); else Readout("Ausgeregelt nach", mitI ? "dauert länger als 60 s" : "nie, P-Regler");
    Readout("Druckeinbruch durch das Leck", x[halb] - x[halb..].Min(), "bar", 2);
});
