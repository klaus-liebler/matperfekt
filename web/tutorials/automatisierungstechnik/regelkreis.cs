// Der Standard-Regelkreis mit allen Größen: Der Druck der Druckstrecke wird mit einem PI-Regler geregelt.
var w = Slider("Führungsgröße w", 0, 4, 2, "bar", 1);
var z = Slider("Störgröße z (Leck)", 0, 40, 0, "%", 0);
var zu = Choice("Rückführung", "Gegenkopplung (richtig)", "aufgetrennt", "Mitkopplung (falsches Vorzeichen)");

// Strecke: Kompressor 0…100 % → Druck 0…5 bar, zwei Zeitkonstanten; Regler: PI mit Begrenzung auf 0…100 %
var m = new Model(double.PositiveInfinity, 0.02);
var fuehr = m.Add("Constant", new { Wert = 2 }, "w");
var rueck = m.Add("Gain", new { K = 1 }, "Rueckfuehrung");
var e = m.Add("Sum", new { Vorzeichen2 = -1 }, "e");
var regler = m.Add("PID", new { Struktur = 1, Kp = 25, Tn = 4, D_aktiv = 0, AntiWindup = 2, u_min = 0, u_max = 100 }, "Regler");
var grenze = m.Add("Saturation", new { Min = 0, Max = 100 }, "Stellglied");
var stoer = m.Add("Constant", new { Wert = 0 }, "z");
var summe = m.Add("Sum", new { Vorzeichen2 = -1 }, "Leck");
var strecke = m.Add("PT1T2", new { K = 0.05, T1 = 4, T2 = 1 }, "Strecke");
var druckwert = m.Add("Saturation", new { Min = 0, Max = 10 }, "Druck");
m.Connect(fuehr, e.In(0)); m.Connect(rueck, e.In(1)); m.Chain(e, regler, grenze); m.Connect(grenze, summe.In(0)); m.Connect(stoer, summe.In(1));
m.Chain(summe, strecke, druckwert, rueck);
foreach (var (n, b) in new[] { ("x", druckwert), ("e", e), ("y", grenze) }) m.Connect(b, m.Add("ToWorkspace", new { Variable = n }));
var sim = Start(m);

const string Tinte = "#1d252c";
object Kasten(int x, string text, string sub) => new { type = "group", children = new object[] {
    new { type = "rect", x, y = 70, w = 120, h = 60, r = 5, fill = "#f3f6f8", stroke = Tinte },
    new { type = "text", x = x + 60, y = 92, text, size = 17, bold = true, align = "center", middle = true, fill = Tinte },
    new { type = "text", x = x + 60, y = 113, text = sub, size = 13, align = "center", middle = true, fill = "#5f6b76" } } };
object Wert(int x, int y, string name, string formel, string farbe) => new { type = "group", children = new object[] {
    new { type = "text", x, y, text = name, size = 18, bold = true, italic = true, align = "center", fill = farbe },
    new { type = "text", x, y = y + 34, text = formel, size = 16, align = "center", fill = farbe } } };
Scene(new {
    width = 800, height = 250, background = "white",
    objects = new object[] {
        new { type = "arrow", x1 = 20, y1 = 100, x2 = 136, y2 = 100, stroke = "#4a5560", lineWidth = 2 },
        new { type = "circle", x = 150, y = 100, r = 13, fill = "white", stroke = Tinte, lineWidth = 2 },
        new { type = "text", x = 126, y = 93, text = "+", size = 16, fill = Tinte },
        new { type = "text", x = 160, y = 134, text = "{vz}", size = 18, bold = true, fill = Tinte },
        new { type = "arrow", x1 = 164, y1 = 100, x2 = 260, y2 = 100, stroke = "#12946a", lineWidth = 2 },
        Kasten(260, "Regler", "PI, in der FCU"),
        new { type = "arrow", x1 = 380, y1 = 100, x2 = 487, y2 = 100, stroke = "#d96a00", lineWidth = 2 },
        new { type = "circle", x = 500, y = 100, r = 13, fill = "white", stroke = Tinte, lineWidth = 2 },
        new { type = "text", x = 508, y = 80, text = "−", size = 18, bold = true, fill = Tinte },
        new { type = "arrow", x1 = 500, y1 = 30, x2 = 500, y2 = 86, stroke = "#8a4fbf", lineWidth = 2 },
        new { type = "arrow", x1 = 513, y1 = 100, x2 = 560, y2 = 100, stroke = Tinte, lineWidth = 2 },
        Kasten(560, "Strecke", "Druckstrecke"),
        new { type = "arrow", x1 = 680, y1 = 100, x2 = 785, y2 = 100, stroke = "#0082c8", lineWidth = 2 },
        new { type = "poly", points = new[] { new[] { 700, 100 }, new[] { 700, 205 }, new[] { 440, 205 } }, stroke = "#0082c8", lineWidth = 2 },
        new { type = "line", x1 = 440, y1 = 205, x2 = 400, y2 = "offen > 0.5 ? 185 : 205", stroke = "#0082c8", lineWidth = 2 },
        new { type = "line", x1 = 400, y1 = 205, x2 = 150, y2 = 205, stroke = "#0082c8", lineWidth = 2 },
        new { type = "arrow", x1 = 150, y1 = 205, x2 = 150, y2 = 114, stroke = "#0082c8", lineWidth = 2 },
        new { type = "circle", x = 700, y = 100, r = 4, fill = "#0082c8", stroke = "none" },
        new { type = "text", x = 420, y = 232, text = "{weg}", size = 14, align = "center", fill = "#5f6b76" },
        Wert(70, 90, "w", "{w:1} bar", "#4a5560"),
        Wert(212, 90, "e", "{e:2} bar", "#12946a"),
        Wert(434, 90, "y", "{y:0} %", "#d96a00"),
        new { type = "text", x = 500, y = 22, text = "z = {z:0} %", size = 16, bold = true, align = "center", fill = "#8a4fbf" },
        Wert(745, 90, "x", "{x:2} bar", "#0082c8"),
    } }).Show(1.3);
var druck = Strip("Druck in bar", 40, new[] { "w", "x" }, new[] { "#4a5560", "#0082c8" }, 0, 5.2, styles: new[] { "dash", "" });
var stell = Strip("Stellgröße und Störgröße in %", 40, new[] { "y", "z" }, new[] { "#d96a00", "#8a4fbf" }, 0, 105);
Button("Neu beginnen", () => { sim.Restart(); druck.Clear(); stell.Clear(); });

Live(dt => {
    fuehr["Wert"] = w.Value; stoer["Wert"] = z.Value;
    rueck["K"] = zu.Index switch { 0 => 1, 1 => 0, _ => -1 };
    sim.Advance(dt);
    double x = sim["x"], y = sim["y"], d = sim["e"];
    druck.Add(sim.Time, w, x); stell.Add(sim.Time, y, z);
    foreach (var (n, v) in new[] { ("w", w.Value), ("e", d), ("y", y), ("z", z.Value), ("x", x), ("offen", zu.Index == 1 ? 1.0 : 0) }) Signal(n, v);
    Signal("vz", zu.Index == 2 ? "+" : "−");
    Signal("weg", zu.Index == 1 ? "Rückführung offen: keine Regelung mehr" : "Messeinrichtung");
    Readout("Regeldifferenz w − x", w - x, "bar", 2, Math.Abs(w - x) < 0.05);
    Readout("Was der Regler als e sieht", d, "bar", 2);
    Readout("Stellgröße y", y, "%", 0);
});
