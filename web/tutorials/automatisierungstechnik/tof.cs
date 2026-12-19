// Ausschaltverzögerung TOF: Der Lüfter läuft nach der Pumpe weiter. Wärme als Zwei-Massen-Modell (Wicklung, Gehäuse)
var pumpe = Toggle("Pumpe ein", true);
var PT = Slider("Nachlaufzeit PT", 0, 40, 20, "s", 0);
var raffer = Slider("Zeitraffer", 1, 5, 2, "×", 0);

var m = new Model(double.PositiveInfinity, 0.02);
var ein = m.Add("Constant", new { Wert = 0 }, "Pumpe");
var tof = m.Add("TOF", new { PT = 20 }, "TOF");
m.Chain(ein, tof);
m.Connect(tof, m.Add("ToWorkspace", new { Variable = "q" })); m.Connect(tof.Out(1), m.Add("ToWorkspace", new { Variable = "et" }));
var sim = Start(m).Advance(0.02);
double wicklung = 25, gehaeuse = 25, wP = 0, wL = 0;

const string Tinte = "#1d252c", An = "#d96a00";
object[] Rad(int x, int y, int r, string w, int n, string farbe) => new object[] {
    new { type = "circle", x, y, r, fill = "white", stroke = Tinte, lineWidth = 3 },
    new { type = "group", x, y, rotate = w, children = Enumerable.Range(0, n).Select(i => (object)new { type = "line", x1 = 0, y1 = 0, x2 = (r - 8) * Math.Cos(i * 2 * Math.PI / n), y2 = (r - 8) * Math.Sin(i * 2 * Math.PI / n), stroke = farbe, lineWidth = 7 }).ToArray() } };
Scene(new { width = 760, height = 220, background = "white", objects = new object[] {
    new { type = "rect", x = 40, y = 70, w = 120, h = 90, r = 6, fill = "T > 70 ? '#f3a79b' : T > 50 ? '#f8d3a8' : '#e3e8ec'", stroke = Tinte, lineWidth = 2 },
    new { type = "text", x = 100, y = 115, text = "{T:0} °C", size = 20, bold = true, align = "center", middle = true, fill = Tinte },
    new { type = "text", x = 130, y = 40, text = "Pumpe P1", size = 16, bold = true, align = "center", fill = Tinte },
    new { type = "line", x1 = 160, y1 = 115, x2 = 190, y2 = 115, stroke = Tinte, lineWidth = 6 },
    new { type = "rect", x = 340, y = 55, w = 130, h = 120, fill = "white", stroke = Tinte, lineWidth = 2 }, new { type = "text", x = 405, y = 43, text = "TOF", size = 18, bold = true, align = "center", fill = Tinte },
    new { type = "line", x1 = 290, y1 = 85, x2 = 340, y2 = 85, stroke = $"u > 0.5 ? '{An}' : '#8b969e'", lineWidth = 4 }, new { type = "line", x1 = 470, y1 = 85, x2 = 560, y2 = 85, stroke = $"q > 0.5 ? '{An}' : '#8b969e'", lineWidth = 4 },
    new { type = "text", x = 350, y = 85, text = "IN", size = 16, middle = true, fill = Tinte }, new { type = "text", x = 460, y = 85, text = "Q", size = 16, align = "right", middle = true, fill = Tinte },
    new { type = "text", x = 332, y = 140, text = "{pt:0} s", size = 15, align = "right", middle = true, fill = Tinte }, new { type = "text", x = 350, y = 140, text = "PT", size = 16, middle = true, fill = Tinte },
    new { type = "text", x = 460, y = 140, text = "ET", size = 16, align = "right", middle = true, fill = Tinte }, new { type = "text", x = 480, y = 140, text = "{et:1} s", size = 15, middle = true, fill = Tinte },
    new { type = "rect", x = 350, y = 157, w = 110, h = 10, fill = "#eef1f4", stroke = "#aab6bf" }, new { type = "rect", x = 350, y = 157, w = "110*anteil", h = 10, fill = "#8a4fbf", stroke = "none" },
    new { type = "text", x = 620, y = 30, text = "Lüfter M2", size = 16, bold = true, align = "center", fill = Tinte },
    new { type = "text", x = 620, y = 185, text = "{luefter}", size = 16, bold = true, align = "center", fill = "q > 0.5 ? '#08703a' : '#5f6b76'" },
}.Concat(Rad(228, 115, 38, "wP", 3, "#0082c8")).Concat(Rad(620, 100, 55, "wL", 4, "#12946a")).ToArray() }).Show(1.3);
var strip = Strip("Zeitdiagramm (von oben: IN, Q, ET/PT)", 60, new[] { "IN", "Q", "ET/PT" }, new[] { "#0082c8", "#d96a00", "#8a4fbf" }, -0.2, 3.2, styles: new[] { "stairs", "stairs", "" });
var temp = Strip("Gehäusetemperatur in °C", 60, new[] { "T" }, new[] { "#b3261e" }, 20, 100);

Live(dt => {
    double d = dt * raffer;
    ein["Wert"] = pumpe; tof["PT"] = PT.Value;
    sim.Advance(d);
    double q = sim["q"], et = sim["et"], u = pumpe ? 1 : 0, anteil = PT > 0 ? Math.Min(1, et / PT) : 0;
    // Die Wicklung heizt das Gehäuse, das Gehäuse gibt an die Luft ab, mit Lüfter zwölfmal so gut
    for (int i = 0; i < 10; i++) {
        double s = d / 10, fluss = (wicklung - gehaeuse) / 8;
        wicklung += s * (9.0 * u - fluss); gehaeuse += s * (fluss - (gehaeuse - 25) * (q > 0.5 ? 0.18 : 0.015));
    }
    wP += 260 * u * dt; wL += 320 * q * dt;
    strip.Add(sim.Time, 2.2 + 0.7 * u, 1.1 + 0.7 * q, 0.8 * anteil); temp.Add(sim.Time, gehaeuse);
    foreach (var (n, v) in new[] { ("u", u), ("q", q), ("et", et), ("pt", PT.Value), ("anteil", anteil), ("T", gehaeuse), ("wP", wP), ("wL", wL) }) Signal(n, v);
    Signal("luefter", q < 0.5 ? "steht" : u > 0.5 ? "läuft" : "läuft nach");
    Readout("Pumpe", u > 0.5 ? "läuft" : "steht");
    Readout("Lüfter", q < 0.5 ? "steht" : u > 0.5 ? "läuft" : $"läuft noch {Decimal(Math.Max(0, PT - et), 1)} s nach");
    Readout("Gehäusetemperatur", gehaeuse, "°C", 0, gehaeuse < 70);
});
