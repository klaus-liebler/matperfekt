// Wahrheitstabelle → DNF am Beispiel der 2-von-3-Auswahl. Sensoren und Ergebnisspalte sind anklickbar.
var b = new[] { true, false, true };
var zweiVonDrei = new double[] { 0, 0, 0, 1, 0, 1, 1, 1 };
var tab = (double[])zweiVonDrei.Clone();
Button("2-von-3 laden", () => tab = (double[])zweiVonDrei.Clone());
Button("Spalte Q leeren", () => tab = new double[8]);
OnClick(id => {
    int i = id[1] - '1';
    if (id[0] == 'B') b[i] = !b[i]; else tab[i] = 1 - tab[i];
});

// Wahrheitstabelle als Baustein und die kurze Formel aus Gattern
var m = new Model(0.01, 0.01);
var e = Enumerable.Range(1, 3).Select(i => m.Add("Constant", new { Wert = 0 }, "B" + i)).ToArray();
var lut = m.Add("TruthTable", new { Eingaenge = 3, Tabelle = zweiVonDrei }, "Tabelle");
var orBlock = m.Add("LogicalOperator", new { Operator = 1, Eingaenge = 3 }, "OR");
var paare = new[] { (0, 1), (0, 2), (1, 2) };
for (int k = 0; k < 3; k++) {
    m.Connect(e[k], lut.In(k));
    var andBlock = m.Add("LogicalOperator", new { Operator = 0 }, "AND" + (k + 1));
    m.Connect(e[paare[k].Item1], andBlock.In(0)); m.Connect(e[paare[k].Item2], andBlock.In(1)); m.Connect(andBlock, orBlock.In(k));
}
m.Connect(lut, m.Add("ToWorkspace", new { Variable = "q" })); m.Connect(orBlock, m.Add("ToWorkspace", new { Variable = "kurz" }));

const string Tinte = "#1d252c", An = "#d96a00", Grau = "#5f6b76";
var o = new List<object>();
for (int i = 1; i <= 3; i++) {
    int y = 60 + 80 * (i - 1);
    o.Add(new { type = "circle", id = "B" + i, x = 60, y, r = 30, fill = $"B{i} > 0.5 ? '#ffe0c2' : '#f3f6f8'", stroke = $"B{i} > 0.5 ? '{An}' : '#8b969e'", lineWidth = 3, onClick = new { } });
    o.Add(new { type = "text", x = 60, y, text = $"B{i} = {{B{i}:0}}", size = 15, bold = true, align = "center", middle = true, fill = Tinte });
}
o.Add(new { type = "text", x = 60, y = 290, text = "1 = Überdruck", size = 13, align = "center", fill = Grau });
int[] sx = { 160, 205, 250, 320, 375 };
string[] kopf = { "B1", "B2", "B3", "Q", "AND-Term" };
for (int k = 0; k < 5; k++) o.Add(new { type = "text", x = sx[k], y = 30, text = kopf[k], size = 15, bold = true, align = k == 4 ? "left" : "center", fill = Tinte });
o.Add(new { type = "line", x1 = 135, y1 = 38, x2 = 645, y2 = 38, stroke = Tinte });
for (int z = 0; z < 8; z++) {
    int y = 56 + 31 * z;
    o.Add(new { type = "rect", visible = $"zeile == {z}", x = 135, y = y - 15, w = 510, h = 30, r = 4, fill = "#d9ecf7", stroke = "none" });
    for (int k = 0; k < 3; k++) o.Add(new { type = "text", x = sx[k], y, text = $"{(z >> (2 - k)) & 1}", size = 16, align = "center", middle = true, fill = Grau });
    o.Add(new { type = "rect", id = "Q" + (z + 1), x = 302, y = y - 13, w = 36, h = 26, r = 4, fill = $"t{z} > 0.5 ? '#ffe0c2' : 'white'", stroke = "#aab6bf", onClick = new { } });
    o.Add(new { type = "text", x = sx[3], y, text = $"{{t{z}:0}}", size = 17, bold = true, align = "center", middle = true, fill = Tinte });
    string term = string.Join(" AND ", Enumerable.Range(0, 3).Select(k => ((z >> (2 - k)) & 1) == 1 ? $"B{k + 1}" : $"NOT B{k + 1}"));
    o.Add(new { type = "text", visible = $"t{z} > 0.5", x = sx[4], y, text = term, size = 15, middle = true, fill = Tinte });
}
o.Add(new { type = "circle", x = 715, y = 140, r = 40, fill = "q > 0.5 ? '#ff6b5e' : 'white'", stroke = Tinte, lineWidth = 3 });
o.Add(new { type = "text", x = 715, y = 140, text = "Q = {q:0}", size = 18, bold = true, align = "center", middle = true, fill = Tinte });
o.Add(new { type = "text", x = 715, y = 205, text = "{meldung}", size = 16, align = "center", fill = Tinte });
Scene(new { width = 800, height = 310, background = "white", objects = o }).Show();

Interact(() => {
    for (int i = 0; i < 3; i++) { e[i]["Wert"] = b[i]; Signal("B" + (i + 1), b[i] ? 1 : 0); }
    lut["Tabelle"] = (double[])tab.Clone();
    var r = Simulate(m).Out;
    double q = r["q"].Y[^1], kurz = r["kurz"].Y[^1];
    Signal("zeile", (b[0] ? 4 : 0) + (b[1] ? 2 : 0) + (b[2] ? 1 : 0));
    for (int z = 0; z < 8; z++) Signal("t" + z, tab[z]);
    Signal("q", q); Signal("meldung", q > 0.5 ? "Überdruck: abschalten" : "kein Alarm");
    int terme = (int)tab.Sum();
    Readout("Wahrheitstabelle", q, "", 0);
    Readout("Kurze Formel 2-von-3", kurz, "", 0, tab.SequenceEqual(zweiVonDrei) ? kurz == q : null);
    Readout("DNF", terme == 0 ? "immer 0" : terme == 8 ? "immer 1" : $"{terme} AND-Terme, mit OR verbunden");
});
