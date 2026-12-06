// Zweipunktregler: Schaltdifferenz, Leistungsüberschuss und Totzeit bestimmen Schwankung und Schalthäufigkeit.
var strecken = new Dictionary<string, double[]> { ["P-T1 (2 s)"] = new[] { 2.0 }, ["P-T3 (1, 3, 6 s)"] = new[] { 1.0, 3, 6 } };
var strecke = Choice("Strecke", strecken.Keys.ToArray());
var sd = Slider("Schaltdifferenz x_sd", 0, 1, 0.5);
var ueber = Slider("Leistungsüberschuss", 10, 300, 100, "%", 0);
var tot = Slider("Totzeit", 0, 2, 0, "s", 1);
string Fmt(double v, int n) => v.ToString("F" + n).Replace('.', ',');
var s = Tf("s");
// Ein- und Ausschaltdauer an einem P-T1 mit Zeitkonstante T: x läuft zwischen den Schaltpunkten exponentiell auf xMax bzw. 0 zu
(double Ein, double Aus) Schaltzeiten(double T, double xMax, double xUnten, double xOben) =>
    (T * Math.Log((xMax - xUnten) / (xMax - xOben)), T * Math.Log(xOben / xUnten));

Interact(() => {
    var zk = strecken[strecke];
    double ymax = 1 + ueber / 100, ende = zk.Length > 1 ? 80 : 16;
    // Zweipunktregler = Relais mit Hysterese: ein bei e ≥ x_sd/2, aus bei e ≤ −x_sd/2
    var m = new Model(ende, ende / 8000);
    var w = m.Add("Constant", new { Wert = 1 }, "w");
    var e = m.Add("Sum", new { Vorzeichen2 = -1 }, "e");
    var regler = m.Add("Relay", new { Ein_ab = sd / 2, Aus_ab = -sd / 2, Wert_Ein = ymax, Wert_Aus = 0 }, "Zweipunktregler");
    var totzeit = m.Add("TransportDelay", new { Totzeit = tot.Value }, "Totzeit");
    var g = m.Add(1 / zk.Aggregate((Tf)1, (p, T) => p * (T * s + 1)), "Strecke");
    m.Connect(w, e.In(0)); m.Chain(e, regler, totzeit, g.In); m.Connect(g.Out, e.In(1));
    m.Connect(g.Out, m.Add("ToWorkspace", new { Variable = "x" }));
    m.Connect(regler, m.Add("ToWorkspace", new { Variable = "y" }));
    var r = Simulate(m);
    double[] t = r.Out["x"].T, x = r.Out["x"].Y, y = r.Out["y"].Y;
    double u = 1 - sd / 2, o = 1 + sd / 2;
    bool schaltet = o < ymax;
    int mitte = t.Length / 2;
    var ein = Enumerable.Range(mitte + 1, t.Length - mitte - 1).Where(k => y[k] > y[k - 1]).ToList();
    var rest = x[mitte..];
    int anlauf = Array.FindIndex(x, q => q >= 1);
    var formel = zk.Length == 1 && tot == 0 && sd > 0 && schaltet ? Schaltzeiten(zk[0], ymax, u, o) : ((double On, double Off)?)null;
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
