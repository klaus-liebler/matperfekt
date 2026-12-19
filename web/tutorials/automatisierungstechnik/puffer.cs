// CTUD: Puffer zwischen zwei Maschinen, Verriegelung mit QU und QD, falscher Zählerstand nach Handentnahme
var rein = Slider("Maschine A liefert", 10, 120, 70, "Teile/min", 0);
var raus = Slider("Maschine B verbraucht", 10, 120, 40, "Teile/min", 0);
var riegel = Toggle("Verriegelung mit QU und QD", true);
const int Platz = 12, Ende = 15; // Vorgabewert PV und mechanische Grenze des Puffers
int echt = 4; double tA = 0, tB = 0, abgleich = 0; int stau = 0, leerlauf = 0;

var m = new Model(double.PositiveInfinity, 0.01);
var cu = m.Add("Constant", new { Wert = 0 }, "Lichtschranke_A"); var cd = m.Add("Constant", new { Wert = 0 }, "Lichtschranke_B");
var r = m.Add("Constant", new { Wert = 0 }, "Abgleich"); var ld = m.Add("Constant", new { Wert = 0 }, "Laden");
var ctud = m.Add("CTUD", new { PV = Platz }, "CTUD");
m.Connect(cu, ctud.In(0)); m.Connect(cd, ctud.In(1)); m.Connect(r, ctud.In(2)); m.Connect(ld, ctud.In(3));
foreach (var (n, i) in new[] { ("qu", 0), ("qd", 1), ("cv", 2) }) m.Connect(ctud.Out(i), m.Add("ToWorkspace", new { Variable = n }));
var sim = Start(m);
// Der Puffer beginnt mit vier Teilen: vier Impulse auf CU
for (int i = 0; i < 4; i++) { cu["Wert"] = 1; sim.Advance(0.02); cu["Wert"] = 0; sim.Advance(0.02); }
Button("Teil von Hand entnehmen", () => { if (echt > 0) echt--; });
Button("Zähler auf 0 (R)", () => abgleich = 0.1);

const string Tinte = "#1d252c";
object[] Maschine(int x, string name, string an, string text) => new object[] {
    new { type = "rect", x, y = 60, w = 110, h = 90, r = 6, fill = $"{an} > 0.5 ? '#d7f0df' : '#f6dcd9'", stroke = Tinte, lineWidth = 2 },
    new { type = "text", x = x + 55, y = 98, text = name, size = 17, bold = true, align = "center", fill = Tinte },
    new { type = "text", x = x + 55, y = 124, text, size = 14, align = "center", fill = Tinte } };
var o = new List<object>(Maschine(20, "Maschine A", "anA", "{textA}"));
o.AddRange(Maschine(670, "Maschine B", "anB", "{textB}"));
for (int i = 0; i < Ende; i++) {
    // Die Teile rücken nach: Platz 0 liegt rechts vor Maschine B
    int x = 626 - 33 * i;
    o.Add(new { type = "rect", x, y = 100, w = 29, h = 29, r = 3, fill = i < Platz ? "#eef1f4" : "#fbeceb", stroke = "#c5ced5" });
    o.Add(new { type = "rect", visible = $"echt > {i}", x, y = 100, w = 29, h = 29, r = 3, fill = "#d9a441", stroke = Tinte });
}
o.Add(new { type = "line", x1 = 262, y1 = 84, x2 = 262, y2 = 140, stroke = "#b3261e", lineWidth = 2, dash = new[] { 5, 4 } });
o.Add(new { type = "text", x = 262, y = 76, text = $"PV = {Platz}", size = 14, align = "center", fill = "#b3261e" });
o.Add(new { type = "text", x = 400, y = 40, text = "CV = {cv:0}", size = 24, bold = true, align = "center", fill = "#8a4fbf" });
o.Add(new { type = "text", x = 400, y = 168, text = "QU (voll) = {qu:0}     QD (leer) = {qd:0}", size = 16, align = "center", fill = Tinte });
Scene(new { width = 800, height = 185, background = "white", objects = o }).Show(1.1);
var strip = Strip("Teile im Puffer", 40, new[] { "CV (Zähler)", "wirklich vorhanden", "PV" }, new[] { "#8a4fbf", "#d9a441", "#4a5560" }, -4, 17, styles: new[] { "stairs", "stairs", "dash" });

Live(dt => {
    bool anA = !riegel || sim["qu"] < 0.5, anB = !riegel || sim["qd"] < 0.5;
    bool plus = false, minus = false;
    if (anA && (tA += dt) >= 60 / rein) { tA = 0; if (echt < Ende) { echt++; plus = true; } else stau++; }
    if (anB && (tB += dt) >= 60 / raus) { tB = 0; if (echt > 0) { echt--; minus = true; } else leerlauf++; }
    cu["Wert"] = plus; cd["Wert"] = minus; r["Wert"] = abgleich > 0; abgleich -= dt;
    sim.Advance(0.01);
    cu["Wert"] = 0; cd["Wert"] = 0;
    sim.Advance(Math.Max(0.01, dt - 0.01));
    double cv = sim["cv"], qu = sim["qu"], qd = sim["qd"];
    strip.Add(sim.Time, cv, echt, Platz);
    foreach (var (n, v) in new[] { ("cv", cv), ("qu", qu), ("qd", qd), ("echt", echt), ("anA", anA ? 1 : 0), ("anB", anB ? 1 : 0) }) Signal(n, v);
    Signal("textA", !anA ? "gesperrt (QU)" : echt >= Ende ? "Stau" : "liefert"); Signal("textB", !anB ? "gesperrt (QD)" : echt <= 0 ? "greift ins Leere" : "verbraucht");
    Readout("CV", cv, "", 0, cv == echt);
    Readout("Wirklich im Puffer", echt, "", 0);
    Readout("Stau an Maschine A", stau, "", 0, stau == 0);
    Readout("Leergriffe von Maschine B", leerlauf, "", 0, leerlauf == 0);
});
