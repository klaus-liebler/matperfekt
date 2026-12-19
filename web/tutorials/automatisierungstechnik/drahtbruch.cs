// Schließer oder Öffner: Was passiert beim Drahtbruch an Start (S1) und Stop (S0)?
var art = Choice("Stop-Taster S0", new[] { "Schließer (NO)", "Öffner (NC)" }, "Schließer (NO)");
var bruch0 = Toggle("Drahtbruch an S0 (Stop)", false);
var bruch1 = Toggle("Drahtbruch an S1 (Start)", false);
double start = 0, stop = 0;
Button("Start drücken", () => start = 0.6);
Button("Stop drücken", () => stop = 0.6);

// Programm: RS-Speicher mit Vorrang Rücksetzen. R = S0 beim Schließer, NOT S0 beim Öffner (XOR mit NC)
var m = new Model(double.PositiveInfinity, 0.01);
var di1 = m.Add("Constant", new { Wert = 0 }, "S1"); var di0 = m.Add("Constant", new { Wert = 0 }, "S0");
var nc = m.Add("Constant", new { Wert = 0 }, "Oeffner");
var r = m.Add("LogicalOperator", new { Operator = 2 }, "R");
var band = m.Add("RSFlipFlop", new { Vorrang = 0 }, "Band");
m.Connect(di0, r.In(0)); m.Connect(nc, r.In(1)); m.Connect(di1, band.In(0)); m.Connect(r, band.In(1));
m.Connect(band, m.Add("ToWorkspace", new { Variable = "q" })); m.Connect(r, m.Add("ToWorkspace", new { Variable = "r" }));
var sim = Start(m);

const string Tinte = "#1d252c", An = "#d96a00";
string Farbe(string s) => $"{s} > 0.5 ? '{An}' : '#8b969e'";
// Stromweg: 24 V, Taster, Draht, SPS-Eingang. zu = Kontakt geschlossen, di = Eingang
object[] Weg(int y, string name, string zu, string gedrueckt, string gebrochen, string di) => new object[] {
    new { type = "text", x = 20, y = y + 5, text = "24 V", size = 14, fill = Tinte },
    new { type = "line", x1 = 58, y1 = y, x2 = 110, y2 = y, stroke = An, lineWidth = 3 },
    new { type = "line", x1 = 110, y1 = y, x2 = 158, y2 = $"{zu} > 0.5 ? {y} : {y - 22}", stroke = Tinte, lineWidth = 3 },
    new { type = "circle", x = 110, y, r = 4, fill = Tinte, stroke = "none" }, new { type = "circle", x = 160, y, r = 4, fill = Tinte, stroke = "none" },
    new { type = "text", x = 135, y = y - 34, text = name, size = 15, bold = true, align = "center", fill = Tinte },
    new { type = "text", visible = $"{gedrueckt} > 0.5", x = 135, y = y + 24, text = "gedrückt", size = 13, align = "center", fill = "#b3261e" },
    new { type = "line", x1 = 160, y1 = y, x2 = 230, y2 = y, stroke = Farbe(zu), lineWidth = 3 },
    new { type = "line", visible = $"{gebrochen} < 0.5", x1 = 230, y1 = y, x2 = 270, y2 = y, stroke = Farbe(zu), lineWidth = 3 },
    new { type = "text", visible = $"{gebrochen} > 0.5", x = 250, y = y + 7, text = "✗", size = 22, bold = true, align = "center", fill = "#b3261e" },
    new { type = "line", x1 = 270, y1 = y, x2 = 330, y2 = y, stroke = Farbe(di), lineWidth = 3 },
    new { type = "rect", x = 330, y = y - 17, w = 54, h = 34, r = 4, fill = $"{di} > 0.5 ? '#d7f0df' : 'white'", stroke = Tinte },
    new { type = "text", x = 357, y, text = "{" + di + ":0}", size = 18, bold = true, align = "center", middle = true, fill = Tinte } };
Scene(new { width = 800, height = 240, background = "white", objects = Weg(60, "S1 Start", "zu1", "g1", "b1", "d1").Concat(Weg(170, "S0 Stop", "zu0", "g0", "b0", "d0")).Concat(new object[] {
    new { type = "rect", x = 384, y = 20, w = 110, h = 190, r = 6, fill = "#f3f6f8", stroke = Tinte },
    new { type = "text", x = 439, y = 105, text = "SPS", size = 18, bold = true, align = "center", fill = Tinte },
    new { type = "text", x = 439, y = 130, text = "R = {r:0}   Q = {q:0}", size = 13, align = "center", fill = Tinte },
    new { type = "line", x1 = 494, y1 = 115, x2 = 560, y2 = 115, stroke = Farbe("q"), lineWidth = 3 },
    new { type = "rect", x = 560, y = 130, w = 220, h = 12, r = 6, fill = "#5f6b76", stroke = Tinte },
    new { type = "circle", x = 567, y = 136, r = 12, fill = "#dde3e8", stroke = Tinte }, new { type = "circle", x = 773, y = 136, r = 12, fill = "#dde3e8", stroke = Tinte },
    new { type = "group", children = Enumerable.Range(0, 3).Select(i => (object)new { type = "rect", x = $"560 + mod(weg + {70 * i}, 190)", y = 102, w = 30, h = 28, r = 3, fill = "#d9a441", stroke = Tinte }).ToArray() },
    new { type = "text", x = 670, y = 80, text = "{zustand}", size = 17, bold = true, align = "center", fill = "q > 0.5 ? '#08703a' : '#5f6b76'" },
}).ToArray() }).Show(1.4);
var strip = Strip("Zeitdiagramm (S1, S0 am Eingang, Band)", 20, new[] { "S1", "S0", "Band" }, new[] { "#0082c8", "#d96a00", "#12946a" }, -0.2, 3.2, styles: new[] { "stairs", "stairs", "stairs" });
double weg = 0;

Live(dt => {
    bool oeffner = art.Index == 1, g1 = start > 0, g0 = stop > 0;
    start -= dt; stop -= dt;
    bool zu1 = g1, zu0 = oeffner ? !g0 : g0, d1 = zu1 && !bruch1, d0 = zu0 && !bruch0;
    di1["Wert"] = d1; di0["Wert"] = d0; nc["Wert"] = oeffner;
    sim.Advance(dt);
    double q = sim["q"];
    weg += 70 * q * dt;
    strip.Add(sim.Time, (d1 ? 0.7 : 0) + 2, (d0 ? 0.7 : 0) + 1, 0.7 * q);
    foreach (var (n, v) in new[] { ("zu1", zu1), ("g1", g1), ("b1", bruch1.Value), ("d1", d1), ("zu0", zu0), ("g0", g0), ("b0", bruch0.Value), ("d0", d0) }) Signal(n, v ? 1 : 0);
    Signal("r", sim["r"]); Signal("q", q); Signal("weg", weg); Signal("zustand", q > 0.5 ? "Band läuft" : "Band steht");
    Readout("Band", q > 0.5 ? "läuft" : "steht");
    Readout("Stop möglich", !bruch0 ? "ja" : oeffner ? "Drahtbruch hält das Band an" : "nein, das Band läuft weiter", !bruch0 || oeffner);
    Readout("Start möglich", bruch1 ? "nein, aber das ist ungefährlich" : bruch0 && oeffner ? "nein, erst den Draht reparieren" : "ja");
});
