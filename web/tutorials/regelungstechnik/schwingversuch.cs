// Schwingversuch nach Ziegler und Nichols: K_PR bis zur Dauerschwingung erhöhen, Periode mit den Griffen messen, Tabelle anwenden.
string Beschreibe(Tuning r) => $"K_PR = {Fmt(r.KP, 2)}{(double.IsFinite(r.TN) ? $", T_N = {Fmt(r.TN, 1)} s" : "")}{(r.TV > 0 ? $", T_V = {Fmt(r.TV, 1)} s" : "")}";
string Fmt(double v, int n) => v.ToString("F" + n).Replace('.', ',');
const double Ende = 50;
var KR = Slider("K_PR im Versuch", 0.5, 40, 4, "", 2, log: true);
var typ = Choice("Reglertyp", new[] { "P", "PI", "PID" }, "PID");
var zufall = new Random();
double[] zk = { 1, 2, 3 };
double[] krit = null;
var ga = Handle("a", 10, 2.2); var gb = Handle("b", 14, 2.2);
foreach (var h in new[] { ga, gb }) (h.XMin, h.XMax) = (0, Ende);
Button("Werte übernehmen", () => krit = new[] { KR.Value, Math.Max(Math.Abs(gb.X - ga.X), 0.1) });
Button("Neue Strecke", () => { zk = new[] { 1.0, 2, 3 }.Map(m => m * (0.4 + 1.2 * zufall.NextDouble())); krit = null; });
var t = Linspace(0, Ende, 5001);

Interact(() => {
    var plant = Lag(1, zk);
    var x = SimulateLoop(plant, new PidController(KR), t, 1).X;
    double v = KR / UltimateGain(plant)[0];
    string zustand = v < 0.97 ? "klingt ab, K_PR erhöhen" : v > 1.03 ? "klingt auf, K_PR verringern" : "Dauerschwingung";
    var r = krit == null ? null : ZieglerNicholsOscillation(typ, krit[0], krit[1]);
    ga.Y = gb.Y = 2.2;
    Subplot(2, 1, 1);
    XLine(ga.X); XLine(gb.X);
    Plot(new[] { 0, Ende }, new[] { 1.0, 1 }, "w", "dash", "#4a5560");
    Plot(t, x, "x", null, "#0082c8");
    Draw(ga); Draw(gb);
    Title("Schwingversuch: Regelgröße x"); Axis(0, Ende, -0.5, 2.5);
    Subplot(2, 1, 2);
    if (r != null) {
        var erg = SimulateLoop(plant, r.Controller(), t, _ => 1, inputDisturbance: s => s >= Ende / 2 ? -0.5 : 0);
        Plot(new[] { 0, Ende }, new[] { 1.0, 1 }, "w", "dash", "#4a5560");
        Plot(t, erg.X, "x", null, "#0082c8");
        Title($"{typ}-Regler aus der Tabelle, Störung nach der Hälfte der Zeit");
    } else Title("Ergebnis erscheint nach „Werte übernehmen“");
    XLabel("t in s"); Axis(0, Ende, -0.2, 2.2);
    Readout("Schwingung", zustand, zustand == "Dauerschwingung");
    Readout("Abstand der Griffe", Math.Abs(gb.X - ga.X), "s", 1);
    if (r != null) {
        Readout("K_krit und T_krit", $"{Fmt(krit[0], 1)} und {Fmt(krit[1], 1)} s");
        Readout($"{typ}-Regler", Beschreibe(r));
    }
});
