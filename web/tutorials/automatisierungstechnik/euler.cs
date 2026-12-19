// Euler-Verfahren wie in der SPS: ein P-T1, gerechnet einmal je Zyklus, im Vergleich mit der exakten Lösung
var TZ = Slider("Zykluszeit T_Z", 0.1, 12, 2, "s", 1);
var T = Slider("Zeitkonstante T", 1, 10, 5, "s", 1);
var schritte = Toggle("Steigung je Zyklus zeigen", true);
const double K = 1, Ende = 50;

Interact(() => {
    // Genau das rechnet die SPS in jedem Zyklus
    var t = new List<double>(); var x = new List<double>();
    double wert = 0;
    for (double zeit = 0; zeit <= Ende + 1e-9; zeit += TZ) {
        t.Add(zeit); x.Add(wert);
        double u = 1;
        wert = wert + TZ / T * (K * u - wert);
    }
    double Exakt(double q) => K * (1 - Math.Exp(-q / T));
    var fein = Linspace(0, Ende, 500);
    double fehler = t.Zip(x, (a, b) => Math.Abs(b - Exakt(a))).Max();
    double faktor = 1 - TZ / T;
    YLine(1);
    Plot(fein, fein.Map(Exakt), "exakte Lösung", null, "#0082c8", 2.5);
    Plot(t.ToArray(), x.ToArray(), "Ausgang der SPS", "stairs", "#d96a00");
    if (schritte) Plot(t.ToArray(), x.ToArray(), "Steigung je Zyklus", "dash", "#12946a", 1.2);
    Title("Sprungantwort eines P-T1"); XLabel("t in s");
    double grenze = Math.Max(1.3, Math.Min(5, 1.1 * x.Max()));
    Axis(0, Ende, faktor < -1 - 1e-9 ? 1 - grenze : -0.1, grenze);
    bool genau = TZ <= T / 10 + 1e-9;
    Readout("T_Z/T", TZ / T, "", 2, genau);
    if (fehler < 10) Readout("Größter Fehler", 100 * fehler, "%", 1); else Readout("Größter Fehler", "über alle Grenzen");
    Readout("Urteil", genau ? "genau genug" : faktor > 1e-9 ? "stabil, aber ungenau" : faktor > -1e-9 ? "in einem Schritt am Ziel" : faktor > -1 + 1e-9 ? "stabil, schwingt über" : faktor > -1 - 1e-9 ? "Dauerschwingung" : "instabil", faktor > -1 + 1e-9);
    Readout("Rechenschritte", t.Count - 1, "", 0);
});
