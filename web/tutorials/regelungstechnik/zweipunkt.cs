// Zweipunktregler: Schaltdifferenz, Leistungsüberschuss und Totzeit bestimmen Schwankung und Schalthäufigkeit.
var strecken = new Dictionary<string, double[]> { ["P-T1 (2 s)"] = new[] { 2.0 }, ["P-T3 (1, 3, 6 s)"] = new[] { 1.0, 3, 6 } };
var strecke = Choice("Strecke", strecken.Keys.ToArray());
var sd = Slider("Schaltdifferenz x_sd", 0, 1, 0.5);
var ueber = Slider("Leistungsüberschuss", 10, 300, 100, "%", 0);
var tot = Slider("Totzeit", 0, 2, 0, "s", 1);
string Fmt(double v, int n) => v.ToString("F" + n).Replace('.', ',');

Interact(() => {
    var zk = strecken[strecke];
    double ymax = 1 + ueber / 100, ende = zk.Length > 1 ? 80 : 16;
    var t = Linspace(0, ende, 8001);
    var res = SimulateLoop(Lag(1, zk), new TwoPointController(0, ymax, sd), t, 1, tot);
    double[] x = res.X, y = res.Y;
    double u = 1 - sd / 2, o = 1 + sd / 2;
    bool schaltet = o < ymax;
    int mitte = t.Length / 2;
    var ein = Enumerable.Range(mitte + 1, t.Length - mitte - 1).Where(k => y[k] > y[k - 1]).ToList();
    var rest = x[mitte..];
    int anlauf = Array.FindIndex(x, q => q >= 1);
    var formel = zk.Length == 1 && tot == 0 && sd > 0 && schaltet ? TwoPointTimes(zk[0], ymax, 0, u, o) : ((double On, double Off)?)null;
    // Schaltspiele aus dem Abstand der Einschaltpunkte
    double? dauer = ein.Count > 1 ? (t[ein[^1]] - t[ein[0]]) / (ein.Count - 1) : null;
    Subplot(2, 1, 1);
    Band(u, o, "#e9f4ea");
    Plot(new[] { 0, ende }, new[] { 1.0, 1 }, "w", "dash", "#4a5560");
    Plot(t, x, "x", null, "#0082c8");
    Title("Regelgröße x"); Axis(0, ende, 0, Math.Max(2, x.Max() * 1.05));
    Subplot(2, 1, 2);
    Plot(t, y, null, "stairs", "#d96a00");
    Title("Stellgröße y"); XLabel("t in s"); Axis(0, ende, -0.2, 4.2);
    if (schaltet) Readout("Schwankung ΔX", rest.Max() - rest.Min(), "", 2); else Readout("Schwankung ΔX", "Heizung zu schwach, sie schaltet nie ab");
    if (dauer is double dd) Readout("Dauer eines Schaltspiels", dd < 0.05 ? "fast null, der Schalter rattert" : $"{Fmt(dd, 2)} s", dd >= 0.05);
    else Readout("Dauer eines Schaltspiels", "–");
    if (anlauf < 0) Readout("Anlaufzeit", "–"); else Readout("Anlaufzeit", t[anlauf], "s", 1);
    if (formel is var (on, off)) Readout("Formel: t_ein und t_aus", $"{Fmt(on, 2)} s und {Fmt(off, 2)} s");
});
