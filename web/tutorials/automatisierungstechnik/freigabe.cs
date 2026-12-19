// Netzwerk Förderband: Freigabe, Startbedingung und RS-Speicher. Die Eingänge sind anklickbar.
var halten = Toggle("Start bleibt gedrückt (klemmt)", false);
var namen = new[] { "NotHalt_ok", "Tuer_zu", "Stop", "Start", "Stoerung" };
var werte = new[] { true, true, true, false, false };
double start = 0;
OnClick(id => {
    int i = Array.IndexOf(namen, id);
    if (i == 3) start = 0.6; else if (i >= 0) werte[i] = !werte[i];
});

var m = new Model(double.PositiveInfinity, 0.01);
var e = namen.Select(n => m.Add("Constant", new { Wert = 0 }, n)).ToArray();
var frei = m.Add("LogicalOperator", new { Operator = 0, Eingaenge = 3 }, "Freigabe");
var nichtS = m.Add("LogicalOperator", new { Operator = 5 }, "keine_Stoerung");
var s = m.Add("LogicalOperator", new { Operator = 0 }, "S");
var r = m.Add("LogicalOperator", new { Operator = 5 }, "R1");
var rs = m.Add("RSFlipFlop", new { Vorrang = 0 }, "Band");
for (int i = 0; i < 3; i++) m.Connect(e[i], frei.In(i));
m.Connect(e[3], s.In(0)); m.Chain(e[4], nichtS); m.Connect(nichtS, s.In(1));
m.Chain(frei, r); m.Connect(s, rs.In(0)); m.Connect(r, rs.In(1));
foreach (var (n, b) in new[] { ("frei", frei), ("s", s), ("r", r), ("q", rs) }) m.Connect(b, m.Add("ToWorkspace", new { Variable = n }));
var sim = Start(m);

const string Tinte = "#1d252c", An = "#d96a00", Aus = "#8b969e";
string F(string v) => $"{v} > 0.5 ? '{An}' : '{Aus}'";
object L(double x1, double y1, double x2, double y2, string v) => new { type = "line", x1, y1, x2, y2, stroke = F(v), lineWidth = 3.5 };
object[] Gatter(double x, double y, double h, string funktion, string unten = "") => new object[] {
    new { type = "rect", x, y, w = 56, h, fill = "white", stroke = Tinte, lineWidth = 2 },
    new { type = "text", x = x + 28, y = y + 20, text = funktion, size = 17, bold = true, align = "center", middle = true, fill = Tinte },
    new { type = "text", x = x + 28, y = y + h + 18, text = unten, size = 13, align = "center", fill = "#5f6b76" } };
double[] ey = { 190, 235, 280, 45, 100 };
string[] anzeige = { "Not-Halt ok", "Tür zu", "Stop (Öffner)", "Start", "Störung" };
var o = new List<object>();
for (int i = 0; i < 5; i++) {
    o.Add(new { type = "rect", id = namen[i], x = 16, y = ey[i] - 17, w = 150, h = 34, r = 17, fill = $"{namen[i]} > 0.5 ? '#ffe0c2' : '#f3f6f8'", stroke = F(namen[i]), lineWidth = 2, onClick = new { } });
    o.Add(new { type = "text", x = 91, y = ey[i], text = $"{anzeige[i]} = {{{namen[i]}:0}}", size = 14, bold = true, align = "center", middle = true, fill = Tinte });
    o.Add(L(166, ey[i], 260, ey[i], namen[i]));
}
o.AddRange(Gatter(260, 25, 95, "AND", "S")); o.AddRange(Gatter(260, 170, 130, "AND", "Freigabe"));
o.Add(new { type = "circle", x = 254, y = 100, r = 6, fill = "white", stroke = Tinte, lineWidth = 2 });
o.Add(L(316, 72, 440, 72, "s")); o.Add(L(316, 235, 380, 235, "frei")); o.Add(L(380, 235, 380, 140, "frei")); o.Add(L(380, 140, 428, 140, "frei"));
o.Add(new { type = "circle", x = 434, y = 140, r = 6, fill = "white", stroke = Tinte, lineWidth = 2 });
o.Add(new { type = "rect", x = 440, y = 45, w = 90, h = 125, fill = "white", stroke = Tinte, lineWidth = 2 });
o.Add(new { type = "text", x = 485, y = 36, text = "RS", size = 16, bold = true, align = "center", fill = Tinte });
o.Add(new { type = "text", x = 450, y = 72, text = "S", size = 16, middle = true, fill = Tinte }); o.Add(new { type = "text", x = 450, y = 140, text = "R1", size = 16, middle = true, fill = Tinte }); o.Add(new { type = "text", x = 520, y = 72, text = "Q1", size = 16, align = "right", middle = true, fill = Tinte });
o.Add(L(530, 72, 590, 72, "q"));
o.Add(new { type = "circle", x = 608, y = 72, r = 18, fill = "q > 0.5 ? '#7bd389' : 'white'", stroke = Tinte, lineWidth = 2 });
o.Add(new { type = "text", x = 608, y = 118, text = "{zustand}", size = 15, bold = true, align = "center", fill = Tinte });
o.Add(new { type = "rect", x = 470, y = 270, w = 300, h = 12, r = 6, fill = "#5f6b76", stroke = Tinte });
for (int i = 0; i < 4; i++) o.Add(new { type = "rect", x = $"470 + mod(weg + {70 * i}, 270)", y = 242, w = 30, h = 28, r = 3, fill = "#d9a441", stroke = Tinte });
Scene(new { width = 790, height = 325, background = "white", objects = o }).Show(1.8);
var strip = Strip("Zeitdiagramm (von oben: Freigabe, S, Band)", 20, new[] { "Freigabe", "S", "Band" }, new[] { "#0082c8", "#d96a00", "#12946a" }, -0.2, 3.2, styles: new[] { "stairs", "stairs", "stairs" });
double weg = 0;

Live(dt => {
    start -= dt;
    werte[3] = halten || start > 0;
    for (int i = 0; i < 5; i++) { e[i]["Wert"] = werte[i]; Signal(namen[i], werte[i] ? 1 : 0); }
    sim.Advance(dt);
    double f = sim["frei"], q = sim["q"];
    weg += 80 * q * dt;
    strip.Add(sim.Time, 2 + 0.7 * f, 1 + 0.7 * sim["s"], 0.7 * q);
    foreach (var (n, v) in new[] { ("frei", f), ("s", sim["s"]), ("r", sim["r"]), ("q", q), ("weg", weg) }) Signal(n, v);
    Signal("zustand", q > 0.5 ? "Band läuft" : "Band steht");
    string fehlt = string.Join(", ", new[] { 0, 1, 2 }.Where(i => !werte[i]).Select(i => anzeige[i]));
    Readout("Freigabe", f > 0.5 ? "erteilt" : "fehlt: " + fehlt, f > 0.5);
    Readout("S", sim["s"], "", 0);
    Readout("R1", sim["r"], "", 0);
    Readout("Band", q > 0.5 ? "läuft" : "steht");
});
