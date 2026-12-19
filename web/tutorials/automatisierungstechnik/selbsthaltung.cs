// Selbsthaltung mit Schütz gegen remanenten Speicher bei Spannungsausfall
double start = 0, stop = 0, ausfall = 0;
Button("S1 Start drücken", () => start = 0.8);
Button("S0 Stop drücken", () => stop = 0.8);
Button("Spannungsausfall (3 s)", () => ausfall = 3);

// Schütz: K1 = (S1 ODER K1) UND S0 UND Netz; der eigene Kontakt wirkt einen Schritt später.
// Zum Vergleich ein RS-Speicher, der seinen Wert ohne Spannung behält; sein Motor läuft, wenn Spannung da ist.
var m = new Model(double.PositiveInfinity, 0.01);
var s1 = m.Add("Constant", new { Wert = 0 }, "S1"); var s0 = m.Add("Constant", new { Wert = 1 }, "S0"); var netz = m.Add("Constant", new { Wert = 1 }, "Netz");
var oder = m.Add("LogicalOperator", new { Operator = 1 }, "S1_oder_K1");
var k1 = m.Add("LogicalOperator", new { Operator = 0, Eingaenge = 3 }, "K1");
var kontakt = m.Add("UnitDelay", new { Abtastzeit = 0.01, Anfangswert = 0 }, "Kontakt_K1");
m.Connect(s1, oder.In(0)); m.Connect(kontakt, oder.In(1)); m.Connect(oder, k1.In(0)); m.Connect(s0, k1.In(1)); m.Connect(netz, k1.In(2)); m.Chain(k1, kontakt);
var taste = m.Add("LogicalOperator", new { Operator = 0 }, "Start_mit_Netz");
var halt = m.Add("LogicalOperator", new { Operator = 5 }, "Stop");
var rs = m.Add("RSFlipFlop", new { Vorrang = 0 }, "Remanent");
var m2 = m.Add("LogicalOperator", new { Operator = 0 }, "M2");
m.Connect(s1, taste.In(0)); m.Connect(netz, taste.In(1)); m.Connect(taste, rs.In(0)); m.Connect(s0, halt); m.Connect(halt, rs.In(1));
m.Connect(rs, m2.In(0)); m.Connect(netz, m2.In(1));
foreach (var (n, b) in new[] { ("k", k1), ("q", rs), ("m2", m2) }) m.Connect(b, m.Add("ToWorkspace", new { Variable = n }));
var sim = Start(m);

const string Tinte = "#1d252c", An = "#d96a00", Aus = "#8b969e";
string F(string s) => $"{s} > 0.5 ? '{An}' : '{Aus}'";
object L(double x1, double y1, double x2, double y2, string v) => new { type = "line", x1, y1, x2, y2, stroke = F(v), lineWidth = 4 };
object[] Motor(int x, string name, string v, string unten) => new object[] {
    new { type = "circle", x, y = 120, r = 40, fill = $"{v} > 0.5 ? '#d7f0df' : 'white'", stroke = Tinte, lineWidth = 3 },
    new { type = "group", x, y = 120, rotate = v + "w", children = Enumerable.Range(0, 3).Select(i => (object)new { type = "line", x1 = 0, y1 = 0, x2 = 30 * Math.Cos(i * 2.0944), y2 = 30 * Math.Sin(i * 2.0944), stroke = "#0082c8", lineWidth = 6 }).ToArray() },
    new { type = "text", x, y = 66, text = name, size = 16, bold = true, align = "center", fill = Tinte },
    new { type = "text", x, y = 186, text = unten, size = 14, align = "center", fill = "#5f6b76" },
    new { type = "text", x, y = 208, text = $"{{{v}t}}", size = 15, bold = true, align = "center", fill = $"{v} > 0.5 ? '#08703a' : '#5f6b76'" } };
Scene(new { width = 800, height = 300, background = "white", objects = new object[] {
    // Stromlaufplan: 24 V oben, S0 (Öffner), S1 parallel K1, Spule K1, 0 V
    new { type = "text", x = 20, y = 30, text = "24 V", size = 15, fill = Tinte }, L(60, 25, 330, 25, "netz"), L(130, 25, 130, 50, "netz"),
    new { type = "line", x1 = 130, y1 = 90, x2 = "p0 > 0.5 ? 150 : 130", y2 = 50, stroke = Tinte, lineWidth = 3 }, new { type = "line", x1 = 130, y1 = 50, x2 = 142, y2 = 50, stroke = Tinte, lineWidth = 3 },
    new { type = "text", x = 112, y = 75, text = "S0", size = 15, bold = true, align = "right", fill = Tinte },
    L(130, 90, 130, 115, "u0"), L(130, 115, 230, 115, "u0"), L(130, 115, 130, 130, "u0"), L(230, 115, 230, 130, "u0"),
    new { type = "line", x1 = 130, y1 = 170, x2 = "p1 > 0.5 ? 130 : 110", y2 = 130, stroke = Tinte, lineWidth = 3 }, new { type = "text", x = 92, y = 155, text = "S1", size = 15, bold = true, align = "right", fill = Tinte },
    new { type = "line", x1 = 230, y1 = 170, x2 = "k > 0.5 ? 230 : 210", y2 = 130, stroke = Tinte, lineWidth = 3 }, new { type = "text", x = 244, y = 155, text = "K1", size = 15, bold = true, fill = Tinte },
    L(130, 170, 130, 190, "k"), L(230, 170, 230, 190, "k"), L(130, 190, 230, 190, "k"), L(130, 190, 130, 215, "k"),
    new { type = "rect", x = 105, y = 215, w = 50, h = 28, fill = "k > 0.5 ? '#ffe0c2' : 'white'", stroke = Tinte, lineWidth = 2 }, new { type = "text", x = 168, y = 234, text = "Spule K1", size = 15, bold = true, fill = Tinte },
    new { type = "line", x1 = 130, y1 = 243, x2 = 130, y2 = 270, stroke = Tinte, lineWidth = 4 }, new { type = "line", x1 = 60, y1 = 270, x2 = 330, y2 = 270, stroke = Tinte, lineWidth = 4 }, new { type = "text", x = 28, y = 275, text = "0 V", size = 15, fill = Tinte },
    new { type = "text", visible = "netz < 0.5", x = 570, y = 265, text = "Spannung ausgefallen", size = 20, bold = true, align = "center", fill = "#b3261e" },
}.Concat(Motor(460, "Motor 1", "k", "Schütz mit Selbsthaltung")).Concat(Motor(670, "Motor 2", "m2", "remanenter Speicher")).ToArray() }).Show(1.6);
var strip = Strip("Zeitdiagramm (von oben: Netz, Motor 1, Motor 2)", 25, new[] { "Netz", "Motor 1 (Schütz)", "Motor 2 (remanent)" }, new[] { "#4a5560", "#12946a", "#d96a00" }, -0.2, 3.2, styles: new[] { "stairs", "stairs", "stairs" });
double w1 = 0, w2 = 0; bool gefahr = false, vorher = true;

Live(dt => {
    bool p1 = start > 0, p0 = stop > 0, da = ausfall <= 0;
    start -= dt; stop -= dt; ausfall -= dt;
    s1["Wert"] = p1; s0["Wert"] = !p0; netz["Wert"] = da;
    sim.Advance(dt);
    double k = sim["k"], q2 = sim["m2"];
    if (da && !vorher && q2 > 0.5) gefahr = true;
    if (p0) gefahr = false;
    vorher = da;
    w1 += 200 * k * dt; w2 += 200 * q2 * dt;
    strip.Add(sim.Time, 2 + (da ? 0.7 : 0), 1 + 0.7 * k, 0.7 * q2);
    foreach (var (n, v) in new[] { ("netz", da ? 1.0 : 0), ("p0", p0 ? 1 : 0), ("p1", p1 ? 1 : 0), ("u0", da && !p0 ? 1 : 0), ("k", k), ("m2", q2), ("kw", w1), ("m2w", w2) }) Signal(n, v);
    Signal("kt", k > 0.5 ? "läuft" : "steht"); Signal("m2t", q2 > 0.5 ? "läuft" : "steht");
    Readout("Netzspannung", da ? "vorhanden" : "ausgefallen");
    Readout("Motor 1 am Schütz", k > 0.5 ? "läuft" : "steht");
    Readout("Motor 2 am remanenten Speicher", gefahr ? "ist von selbst wieder angelaufen" : q2 > 0.5 ? "läuft" : "steht", gefahr ? false : null);
});
