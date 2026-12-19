// NOT, AND, OR, XOR mit klickbaren Eingängen, Lampen und mitlaufender Wahrheitstabelle
bool A = false, B = true;
// Die vier Gatter als Blöcke; ein Schritt genügt
var m = new Model(0.01, 0.01);
var ea = m.Add("Constant", new { Wert = 0 }, "A"); var eb = m.Add("Constant", new { Wert = 0 }, "B");
var gatter = new (string Name, string Zeichen, int Operator)[] { ("NOT A", "1", 5), ("A AND B", "&", 0), ("A OR B", "≥1", 1), ("A XOR B", "=1", 2) };
for (int i = 0; i < 4; i++) {
    var g = m.Add("LogicalOperator", new { gatter[i].Operator }, "G" + i);
    m.Connect(ea, g.In(0)); if (i > 0) m.Connect(eb, g.In(1));
    m.Connect(g, m.Add("ToWorkspace", new { Variable = "q" + i }));
}
double[] Rechne(bool a, bool b) {
    ea["Wert"] = a; eb["Wert"] = b;
    var r = Simulate(m).Out;
    return Enumerable.Range(0, 4).Select(i => r["q" + i].Y[^1]).ToArray();
}
var tabelle = Enumerable.Range(0, 4).Select(z => Rechne(z / 2 == 1, z % 2 == 1)).ToArray();

const string Tinte = "#1d252c", An = "#d96a00", Aus = "#8b969e";
string Farbe(string s) => $"{s} > 0.5 ? '{An}' : '{Aus}'";
var o = new List<object>();
// Eingänge als Schalter
foreach (var (id, y) in new[] { ("A", 70), ("B", 190) }) {
    o.Add(new { type = "rect", id, x = 20, y = y - 24, w = 84, h = 48, r = 24, fill = $"{id} > 0.5 ? '#ffe0c2' : '#f3f6f8'", stroke = Farbe(id), lineWidth = 3, onClick = new { } });
    o.Add(new { type = "text", x = 62, y, text = id + " = {" + id + ":0}", size = 18, bold = true, align = "center", middle = true, fill = Tinte });
}
o.Add(new { type = "text", x = 62, y = 135, text = "anklicken", size = 13, align = "center", middle = true, fill = "#5f6b76" });
for (int i = 0; i < 4; i++) {
    int x = 190 + 160 * i;
    // Gatter nach DIN EN 60617: Kasten mit Zeichen, Negation als Kreis am Ausgang
    o.Add(new { type = "rect", x, y = 50, w = 60, h = 84, fill = "white", stroke = Tinte, lineWidth = 2 });
    o.Add(new { type = "text", x = x + 30, y = 78, text = gatter[i].Zeichen, size = 20, bold = true, align = "center", middle = true, fill = Tinte });
    o.Add(new { type = "line", x1 = x - 22, y1 = i == 0 ? 92 : 72, x2 = x, y2 = i == 0 ? 92 : 72, stroke = Farbe("A"), lineWidth = 3 });
    o.Add(new { type = "text", x = x - 28, y = i == 0 ? 92 : 72, text = "A", size = 14, align = "right", middle = true, fill = Tinte });
    if (i > 0) {
        o.Add(new { type = "line", x1 = x - 22, y1 = 112, x2 = x, y2 = 112, stroke = Farbe("B"), lineWidth = 3 });
        o.Add(new { type = "text", x = x - 28, y = 112, text = "B", size = 14, align = "right", middle = true, fill = Tinte });
    }
    o.Add(new { type = "line", x1 = x + (i == 0 ? 70 : 60), y1 = 92, x2 = x + 82, y2 = 92, stroke = Farbe("q" + i), lineWidth = 3 });
    if (i == 0) o.Add(new { type = "circle", x = x + 65, y = 92, r = 5, fill = "white", stroke = Tinte, lineWidth = 2 });
    o.Add(new { type = "circle", x = x + 96, y = 92, r = 14, fill = $"q{i} > 0.5 ? '#ffd23f' : 'white'", stroke = Tinte, lineWidth = 2 });
    o.Add(new { type = "text", x = x + 30, y = 36, text = gatter[i].Name, size = 15, bold = true, align = "center", fill = Tinte });
}
// Wahrheitstabelle, die aktive Zeile ist markiert
var spalten = new[] { "A", "B" }.Concat(gatter.Select(g => g.Name)).ToArray();
int[] sx = { 190, 240, 330, 440, 550, 660 };
o.Add(new { type = "line", x1 = 165, y1 = 186, x2 = 710, y2 = 186, stroke = Tinte });
o.Add(new { type = "line", x1 = 268, y1 = 162, x2 = 268, y2 = 318, stroke = "#aab6bf" });
for (int k = 0; k < 6; k++) o.Add(new { type = "text", x = sx[k], y = 178, text = spalten[k], size = 15, bold = true, align = "center", fill = Tinte });
for (int z = 0; z < 4; z++) {
    o.Add(new { type = "rect", visible = $"zeile == {z}", x = 165, y = 190 + 32 * z, w = 545, h = 30, r = 4, fill = "#d9ecf7", stroke = "none" });
    var werte = new double[] { z / 2, z % 2 }.Concat(tabelle[z]).ToArray();
    for (int k = 0; k < 6; k++) o.Add(new { type = "text", x = sx[k], y = 205 + 32 * z, text = werte[k].ToString("0"), size = 17, bold = werte[k] > 0.5, align = "center", middle = true, fill = werte[k] > 0.5 ? An : "#5f6b76" });
}
Scene(new { width = 840, height = 330, background = "white", objects = o }).Show();
OnClick(id => { if (id == "A") A = !A; if (id == "B") B = !B; });

Interact(() => {
    var q = Rechne(A, B);
    Signal("A", A ? 1 : 0); Signal("B", B ? 1 : 0); Signal("zeile", (A ? 2 : 0) + (B ? 1 : 0));
    for (int i = 0; i < 4; i++) { Signal("q" + i, q[i]); Readout(gatter[i].Name, q[i], "", 0); }
});
