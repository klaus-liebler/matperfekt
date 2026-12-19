// De Morgan an der Öffner-Kette: NOT (B1 AND B2 AND B3) = NOT B1 OR NOT B2 OR NOT B3
var zu = new[] { true, true, true };
OnClick(id => { int i = id[^1] - '1'; zu[i] = !zu[i]; });
Button("Alle schließen", () => Array.Fill(zu, true));

var m = new Model(0.01, 0.01);
var b = Enumerable.Range(1, 3).Select(i => m.Add("Constant", new { Wert = 1 }, "B" + i)).ToArray();
var nand = m.Add("LogicalOperator", new { Operator = 3, Eingaenge = 3 }, "AND_negiert");
var oder = m.Add("LogicalOperator", new { Operator = 1, Eingaenge = 3 }, "OR");
var und = m.Add("LogicalOperator", new { Operator = 0, Eingaenge = 3 }, "AND_falsch");
for (int i = 0; i < 3; i++) {
    var nicht = m.Add("LogicalOperator", new { Operator = 5 }, "NOT" + (i + 1));
    m.Connect(b[i], nand.In(i)); m.Connect(b[i], nicht); m.Connect(nicht, oder.In(i)); m.Connect(nicht, und.In(i));
}
foreach (var (n, q) in new[] { ("m1", nand), ("m2", oder), ("m3", und) }) m.Connect(q, m.Add("ToWorkspace", new { Variable = n }));

const string Tinte = "#1d252c", An = "#d96a00", Aus = "#8b969e";
string F(string s) => $"{s} > 0.5 ? '{An}' : '{Aus}'";
var o = new List<object>();
for (int i = 1; i <= 3; i++) {
    int x = 40 + 190 * (i - 1);
    // Haube: klappt beim Öffnen auf
    o.Add(new { type = "rect", id = "Haube" + i, x, y = 40, w = 120, h = 110, r = 6, fill = "#f3f6f8", stroke = "#c5ced5", onClick = new { } });
    o.Add(new { type = "rect", x = x + 20, y = 100, w = 80, h = 36, fill = "#dde3e8", stroke = Tinte });
    o.Add(new { type = "group", x = x + 20, y = 98, rotate = $"B{i} > 0.5 ? 0 : -48", children = new object[] { new { type = "rect", x = 0, y = -8, w = 80, h = 8, fill = "#0082c8", stroke = Tinte } } });
    o.Add(new { type = "text", x = x + 60, y = 28, text = $"B{i} = {{B{i}:0}}", size = 16, bold = true, align = "center", fill = Tinte });
}
string[] text = { "NOT (B1 AND B2 AND B3)", "NOT B1 OR NOT B2 OR NOT B3", "NOT B1 AND NOT B2 AND NOT B3" };
string[] name = { "NOT vor der Klammer", "nach De Morgan", "falsch umgeformt" };
for (int k = 1; k <= 3; k++) {
    int y = 190 + 46 * (k - 1);
    o.Add(new { type = "text", x = 40, y, text = name[k - 1], size = 15, middle = true, fill = k == 3 ? "#b3261e" : "#5f6b76" });
    o.Add(new { type = "text", x = 200, y, text = text[k - 1], size = 16, middle = true, fill = Tinte });
    o.Add(new { type = "line", x1 = 480, y1 = y, x2 = 520, y2 = y, stroke = F("m" + k), lineWidth = 4 });
    o.Add(new { type = "circle", x = 537, y, r = 16, fill = $"m{k} > 0.5 ? '#ff6b5e' : 'white'", stroke = Tinte, lineWidth = 2 });
    o.Add(new { type = "text", x = 537, y, text = $"{{m{k}:0}}", size = 15, bold = true, align = "center", middle = true, fill = Tinte });
    o.Add(new { type = "text", visible = $"m{k} != m1", x = 561, y, text = "✗", size = 20, bold = true, middle = true, fill = "#b3261e" });
}
Scene(new { width = 600, height = 310, background = "white", objects = o }).Show();

Interact(() => {
    for (int i = 0; i < 3; i++) { b[i]["Wert"] = zu[i]; Signal("B" + (i + 1), zu[i] ? 1 : 0); }
    var r = Simulate(m).Out;
    double m1 = r["m1"].Y[^1], m2 = r["m2"].Y[^1], m3 = r["m3"].Y[^1];
    Signal("m1", m1); Signal("m2", m2); Signal("m3", m3);
    int offen = zu.Count(q => !q);
    Readout("Wirklich offen", offen == 0 ? "keine Haube" : offen == 1 ? "eine Haube" : $"{offen} Hauben");
    Readout("NOT (B1 AND B2 AND B3)", m1, "", 0, m1 > 0.5 == offen > 0);
    Readout("NOT B1 OR NOT B2 OR NOT B3", m2, "", 0, m2 > 0.5 == offen > 0);
    Readout("NOT B1 AND NOT B2 AND NOT B3", m3, "", 0, m3 > 0.5 == offen > 0);
});
