// Übung Treppenlicht: drei Taster, TOF oder TP mit 3 min, Vorwarnung über ET, Meldung bei klemmendem Taster
var art = Choice("Zeitglied", "TOF (nachtriggerbar)", "TP (fester Impuls)");
var vorwarnung = Toggle("Ausschaltvorwarnung", true);
var klemmt = Toggle("Taster S2 klemmt", false);
var raffer = Slider("Zeitraffer", 1, 30, 12, "×", 0);
var druck = new double[3];
for (int i = 0; i < 3; i++) { int n = i; Button("Taster S" + (i + 1), () => druck[n] = 0.4); }
OnClick(id => { if (id.StartsWith("S")) druck[id[1] - '1'] = 0.4; });
const double PT = 180;

var m = new Model(double.PositiveInfinity, 0.02);
var s = Enumerable.Range(1, 3).Select(i => m.Add("Constant", new { Wert = 0 }, "S" + i)).ToArray();
var oder = m.Add("LogicalOperator", new { Operator = 1, Eingaenge = 3 }, "S1_S2_S3");
for (int i = 0; i < 3; i++) m.Connect(s[i], oder.In(i));
var tof = m.Add("TOF", new { PT }, "TOF"); var tp = m.Add("TP", new { PT }, "TP"); var ton = m.Add("TON", new { PT = 60 }, "Klemmt");
m.Connect(oder, tof); m.Connect(oder, tp); m.Connect(oder, ton);
// Auswahl TOF oder TP für Q und ET
var wahl = m.Add("Constant", new { Wert = 0 }, "mit_TP");
BlockRef Wahl(Port a, Port b) { var w = m.Add("Switch", new { Schwelle = 0.5 }); m.Connect(b, w.In(0)); m.Connect(wahl, w.In(1)); m.Connect(a, w.In(2)); return w; }
var q = Wahl(tof.Out(0), tp.Out(0)); var et = Wahl(tof.Out(1), tp.Out(1));
// Vorwarnung: dunkel bei ET = 170,0 … 170,5 s und 171,0 … 171,5 s
BlockRef Grenze(double wert) { var v = m.Add("CompareToConstant", new { Operator = 5, Konstante = wert }); m.Connect(et, v); return v; }
BlockRef Gatter(int op, params BlockRef[] e) { var b = m.Add("LogicalOperator", new { Operator = op }); for (int i = 0; i < e.Length; i++) m.Connect(e[i], b.In(i)); return b; }
var dunkel = Gatter(1, Gatter(2, Grenze(PT - 10), Grenze(PT - 9.5)), Gatter(2, Grenze(PT - 9), Grenze(PT - 8.5)));
var warn = m.Add("Constant", new { Wert = 1 }, "Vorwarnung");
var licht = Gatter(0, q, Gatter(3, dunkel, warn));
foreach (var (n, b) in new[] { ("q", q), ("et", et), ("licht", licht), ("meldung", ton) }) m.Connect(b, m.Add("ToWorkspace", new { Variable = n }));
var sim = Start(m).Advance(0.02);

const string Tinte = "#1d252c";
var o = new List<object> { new { type = "rect", x = 40, y = 20, w = 420, h = 290, fill = "licht > 0.5 ? '#fff3c4' : '#4a5560'", stroke = Tinte, lineWidth = 3 } };
for (int i = 0; i < 3; i++) {
    int y = 310 - 96 * i; // Fußboden des Stockwerks
    if (i > 0) o.Add(new { type = "line", x1 = 40, y1 = y, x2 = 460, y2 = y, stroke = Tinte, lineWidth = 4 });
    if (i < 2) o.Add(new { type = "line", x1 = 190, y1 = y, x2 = 330, y2 = y - 96, stroke = "#8b969e", lineWidth = 9 });
    o.Add(new { type = "line", x1 = 250, y1 = y - 94, x2 = 250, y2 = y - 80, stroke = Tinte, lineWidth = 2 });
    o.Add(new { type = "circle", x = 250, y = y - 73, r = 9, fill = "licht > 0.5 ? '#ffd23f' : '#8b969e'", stroke = Tinte, lineWidth = 2 });
    o.Add(new { type = "circle", id = "S" + (i + 1), x = 90, y = y - 45, r = 20, fill = $"s{i} > 0.5 ? '#d96a00' : '#ffffff'", stroke = Tinte, lineWidth = 3, onClick = new { } });
    o.Add(new { type = "text", x = 90, y = y - 45, text = "S" + (i + 1), size = 14, bold = true, align = "center", middle = true, fill = Tinte });
}
o.AddRange(new object[] {
    new { type = "circle", x = 600, y = 100, r = 66, fill = "#f3f6f8", stroke = Tinte, lineWidth = 3 },
    new { type = "line", x1 = 600, y1 = 100, x2 = "600 + 56*sin(2*pi*et/180)", y2 = "100 - 56*cos(2*pi*et/180)", stroke = "#8a4fbf", lineWidth = 4 },
    new { type = "line", x1 = 600, y1 = 34, x2 = 600, y2 = 46, stroke = Tinte, lineWidth = 3 },
    new { type = "line", x1 = 600 - 66 * Math.Sin(Math.PI / 9), y1 = 100 - 66 * Math.Cos(Math.PI / 9), x2 = 600 - 52 * Math.Sin(Math.PI / 9), y2 = 100 - 52 * Math.Cos(Math.PI / 9), stroke = "#b3261e", lineWidth = 4 },
    new { type = "text", x = 600, y = 192, text = "ET = {et:0} s von 180 s", size = 16, bold = true, align = "center", fill = Tinte },
    new { type = "text", x = 600, y = 225, text = "{zustand}", size = 16, align = "center", fill = Tinte },
    new { type = "rect", visible = "meldung > 0.5", x = 500, y = 250, w = 200, h = 40, r = 6, fill = "#fbe3e0", stroke = "#b3261e", lineWidth = 2 },
    new { type = "text", visible = "meldung > 0.5", x = 600, y = 270, text = "Taster klemmt", size = 17, bold = true, align = "center", middle = true, fill = "#b3261e" },
});
Scene(new { width = 740, height = 330, background = "white", objects = o }).Show(1.8);
var strip = Strip("Zeitdiagramm (von oben: Taster, Licht, ET/PT)", 600, new[] { "Taster", "Licht", "ET/PT" }, new[] { "#0082c8", "#d96a00", "#8a4fbf" }, -0.2, 3.2, styles: new[] { "stairs", "stairs", "" });

Live(dt => {
    double f = raffer;
    if (sim.Time > 0 && sim["q"] > 0.5 && sim["et"] > PT - 12) f = Math.Min(f, 1.5); // Vorwarnung in Ruhe zeigen
    else if (sim.Time > 0 && sim["q"] > 0.5) f = Math.Min(f, Math.Max(1, (PT - 11.9 - sim["et"]) / dt)); // und nicht überspringen
    for (int i = 0; i < 3; i++) s[i]["Wert"] = druck[i] > 0 || i == 1 && klemmt;
    wahl["Wert"] = art.Index; warn["Wert"] = vorwarnung;
    sim.Advance(dt * f);
    bool taste = Enumerable.Range(0, 3).Any(i => druck[i] > 0) || klemmt;
    for (int i = 0; i < 3; i++) { Signal("s" + i, druck[i] > 0 || i == 1 && klemmt ? 1 : 0); druck[i] -= dt; }
    double an = sim["q"], zeit = sim["et"], l = sim["licht"];
    strip.Add(sim.Time, 2.2 + (taste ? 0.7 : 0), 1.1 + 0.7 * l, 0.8 * zeit / PT);
    Signal("licht", l); Signal("et", zeit); Signal("meldung", sim["meldung"]);
    Signal("zustand", an < 0.5 ? "Licht aus" : zeit > PT - 10 && vorwarnung ? "geht gleich aus" : $"noch {PT - zeit:0} s");
    Readout("Licht", l > 0.5 ? "an" : "aus");
    Readout("Restzeit", an > 0.5 ? PT - zeit : 0, "s", 0);
    Readout("Meldung", sim["meldung"] > 0.5 ? "Ein Taster klemmt" : "keine", sim["meldung"] < 0.5);
});
