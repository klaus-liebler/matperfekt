// Speicherbausteine SR (Setzen dominant) und RS (Rücksetzen dominant) mit denselben Eingängen im Vergleich
var S = Toggle("S (setzen)", false);
var R = Toggle("R (rücksetzen)", false);

var m = new Model(double.PositiveInfinity, 0.01);
var es = m.Add("Constant", new { Wert = 0 }, "S"); var er = m.Add("Constant", new { Wert = 0 }, "R");
var sr = m.Add("RSFlipFlop", new { Vorrang = 1 }, "SR"); var rs = m.Add("RSFlipFlop", new { Vorrang = 0 }, "RS");
foreach (var (ff, n) in new[] { (sr, "q1"), (rs, "q2") }) {
    m.Connect(es, ff.In(0)); m.Connect(er, ff.In(1)); m.Connect(ff, m.Add("ToWorkspace", new { Variable = n }));
}
var sim = Start(m);

const string Tinte = "#1d252c", An = "#d96a00", Aus = "#8b969e";
string F(string s) => $"{s} > 0.5 ? '{An}' : '{Aus}'";
object[] Baustein(int x, string titel, string oben, string unten, string so, string su, string q) => new object[] {
    new { type = "rect", x, y = 45, w = 110, h = 110, fill = "white", stroke = Tinte, lineWidth = 2 },
    new { type = "text", x = x + 55, y = 32, text = titel, size = 17, bold = true, align = "center", fill = Tinte },
    new { type = "line", x1 = x - 50, y1 = 75, x2 = x, y2 = 75, stroke = F(so), lineWidth = 4 }, new { type = "line", x1 = x - 50, y1 = 125, x2 = x, y2 = 125, stroke = F(su), lineWidth = 4 },
    new { type = "text", x = x + 10, y = 75, text = oben, size = 16, middle = true, fill = Tinte }, new { type = "text", x = x + 10, y = 125, text = unten, size = 16, middle = true, fill = Tinte },
    new { type = "text", x = x - 56, y = 75, text = so, size = 16, bold = true, align = "right", middle = true, fill = Tinte }, new { type = "text", x = x - 56, y = 125, text = su, size = 16, bold = true, align = "right", middle = true, fill = Tinte },
    new { type = "text", x = x + 100, y = 75, text = "Q1", size = 16, align = "right", middle = true, fill = Tinte },
    new { type = "line", x1 = x + 110, y1 = 75, x2 = x + 150, y2 = 75, stroke = F(q), lineWidth = 4 },
    new { type = "circle", x = x + 168, y = 75, r = 18, fill = $"{q} > 0.5 ? '#ffd23f' : 'white'", stroke = Tinte, lineWidth = 2 },
    new { type = "text", x = x + 168, y = 75, text = "{" + q + ":0}", size = 16, bold = true, align = "center", middle = true, fill = Tinte } };
Scene(new { width = 740, height = 180, background = "white", objects = Baustein(110, "SR: Setzen dominant", "S1", "R", "S", "R", "q1").Concat(Baustein(480, "RS: Rücksetzen dominant", "S", "R1", "S", "R", "q2")).ToArray() }).Show(1);
var strip = Strip("Zeitdiagramm (von oben: S, R, SR, RS)", 20, new[] { "S", "R", "SR", "RS" }, new[] { "#0082c8", "#c23b3b", "#8a4fbf", "#12946a" }, -0.2, 4.2, styles: new[] { "stairs", "stairs", "stairs", "stairs" });
Button("Neu beginnen", () => { S.Value = false; R.Value = false; sim.Restart(); strip.Clear(); });

Live(dt => {
    es["Wert"] = S.Value; er["Wert"] = R.Value;
    sim.Advance(dt);
    double q1 = sim["q1"], q2 = sim["q2"], s = S ? 1 : 0, r = R ? 1 : 0;
    strip.Add(sim.Time, 3 + 0.7 * s, 2 + 0.7 * r, 1 + 0.7 * q1, 0.7 * q2);
    Signal("S", s); Signal("R", r); Signal("q1", q1); Signal("q2", q2);
    Readout("Zustand", S && R ? "beide 1: der Vorrang entscheidet" : S ? "setzen" : R ? "rücksetzen" : "speichern");
    Readout("SR", q1, "", 0);
    Readout("RS", q2, "", 0);
});
