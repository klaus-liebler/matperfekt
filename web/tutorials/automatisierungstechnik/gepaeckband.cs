// Schaltwerk systematisch entwerfen: Gepäckband mit fünf Zuständen, je Zustand ein RS-Speicher, je Wartezeit ein TON
var HS = Toggle("Hauptschalter HS", true);
var raffer = Slider("Zeitraffer", 1, 20, 6, "×", 0);
var koffer = new List<double>();
Button("Koffer aufgeben", () => { if (koffer.Count < 8 && (koffer.Count == 0 || koffer[^1] > 80)) koffer.Add(30); });

const double Zyklus = 0.02;
var m = new Model(double.PositiveInfinity, Zyklus);
var hs = m.Add("Constant", new { Wert = 0 }, "HS"); var gs = m.Add("Constant", new { Wert = 0 }, "GS");
BlockRef Nicht(BlockRef a) { var b = m.Add("LogicalOperator", new { Operator = 5 }); m.Connect(a, b); return b; }
BlockRef Gatter(int op, BlockRef[] e) { var b = m.Add("LogicalOperator", new { Operator = op, Eingaenge = e.Length }); for (int i = 0; i < e.Length; i++) m.Connect(e[i], b.In(i)); return b; }
BlockRef Und(params BlockRef[] e) => Gatter(0, e);
BlockRef Oder(params BlockRef[] e) => Gatter(1, e);
BlockRef Ton(double pt, BlockRef e) { var b = m.Add("TON", new { PT = pt }); m.Connect(e, b); return b; }

// Zustandsspeicher; gerechnet wird mit dem Zustand aus dem letzten Zyklus (UnitDelay)
var rs = Enumerable.Range(0, 5).Select(i => m.Add("RSFlipFlop", new { Vorrang = 0, Startwert = i == 0 ? 1 : 0 }, "z" + i)).ToArray();
var z = rs.Select((b, i) => { var d = m.Add("UnitDelay", new { Abtastzeit = Zyklus, Anfangswert = i == 0 ? 1 : 0 }, $"z{i}_alt"); m.Connect(b, d); return d; }).ToArray();
var hsAus = Nicht(hs); var frei = Nicht(gs);
var t30 = Ton(30, z[1]); var t10 = Ton(10, Und(z[3], frei)); var t120 = Ton(120, Und(z[4], frei));

// Übergänge: von, nach, Bedingung. HS aus geht vor, deshalb steht HS in allen anderen Übergängen aus z1, z2 und z3
var wege = new (int Von, int Nach, BlockRef Wenn)[] {
    (0, 1, Und(z[0], hs)), (1, 2, Und(z[1], t30, hs)), (1, 0, Und(z[1], hsAus)), (2, 3, Und(z[2], gs, hs)), (2, 4, Und(z[2], hsAus)),
    (3, 2, Und(z[3], t10, hs)), (3, 4, Und(z[3], hsAus)), (4, 2, Und(z[4], hs)), (4, 0, Und(z[4], t120, hsAus)) };
BlockRef Sammle(IEnumerable<BlockRef> e) { var l = e.ToArray(); return l.Length == 1 ? l[0] : Oder(l); }
for (int i = 0; i < 5; i++) {
    m.Connect(Sammle(wege.Where(w => w.Nach == i).Select(w => w.Wenn)), rs[i].In(0));
    m.Connect(Sammle(wege.Where(w => w.Von == i).Select(w => w.Wenn)), rs[i].In(1));
    m.Connect(rs[i], m.Add("ToWorkspace", new { Variable = "z" + i }));
}
m.Connect(Oder(rs[1], rs[2]), m.Add("ToWorkspace", new { Variable = "b1" })); m.Connect(Oder(rs[2], rs[3], rs[4]), m.Add("ToWorkspace", new { Variable = "b2" }));
foreach (var (n, b) in new[] { ("t30", t30), ("t10", t10), ("t120", t120) }) m.Connect(b.Out(1), m.Add("ToWorkspace", new { Variable = n }));
var sim = Start(m).Advance(Zyklus);

const string Tinte = "#1d252c", An = "#d96a00", Grau = "#5f6b76";
var o = new List<object>();
void BandBild(int x, string name, string an, string w) {
    o.Add(new { type = "rect", x, y = 90, w = 376, h = 14, r = 7, fill = $"{an} > 0.5 ? '#12946a' : '{Grau}'", stroke = Tinte });
    for (int i = 0; i < 12; i++) o.Add(new { type = "line", x1 = $"{x + 8} + mod({w} + {30 * i}, 360)", y1 = 92, x2 = $"{x + 8} + mod({w} + {30 * i}, 360)", y2 = 102, stroke = "white", lineWidth = 2 });
    o.Add(new { type = "text", x = x + 188, y = 126, text = name, size = 15, bold = true, align = "center", fill = Tinte });
}
BandBild(20, "Band 1: {text1}", "b1", "w1"); BandBild(404, "Band 2: {text2}", "b2", "w2");
string[] farben = { "#8a4fbf", "#0082c8", "#c23b3b", "#12946a", "#d9a441", "#4a5560", "#8a5a2b", "#0072b0" };
for (int i = 0; i < 8; i++) {
    o.Add(new { type = "rect", visible = $"k{i} > 0", x = $"k{i} - 22", y = 56, w = 44, h = 34, r = 4, fill = farben[i], stroke = Tinte });
    o.Add(new { type = "rect", visible = $"k{i} > 0", x = $"k{i} - 9", y = 48, w = 18, h = 8, r = 3, fill = "none", stroke = Tinte, lineWidth = 2 });
}
o.Add(new { type = "line", x1 = 440, y1 = 30, x2 = 440, y2 = 90, stroke = "gs > 0.5 ? '#c23b3b' : '#f0a0a0'", lineWidth = 3, dash = new[] { 6, 5 } });
o.Add(new { type = "rect", x = 422, y = 10, w = 36, h = 20, r = 3, fill = "gs > 0.5 ? '#ffd23f' : '#f3f6f8'", stroke = Tinte }); o.Add(new { type = "text", x = 466, y = 25, text = "GS = {gs:0}", size = 14, bold = true, fill = Tinte });
// Zustandsgraph
(int X, int Y, string Text)[] ort = { (80, 215, "Aus"), (270, 215, "Band 1"), (470, 215, "beide Bänder"), (690, 215, "Koffer an GS"), (470, 350, "leer fahren") };
void Pfeil(double x1, double y1, double x2, double y2, double tx, double ty, string text, string align = "center") {
    o.Add(new { type = "arrow", x1, y1, x2, y2, stroke = Tinte, lineWidth = 2 });
    o.Add(new { type = "text", x = tx, y = ty, text, size = 13, align, fill = Grau });
}
Pfeil(116, 205, 232, 205, 174, 196, "HS"); Pfeil(232, 227, 116, 227, 174, 245, "NOT HS");
Pfeil(308, 215, 432, 215, 370, 206, "30 s");
Pfeil(508, 205, 652, 205, 580, 196, "GS"); Pfeil(652, 227, 508, 227, 580, 245, "10 s NOT GS");
Pfeil(460, 253, 460, 312, 452, 288, "NOT HS", "right"); Pfeil(482, 312, 482, 253, 490, 288, "HS", "left");
Pfeil(668, 246, 506, 336, 606, 304, "NOT HS", "left"); Pfeil(434, 340, 106, 243, 250, 322, "120 s NOT GS");
for (int i = 0; i < 5; i++) {
    o.Add(new { type = "circle", x = ort[i].X, y = ort[i].Y, r = 37, fill = $"z{i} > 0.5 ? '#ffd9b0' : 'white'", stroke = $"z{i} > 0.5 ? '{An}' : '{Tinte}'", lineWidth = $"z{i} > 0.5 ? 5 : 2" });
    o.Add(new { type = "text", x = ort[i].X, y = ort[i].Y, text = "z" + i, size = 20, bold = true, align = "center", middle = true, fill = Tinte });
    o.Add(new { type = "text", x = i == 4 ? 520 : ort[i].X, y = i == 4 ? 372 : 170, text = ort[i].Text, size = 14, align = i == 4 ? "left" : "center", fill = Tinte });
}
o.Add(new { type = "text", x = 40, y = 372, text = "{warten}", size = 16, bold = true, fill = "#8a4fbf" });
Scene(new { width = 800, height = 395, background = "white", objects = o }).Show(2.2);
var strip = Strip("Zeitdiagramm (von oben: HS, GS, Band 1, Band 2)", 300, new[] { "HS", "GS", "Band 1", "Band 2" }, new[] { "#4a5560", "#c23b3b", "#0082c8", "#12946a" }, -0.2, 4.2, styles: new[] { "stairs", "stairs", "stairs", "stairs" });
double b1 = 0, b2 = 0, w1 = 0, w2 = 0;
const double V = 8; // Bandgeschwindigkeit in Bildpunkten je Sekunde

Live(dt => {
    double d = dt * raffer;
    // Koffer in kleinen Schritten bewegen: bis x = 400 gilt Band 1, danach Band 2; keiner fährt in den vorderen
    int teile = (int)Math.Ceiling(d / 0.1);
    for (int s = 0; s < teile; s++) {
        double e = d / teile;
        for (int i = 0; i < koffer.Count; i++) {
            double neu = koffer[i] + V * e * (koffer[i] < 400 ? b1 : b2);
            if (i == 0 || neu < koffer[i - 1] - 50) koffer[i] = neu;
        }
        koffer.RemoveAll(x => x > 790);
        w1 += V * e * b1; w2 += V * e * b2;
        hs["Wert"] = HS; gs["Wert"] = koffer.Any(x => Math.Abs(x - 440) < 22);
        sim.Advance(e);
        b1 = sim["b1"]; b2 = sim["b2"];
    }
    bool g = koffer.Any(x => Math.Abs(x - 440) < 22);
    int akt = Enumerable.Range(0, 5).First(i => i == 4 || sim["z" + i] > 0.5);
    strip.Add(sim.Time, 3 + (HS ? 0.7 : 0), 2 + (g ? 0.7 : 0), 1 + 0.7 * b1, 0.7 * b2);
    for (int i = 0; i < 5; i++) Signal("z" + i, sim["z" + i]);
    for (int i = 0; i < 8; i++) Signal("k" + i, i < koffer.Count ? koffer[i] : -100);
    foreach (var (n, v) in new[] { ("gs", g ? 1.0 : 0), ("b1", b1), ("b2", b2), ("w1", w1), ("w2", w2) }) Signal(n, v);
    Signal("text1", b1 > 0.5 ? "läuft" : "steht"); Signal("text2", b2 > 0.5 ? "läuft" : "steht");
    string warten = akt switch { 1 => $"Band 2 startet in {30 - sim["t30"]:0} s", 3 => g ? "Koffer an GS" : $"Band 1 weiter in {10 - sim["t10"]:0} s", 4 => $"Aus in {120 - sim["t120"]:0} s", _ => "" };
    Signal("warten", warten);
    Readout("Zustand", $"z{akt}");
    Readout("Band 1", b1 > 0.5 ? "läuft" : "steht");
    Readout("Band 2", b2 > 0.5 ? "läuft" : "steht");
    Readout("Wartezeit", warten == "" ? "keine" : warten);
    Readout("Zeit in der Anlage", sim.Time, "s", 0);
});
