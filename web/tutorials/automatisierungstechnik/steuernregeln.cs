// Füllstand steuern oder regeln: Das Zulaufventil hält den Füllstand, der Abfluss ist die Störgröße.
var art = Choice("Betriebsart", "Steuern: Ventil nach Rechnung", "Regeln: Füllstand wird gemessen", "Sie selbst stellen das Ventil");
var w = Slider("Sollwert w", 4, 16, 10, "cm", 1);
var z = Slider("Abfluss (Störgröße z)", 20, 100, 50, "%", 0);
var hand = Slider("Ihr Ventil", 0, 100, 30, "%", 0);

// Behälter: h′ = q_zu·y − q_ab·z·√h, Höhe 20 cm, y und z von 0 bis 1
const double Zu = 1.0, Ab = 0.2;
var m = new Model(double.PositiveInfinity, 0.05);
var ventilwert = m.Add("Gain", new { K = Zu / 100 }, "Zulauf");
var stoer = m.Add("Constant", new { Wert = 0.5 }, "Abfluss");
var bilanz = m.Add("Sum", new { Vorzeichen2 = -1 }, "Bilanz");
var h = m.Add("IntegratorLimited", new { Startwert = 4, Min = 0, Max = 20 }, "Fuellstand");
var wurzel = m.Add("Sqrt", null, "Wurzel");
var mal = m.Add("Product", null, "Abfluss_mal_Wurzel");
var kab = m.Add("Gain", new { K = Ab }, "q_ab");
// Regler: im Handbetrieb gibt er den Handwert aus, in Automatik regelt er als PI
var regler = m.Add("IndustrialPID", new { Sollwert = 10, Betriebsart = 1, Handwert = 30, Kp = 25, Tn = 12, u_min = 0, u_max = 100 }, "Regler");
m.Chain(h, regler, ventilwert); m.Connect(ventilwert, bilanz.In(0)); m.Connect(bilanz, h);
m.Connect(h, wurzel); m.Connect(wurzel, mal.In(0)); m.Connect(stoer, mal.In(1)); m.Connect(mal, kab); m.Connect(kab, bilanz.In(1));
m.Connect(h, m.Add("ToWorkspace", new { Variable = "x" }));
m.Connect(regler, m.Add("ToWorkspace", new { Variable = "y" }));
var sim = Start(m);

const string Wasser = "#8cc9ea", Tinte = "#1d252c", Grau = "#5f6b76";
Scene(new {
    width = 420, height = 290, background = "white",
    objects = new object[] {
        new { type = "rect", visible = "y > 0.5", x = "110 - y/16", y = 46, w = "y/8", h = "204 - 9*x", fill = Wasser, stroke = "none" },
        new { type = "tank", x = 80, y = 60, w = 150, h = 190, level = "x/21.1", fill = Wasser, stroke = Tinte },
        new { type = "line", x1 = 20, y1 = 40, x2 = 110, y2 = 40, stroke = Tinte, lineWidth = 12 },
        new { type = "line", x1 = 20, y1 = 40, x2 = 108, y2 = 40, stroke = Wasser, lineWidth = 7 },
        new { type = "path", d = "M46 26 L46 54 L74 26 L74 54 Z", fill = "#d96a00", stroke = Tinte },
        new { type = "text", x = 60, y = 18, text = "Ventil y = {y:0} %", size = 14, fill = "#d96a00", align = "center" },
        new { type = "line", x1 = 232, y1 = 238, x2 = 330, y2 = 238, stroke = Tinte, lineWidth = 14 },
        new { type = "line", x1 = 230, y1 = 238, x2 = 330, y2 = 238, stroke = Wasser, lineWidth = "1 + z/11" },
        new { type = "text", x = 285, y = 268, text = "Abfluss z = {z:0} %", size = 14, fill = "#8a4fbf", align = "center" },
        new { type = "line", x1 = 70, y1 = "250 - 9*w", x2 = 240, y2 = "250 - 9*w", stroke = "#4a5560", dash = new[] { 7, 5 } },
        new { type = "text", x = 246, y = "254 - 9*w", text = "Sollwert w", size = 14, fill = "#4a5560" },
        new { type = "group", visible = "regeln > 0.5", children = new object[] {
            new { type = "rect", x = 290, y = 40, w = 100, h = 44, r = 5, fill = "#e9f4ea", stroke = "#12946a" },
            new { type = "text", x = 340, y = 62, text = "Regler", size = 15, fill = Tinte, align = "center", middle = true },
            new { type = "arrow", x1 = 370, y1 = 215, x2 = 370, y2 = 86, stroke = "#0082c8" },
            new { type = "line", x1 = 232, y1 = 215, x2 = 370, y2 = 215, stroke = "#0082c8" },
            new { type = "text", x = 362, y = 208, text = "Messung x", size = 13, fill = "#0082c8", align = "right" },
            new { type = "arrow", x1 = 290, y1 = 52, x2 = 80, y2 = 44, stroke = "#d96a00" } } },
        new { type = "text", visible = "regeln < 0.5", x = 290, y = 62, text = "keine Messung", size = 14, fill = Grau },
    } }).Show(1.3);
var strip = Strip("Füllstand in cm", 150, new[] { "w", "x" }, new[] { "#4a5560", "#0082c8" }, 0, 20, styles: new[] { "dash", "" });
var stell = Strip("Ventil y und Abfluss z in %", 150, new[] { "y", "z" }, new[] { "#d96a00", "#8a4fbf" }, 0, 105);
Button("Neu beginnen", () => { sim.Restart(); strip.Clear(); stell.Clear(); });

// Zeitraffer: 5 s Prozesszeit je Sekunde
Live(dt => {
    bool regeln = art.Index == 1;
    hand.Enabled = art.Index == 2;
    stoer["Wert"] = z / 100;
    regler["Sollwert"] = w.Value;
    regler["Betriebsart"] = regeln ? 0 : 1;
    // Steuern: Ventilstellung, die bei 50 % Abfluss im Gleichgewicht genau zum Sollwert passt
    if (!regeln) regler["Handwert"] = art.Index == 0 ? 100 * Ab * 0.5 * Math.Sqrt(w) / Zu : hand.Value;
    sim.Advance(5 * dt);
    double x = sim["x"], y = sim["y"];
    strip.Band(w - 0.5, w + 0.5, "#cdebd9");
    strip.Add(sim.Time, w, x);
    stell.Add(sim.Time, y, z);
    foreach (var (n, v) in new[] { ("x", x), ("y", y), ("w", w.Value), ("z", z.Value), ("regeln", regeln ? 1.0 : 0) }) Signal(n, v);
    Readout("Füllstand x", x, "cm", 1, Math.Abs(w - x) <= 0.5);
    Readout("Abweichung w − x", w - x, "cm", 1);
    Readout("Ventil y", y, "%", 0);
});
