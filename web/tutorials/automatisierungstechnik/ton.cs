// Einschaltverzögerung TON: Füllstandsalarm, der das Schwappen ausblendet
var quelle = Choice("Eingang IN", "Füllstandssensor B1", "von Hand");
var hand = Toggle("IN (von Hand)", false);
var PT = Slider("PT", 0, 10, 3, "s", 1);
var h = Slider("Mittlerer Füllstand", 40, 95, 76, "%", 0);
var wellen = Slider("Wellenhöhe", 0, 12, 7, "%", 0);
const double B1 = 80;

var m = new Model(double.PositiveInfinity, 0.02);
var ein = m.Add("Constant", new { Wert = 0 }, "IN");
var ton = m.Add("TON", new { PT = 3 }, "TON");
var trigIn = m.Add("Counter", new { Richtung = 0 }, "Meldungen"); var trigQ = m.Add("Counter", new { Richtung = 0 }, "Alarme");
m.Chain(ein, ton); m.Connect(ein, trigIn); m.Connect(ton, trigQ);
m.Connect(ton, m.Add("ToWorkspace", new { Variable = "q" })); m.Connect(ton.Out(1), m.Add("ToWorkspace", new { Variable = "et" }));
m.Connect(trigIn, m.Add("ToWorkspace", new { Variable = "nIn" })); m.Connect(trigQ, m.Add("ToWorkspace", new { Variable = "nQ" }));
var sim = Start(m).Advance(0.02);

const string Tinte = "#1d252c", An = "#d96a00";
// Behälter 200 hoch: Füllstand h % liegt bei y = 240 - 2h
string Y(string s) => $"240 - 2*({s})";
Scene(new { width = 760, height = 270, background = "white", objects = new object[] {
    new { type = "poly", points = Enumerable.Range(0, 21).Select(i => new object[] { 40 + 10 * i, $"240 - 2*(h + a*sin(1.9*t + {Decimal(0.22 * i, 2).Replace(',', '.')}))" }).Append(new object[] { 240, 240 }).Append(new object[] { 40, 240 }).ToArray(), closed = true, fill = "#8cc9ea", stroke = "none" },
    new { type = "line", x1 = 40, y1 = 30, x2 = 40, y2 = 240, stroke = Tinte, lineWidth = 4 }, new { type = "line", x1 = 240, y1 = 30, x2 = 240, y2 = 240, stroke = Tinte, lineWidth = 4 }, new { type = "line", x1 = 38, y1 = 240, x2 = 242, y2 = 240, stroke = Tinte, lineWidth = 4 },
    new { type = "rect", x = 226, y = 240 - 2 * B1 - 9, w = 34, h = 18, r = 3, fill = "b1 > 0.5 ? '#ffd23f' : 'white'", stroke = Tinte, lineWidth = 2 },
    new { type = "text", x = 268, y = 240 - 2 * B1, text = "B1 = {b1:0}", size = 15, bold = true, middle = true, fill = Tinte },
    new { type = "rect", x = 400, y = 60, w = 130, h = 130, fill = "white", stroke = Tinte, lineWidth = 2 },
    new { type = "text", x = 465, y = 48, text = "TON", size = 18, bold = true, align = "center", fill = Tinte },
    new { type = "line", x1 = 350, y1 = 95, x2 = 400, y2 = 95, stroke = $"u > 0.5 ? '{An}' : '#8b969e'", lineWidth = 4 }, new { type = "line", x1 = 530, y1 = 95, x2 = 600, y2 = 95, stroke = $"q > 0.5 ? '{An}' : '#8b969e'", lineWidth = 4 },
    new { type = "text", x = 410, y = 95, text = "IN", size = 16, middle = true, fill = Tinte }, new { type = "text", x = 520, y = 95, text = "Q", size = 16, align = "right", middle = true, fill = Tinte },
    new { type = "text", x = 392, y = 155, text = "{pt:1} s", size = 15, align = "right", middle = true, fill = Tinte }, new { type = "text", x = 410, y = 155, text = "PT", size = 16, middle = true, fill = Tinte },
    new { type = "text", x = 520, y = 155, text = "ET", size = 16, align = "right", middle = true, fill = Tinte }, new { type = "text", x = 540, y = 155, text = "{et:1} s", size = 15, middle = true, fill = Tinte },
    new { type = "rect", x = 410, y = 172, w = 110, h = 10, fill = "#eef1f4", stroke = "#aab6bf" }, new { type = "rect", x = 410, y = 172, w = "110*anteil", h = 10, fill = "#8a4fbf", stroke = "none" },
    new { type = "circle", x = 630, y = 95, r = 28, fill = "q > 0.5 ? '#ff6b5e' : 'white'", stroke = Tinte, lineWidth = 3 },
    new { type = "text", x = 630, y = 145, text = "{meldung}", size = 16, bold = true, align = "center", fill = "q > 0.5 ? '#b3261e' : '#5f6b76'" },
} }).Show(1.5);
var strip = Strip("Zeitdiagramm (von oben: IN, Q, ET/PT)", 25, new[] { "IN", "Q", "ET/PT" }, new[] { "#0082c8", "#d96a00", "#8a4fbf" }, -0.2, 3.2, styles: new[] { "stairs", "stairs", "" });
Button("Zähler auf 0", () => { sim.Restart().Advance(0.02); strip.Clear(); });

Live(dt => {
    double t = sim.Time, stand = h + wellen * Math.Sin(1.9 * t + 4.2);
    bool b1 = stand > B1, u = quelle.Index == 0 ? b1 : hand.Value;
    ein["Wert"] = u; ton["PT"] = PT.Value;
    sim.Advance(dt);
    double q = sim["q"], et = sim["et"], anteil = PT > 0 ? Math.Min(1, et / PT) : q;
    strip.Add(sim.Time, 2.2 + (u ? 0.7 : 0), 1.1 + 0.7 * q, 0.8 * anteil);
    foreach (var (n, v) in new[] { ("h", h.Value), ("a", wellen.Value), ("t", sim.Time), ("b1", b1 ? 1.0 : 0), ("u", u ? 1 : 0), ("q", q), ("et", et), ("pt", PT.Value), ("anteil", anteil) }) Signal(n, v);
    Signal("meldung", q > 0.5 ? "Alarm" : "kein Alarm");
    Readout("Meldungen von IN", sim["nIn"], "", 0);
    Readout("Alarme von Q", sim["nQ"], "", 0);
    Readout("ET", et, "s", 1);
});
