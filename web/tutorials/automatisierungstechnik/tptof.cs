// TP, TOF und nachtriggerbares Monoflop an demselben Taster
var PT = Slider("Zeit PT", 1, 10, 5, "s", 1);
var klemmt = Toggle("Taster klemmt", false);
double druck = 0;
Button("Taster drücken", () => druck = 0.3);

var m = new Model(double.PositiveInfinity, 0.01);
var ein = m.Add("Constant", new { Wert = 0 }, "Taster");
var tp = m.Add("TP", new { PT = 5 }, "TP"); var tof = m.Add("TOF", new { PT = 5 }, "TOF"); var mono = m.Add("Monoflop", new { Dauer = 5, Nachtriggerbar = 1 }, "Monoflop");
var alle = new[] { tp, tof, mono };
for (int i = 0; i < 3; i++) { m.Connect(ein, alle[i]); m.Connect(alle[i], m.Add("ToWorkspace", new { Variable = "q" + i })); }
var sim = Start(m);

const string Tinte = "#1d252c";
string[] name = { "TP", "TOF", "Monoflop, nachtriggerbar" };
var o = new List<object> {
    new { type = "circle", x = 90, y = 100, r = 44, fill = "#eef1f4", stroke = Tinte, lineWidth = 3 },
    new { type = "circle", x = 90, y = 100, r = "u > 0.5 ? 26 : 31", fill = "u > 0.5 ? '#d96a00' : '#ffb36b'", stroke = Tinte, lineWidth = 2 },
    new { type = "text", x = 90, y = 172, text = "Taster = {u:0}", size = 16, bold = true, align = "center", fill = Tinte } };
for (int i = 0; i < 3; i++) {
    int x = 270 + 190 * i;
    o.Add(new { type = "circle", visible = $"q{i} > 0.5", x, y = 90, r = 58, fill = "#fff3c4", stroke = "none" });
    o.Add(new { type = "circle", x, y = 90, r = 32, fill = $"q{i} > 0.5 ? '#ffd23f' : 'white'", stroke = Tinte, lineWidth = 3 });
    o.Add(new { type = "rect", x = x - 14, y = 122, w = 28, h = 18, fill = "#8b969e", stroke = Tinte });
    o.Add(new { type = "text", x, y = 172, text = name[i], size = 16, bold = true, align = "center", fill = Tinte });
}
Scene(new { width = 760, height = 195, background = "white", objects = o }).Show(1);
var strip = Strip("Zeitdiagramm (von oben: Taster, TP, TOF, Monoflop)", 25, new[] { "Taster", "TP", "TOF", "Monoflop" }, new[] { "#4a5560", "#0082c8", "#d96a00", "#12946a" }, -0.2, 4.2, styles: new[] { "stairs", "stairs", "stairs", "stairs" });
var an = new double[3];

Live(dt => {
    bool u = klemmt || druck > 0;
    druck -= dt;
    ein["Wert"] = u; tp["PT"] = PT.Value; tof["PT"] = PT.Value; mono["Dauer"] = PT.Value;
    sim.Advance(dt);
    var q = new[] { sim["q0"], sim["q1"], sim["q2"] };
    strip.Add(sim.Time, 3 + (u ? 0.7 : 0), 2 + 0.7 * q[0], 1 + 0.7 * q[1], 0.7 * q[2]);
    Signal("u", u ? 1 : 0);
    for (int i = 0; i < 3; i++) {
        Signal("q" + i, q[i]);
        an[i] = q[i] > 0.5 ? an[i] + dt : 0;
        Readout(i == 2 ? "Monoflop" : name[i], q[i] > 0.5 ? $"an seit {Decimal(an[i], 1)} s" : "aus");
    }
});
