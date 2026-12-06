// Schwingversuch nach Ziegler und Nichols: K_PR bis zur Dauerschwingung erhöhen, Periode mit den Griffen messen, Tabelle anwenden.
string Fmt(double v, int n) => v.ToString("F" + n).Replace('.', ',');
const double Ende = 50;
var KR = Slider("K_PR im Versuch", 0.5, 40, 4, "", 2, log: true);
var typ = Choice("Reglertyp", new[] { "P", "PI", "PID" }, "PID");
var zufall = new Random();
var s = Tf("s");
double[] zk = { 1, 2, 3 };
double[] krit = null;
var ga = Handle("a", 10, 2.2); var gb = Handle("b", 14, 2.2);
foreach (var h in new[] { ga, gb }) (h.XMin, h.XMax) = (0, Ende);
Button("Werte übernehmen", () => krit = new[] { KR.Value, Math.Max(Math.Abs(gb.X - ga.X), 0.1) });
Button("Neue Strecke", () => { zk = new[] { 1.0, 2, 3 }.Map(m => m * (0.4 + 1.2 * zufall.NextDouble())); krit = null; });

// Einstellregel nach Ziegler und Nichols (Schwingversuch): K_PR, T_N, T_V aus K_krit und T_krit
(double KP, double TN, double TV) Tabelle(string art, double k, double t) => art switch
{
    "P" => (0.5 * k, double.PositiveInfinity, 0),
    "PI" => (0.46 * k, 0.85 * t, 0),
    _ => (0.59 * k, 0.5 * t, 0.13 * t),
};

// Regelkreis: Sollwertsprung, nach der Hälfte der Zeit eine Störung am Eingang der Strecke; PIDT1-Regler
Model Kreis(Tf strecke, double kp, double tn, double tv, double stoerung)
{
    var m = new Model(Ende, 0.01);
    var w = m.Add("Step", new { Zeit = 0, Endwert = 1 }, "w");
    var e = m.Add("Sum", new { Vorzeichen2 = -1 }, "e");
    var r = m.Add("PIDT1", new { Struktur = 1, Kp = kp, Tn = double.IsFinite(tn) ? tn : 1, I_aktiv = double.IsFinite(tn), Tv = tv, D_aktiv = tv > 0, T1 = 0.2 * tv }, "Regler");
    var z = m.Add("Step", new { Zeit = Ende / 2, Endwert = stoerung }, "z");
    var u = m.Add("Sum", new { Vorzeichen2 = 1 });
    var g = m.Add(strecke, "Strecke");
    m.Connect(w, e.In(0)); m.Connect(e, r); m.Connect(r, u.In(0)); m.Connect(z, u.In(1)); m.Connect(u, g.In); m.Connect(g.Out, e.In(1));
    m.Connect(g.Out, m.Add("ToWorkspace", new { Variable = "x" }));
    return m;
}

Interact(() => {
    var strecke = 1 / zk.Aggregate((Tf)1, (g, T) => g * (T * s + 1));
    var x = Simulate(Kreis(strecke, KR, double.PositiveInfinity, 0, 0)).Out["x"];
    double v = KR / Margin(strecke).Gm;
    string zustand = v < 0.97 ? "klingt ab, K_PR erhöhen" : v > 1.03 ? "klingt auf, K_PR verringern" : "Dauerschwingung";
    var r = krit == null ? ((double KP, double TN, double TV)?)null : Tabelle(typ, krit[0], krit[1]);
    ga.Y = gb.Y = 2.2;
    Subplot(2, 1, 1);
    XLine(ga.X); XLine(gb.X);
    Plot(new[] { 0, Ende }, new[] { 1.0, 1 }, "w", "dash", "#4a5560");
    Plot(x.T, x.Y, "x", null, "#0082c8");
    Draw(ga); Draw(gb);
    Title("Schwingversuch: Regelgröße x"); Axis(0, Ende, -0.5, 2.5);
    Subplot(2, 1, 2);
    if (r is var (kp, tn, tv)) {
        var erg = Simulate(Kreis(strecke, kp, tn, tv, -0.5)).Out["x"];
        Plot(new[] { 0, Ende }, new[] { 1.0, 1 }, "w", "dash", "#4a5560");
        Plot(erg.T, erg.Y, "x", null, "#0082c8");
        Title($"{typ}-Regler aus der Tabelle, Störung nach der Hälfte der Zeit");
    } else Title("Ergebnis erscheint nach „Werte übernehmen“");
    XLabel("t in s"); Axis(0, Ende, -0.2, 2.2);
    Readout("Schwingung", zustand, zustand == "Dauerschwingung");
    Readout("Abstand der Griffe", Math.Abs(gb.X - ga.X), "s", 1);
    if (r is var (p, n, d)) {
        Readout("K_krit und T_krit", $"{Fmt(krit[0], 1)} und {Fmt(krit[1], 1)} s");
        Readout($"{typ}-Regler", $"K_PR = {Fmt(p, 2)}{(double.IsFinite(n) ? $", T_N = {Fmt(n, 1)} s" : "")}{(d > 0 ? $", T_V = {Fmt(d, 1)} s" : "")}");
    }
});
