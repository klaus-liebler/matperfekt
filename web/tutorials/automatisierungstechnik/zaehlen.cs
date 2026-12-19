// CTU: Teile in Kisten zählen, Band hält bei voller Kiste, Quittieren über R
var PV = Slider("Vorgabewert PV", 3, 12, 10, "Teile", 0);
var halt = Toggle("Band hält bei voller Kiste", true);
var v = Slider("Bandgeschwindigkeit", 0.5, 3, 1.5, "Teile/s", 1);
double r = 0; int kisten = 0, inKiste = 0;
Button("Quittieren: neue Kiste (R)", () => { r = 0.2; if (inKiste > 0) kisten++; inKiste = 0; });

var m = new Model(double.PositiveInfinity, 0.01);
var b6 = m.Add("Constant", new { Wert = 0 }, "B6"); var reset = m.Add("Constant", new { Wert = 0 }, "Quittieren");
var ctu = m.Add("CTU", new { PV = 10 }, "CTU");
m.Connect(b6, ctu.In(0)); m.Connect(reset, ctu.In(1));
m.Connect(ctu, m.Add("ToWorkspace", new { Variable = "q" })); m.Connect(ctu.Out(1), m.Add("ToWorkspace", new { Variable = "cv" }));
var sim = Start(m);

const string Tinte = "#1d252c", An = "#d96a00";
const int Abstand = 90, Schranke = 400;
var o = new List<object> {
    new { type = "rect", x = 20, y = 110, w = 420, h = 14, r = 7, fill = "#5f6b76", stroke = Tinte },
    new { type = "circle", x = 28, y = 117, r = 13, fill = "#dde3e8", stroke = Tinte }, new { type = "circle", x = 432, y = 117, r = 13, fill = "#dde3e8", stroke = Tinte } };
for (int i = 0; i < 5; i++) o.Add(new { type = "rect", x = $"mod(weg, {Abstand}) + {Abstand * i - 10}", y = 80, w = 30, h = 30, r = 3, fill = "#d9a441", stroke = Tinte });
o.AddRange(new object[] {
    new { type = "rect", x = -60, y = 60, w = 80, h = 70, fill = "white", stroke = "none" }, new { type = "rect", x = 446, y = 60, w = 60, h = 50, fill = "white", stroke = "none" },
    new { type = "line", x1 = Schranke, y1 = 50, x2 = Schranke, y2 = 108, stroke = "b6 > 0.5 ? '#c23b3b' : '#f0a0a0'", lineWidth = 3, dash = new[] { 6, 5 } },
    new { type = "rect", x = Schranke - 18, y = 28, w = 36, h = 22, r = 3, fill = "b6 > 0.5 ? '#ffd23f' : '#f3f6f8'", stroke = Tinte }, new { type = "text", x = Schranke + 26, y = 44, text = "B6", size = 15, bold = true, fill = Tinte },
    new { type = "path", d = "M450 130 L450 250 L590 250 L590 130", fill = "none", stroke = "#8a5a2b", lineWidth = 6 },
    new { type = "text", x = 520, y = 272, text = "Kiste {nr:0}", size = 15, bold = true, align = "center", fill = Tinte },
});
for (int i = 0; i < 12; i++) o.Add(new { type = "rect", visible = $"inhalt > {i}", x = 457 + 32 * (i % 4), y = 216 - 32 * (i / 4), w = 30, h = 30, r = 3, fill = "#d9a441", stroke = Tinte });
o.Add(new { type = "text", visible = "inhalt > 12", x = 520, y = 125, text = "läuft über", size = 16, bold = true, align = "center", fill = "#b3261e" });
string Linie(string s) => $"{s} > 0.5 ? '{An}' : '#8b969e'";
o.AddRange(new object[] {
    new { type = "rect", x = 110, y = 160, w = 140, h = 110, fill = "white", stroke = Tinte, lineWidth = 2 }, new { type = "text", x = 180, y = 152, text = "CTU", size = 17, bold = true, align = "center", fill = Tinte },
    new { type = "line", x1 = 70, y1 = 182, x2 = 110, y2 = 182, stroke = Linie("b6"), lineWidth = 4 }, new { type = "text", x = 118, y = 182, text = "CU", size = 15, middle = true, fill = Tinte }, new { type = "text", x = 64, y = 182, text = "B6", size = 15, align = "right", middle = true, fill = Tinte },
    new { type = "line", x1 = 70, y1 = 215, x2 = 110, y2 = 215, stroke = Linie("r"), lineWidth = 4 }, new { type = "text", x = 118, y = 215, text = "R", size = 15, middle = true, fill = Tinte }, new { type = "text", x = 64, y = 215, text = "Quitt.", size = 15, align = "right", middle = true, fill = Tinte },
    new { type = "text", x = 118, y = 248, text = "PV", size = 15, middle = true, fill = Tinte }, new { type = "text", x = 102, y = 248, text = "{pv:0}", size = 15, align = "right", middle = true, fill = Tinte },
    new { type = "text", x = 242, y = 182, text = "Q", size = 15, align = "right", middle = true, fill = Tinte }, new { type = "line", x1 = 250, y1 = 182, x2 = 290, y2 = 182, stroke = Linie("q"), lineWidth = 4 },
    new { type = "text", x = 298, y = 182, text = "{voll}", size = 16, bold = true, middle = true, fill = "q > 0.5 ? '#b3261e' : '#5f6b76'" },
    new { type = "text", x = 242, y = 230, text = "CV", size = 15, align = "right", middle = true, fill = Tinte }, new { type = "text", x = 262, y = 230, text = "{cv:0}", size = 26, bold = true, middle = true, fill = "#8a4fbf" },
});
Scene(new { width = 620, height = 285, background = "white", objects = o }).Show(1.6);
var strip = Strip("Zählerstand CV (violett), PV (grau) und Q (orange, mal 2)", 25, new[] { "CV", "PV", "Q" }, new[] { "#8a4fbf", "#4a5560", "#d96a00" }, -0.5, 16, styles: new[] { "stairs", "dash", "stairs" });
double weg = 0; bool alt = false;

Live(dt => {
    bool laeuft = sim.Time == 0 || sim["q"] < 0.5 || !halt;
    if (laeuft) weg += v * Abstand * dt;
    // Teile sind 30 breit; eines liegt mit der Vorderkante an der Lichtschranke
    double lage = (weg - 10 + 30 - Schranke) % Abstand; if (lage < 0) lage += Abstand;
    bool b = lage < 30;
    if (b && !alt && inKiste < 20) inKiste++;
    alt = b;
    b6["Wert"] = b; reset["Wert"] = r > 0; ctu["PV"] = PV.Value;
    r -= dt;
    sim.Advance(dt);
    double q = sim["q"], cv = sim["cv"];
    strip.Add(sim.Time, cv, PV, 2 * q);
    foreach (var (n, w) in new[] { ("weg", weg), ("b6", b ? 1.0 : 0), ("r", r > 0 ? 1 : 0), ("q", q), ("cv", cv), ("pv", PV.Value), ("inhalt", inKiste), ("nr", kisten + 1) }) Signal(n, w);
    Signal("voll", q > 0.5 ? "Kiste voll" : "weiter füllen");
    Readout("CV", cv, "", 0);
    Readout("Q", q > 0.5 ? "1, Kiste voll" : "0");
    Readout("Band", laeuft ? "läuft" : "wartet auf Quittieren");
    Readout("Getauschte Kisten", kisten, "", 0);
});
