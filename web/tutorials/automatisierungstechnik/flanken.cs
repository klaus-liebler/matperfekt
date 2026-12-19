// Flankenauswertung: Alle 2 s steht ein Teil 0,4 s lang in der Lichtschranke. Der Grundschritt des Modells ist der SPS-Zyklus.
var TZ = Slider("Zykluszeit", 2, 1000, 10, "ms", 0, log: true);
const double Takt = 2, Dauer = 0.4;

// n := n + x in jedem Zyklus: Summe mit dem Wert aus dem letzten Zyklus
void Zaehler(Model m, BlockRef x, double tz, string name) {
    var plus = m.Add("Sum", new { Vorzeichen2 = 1 }, "plus_" + name);
    var alt = m.Add("UnitDelay", new { Abtastzeit = tz, Anfangswert = 0 }, "alt_" + name);
    m.Connect(x, plus.In(0)); m.Connect(alt, plus.In(1)); m.Chain(plus, alt);
    m.Connect(plus, m.Add("ToWorkspace", new { Variable = name }));
}
SimRun sim = null; double tz = 0;
void Neu() {
    tz = TZ / 1000;
    var m = new Model(double.PositiveInfinity, tz);
    var b6 = m.Add("Pulse", new { Amplitude = 1, Periode = Takt, Breite_Prozent = 100 * Dauer / Takt, Verzoegerung = 1 }, "B6");
    var trig = m.Add("EdgeDetect", new { Flanke = 0 }, "R_TRIG");
    m.Chain(b6, trig);
    Zaehler(m, b6, tz, "falsch"); Zaehler(m, trig, tz, "richtig");
    m.Connect(b6, m.Add("ToWorkspace", new { Variable = "b6" })); m.Connect(trig, m.Add("ToWorkspace", new { Variable = "flanke" }));
    sim = Start(m);
}

const string Tinte = "#1d252c";
Scene(new { width = 800, height = 210, background = "white", objects = new object[] {
    new { type = "group", children = Enumerable.Range(-3, 8).Select(i => (object)new { type = "rect", x = $"360 + 120*(mod(t - 1, 2) + {2 * i})", y = 92, w = 48, h = 38, r = 3, fill = "#d9a441", stroke = Tinte }).ToArray() },
    new { type = "rect", x = -200, y = 130, w = 1200, h = 14, fill = "#5f6b76", stroke = Tinte },
    new { type = "line", x1 = 408, y1 = 50, x2 = 408, y2 = 128, stroke = "b6 > 0.5 ? '#c23b3b' : '#f0a0a0'", lineWidth = 3, dash = new[] { 6, 5 } },
    new { type = "rect", x = 388, y = 26, w = 40, h = 24, r = 3, fill = "b6 > 0.5 ? '#ffd23f' : '#f3f6f8'", stroke = Tinte },
    new { type = "text", x = 436, y = 43, text = "Lichtschranke B6 = {b6:0}", size = 15, bold = true, fill = Tinte },
    new { type = "text", x = 230, y = 184, text = "ohne Flanke: {falsch:0}", size = 22, bold = true, align = "center", fill = "#b3261e" },
    new { type = "text", x = 585, y = 184, text = "mit Flanke: {richtig:0}", size = 22, bold = true, align = "center", fill = "#08703a" },
} }).Show(1.1);
var strip = Strip("Zeitdiagramm (oben B6, unten die erkannte Flanke)", 6, new[] { "B6", "Flanke" }, new[] { "#0082c8", "#12946a" }, -0.2, 2.2, styles: new[] { "stairs", "stairs" });
void Anfang() { Neu(); strip.Clear(); }
Button("Neu beginnen", Anfang);
Neu();

Live(dt => {
    if (Math.Abs(tz - TZ / 1000) > 1e-9) Anfang();
    sim.Advance(dt);
    // jeden Zyklus zeichnen, sonst gingen die kurzen Impulse von R_TRIG verloren
    for (int k = 0; k < sim.T.Length; k++) strip.Add(sim.T[k], 1.1 + 0.8 * sim.Out["b6"][k], 0.8 * sim.Out["flanke"][k]);
    if (sim.T.Length == 0 && sim.Time == 0) { Readout("Teile an der Lichtschranke", 0, "", 0); return; }
    double t = sim.Time, falsch = sim["falsch"], richtig = sim["richtig"];
    int teile = t < 1 ? 0 : (int)Math.Floor((t - 1) / Takt + 1e-9) + 1;
    foreach (var (n, v) in new[] { ("t", t), ("b6", sim["b6"]), ("falsch", falsch), ("richtig", richtig) }) Signal(n, v);
    Readout("Teile an der Lichtschranke", teile, "", 0);
    Readout("Zähler ohne Flanke", falsch, "", 0, falsch == teile);
    Readout("Zähler mit Flanke", richtig, "", 0, richtig == teile);
    Readout("Zyklen je Teil", Dauer / tz, "", tz > 0.1 ? 1 : 0);
});
