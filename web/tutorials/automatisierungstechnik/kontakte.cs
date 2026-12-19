// Logik als Kontaktschaltung: Reihe = AND, Parallel = OR, Öffner = NOT; Kontakte anklicken
var schaltungen = new[] { "Reihe: S1 AND S2", "Parallel: S1 OR S2", "Öffner: NOT S1", "Gemischt: (S1 OR S2) AND S3" };
var art = Choice("Schaltung", schaltungen);
var s = new bool[3];
OnClick(id => { int i = id[^1] - '1'; s[i] = !s[i]; });
Button("Alle loslassen", () => Array.Clear(s));

const string Tinte = "#1d252c", An = "#d96a00", Aus = "#8b969e";
string F(string v) => $"{v} > 0.5 ? '{An}' : '{Aus}'";
object L(double x1, double y1, double x2, double y2, string v) => new { type = "line", x1, y1, x2, y2, stroke = F(v), lineWidth = 4 };
// Kontakt von x bis x + 70; leitet: Signal „leitet“; Klickfläche mit der Nummer des Schalters
object[] Kontakt(string id, int nr, double x, double y, string leitet, bool oeffner) => new object[] {
    new { type = "rect", id = $"{id}{nr}", x = x - 8, y = y - 52, w = 86, h = 74, r = 6, fill = $"s{nr} > 0.5 ? '#fff0e0' : '#f3f6f8'", stroke = "#c5ced5", onClick = new { } },
    new { type = "line", x1 = x, y1 = y, x2 = x + 14, y2 = y, stroke = Tinte, lineWidth = 3 },
    new { type = "line", x1 = x + 56, y1 = y, x2 = x + 70, y2 = y, stroke = Tinte, lineWidth = 3 },
    new { type = "line", x1 = x + 14, y1 = y, x2 = x + 58, y2 = oeffner ? $"{leitet} > 0.5 ? {y} : {y + 14}" : $"{leitet} > 0.5 ? {y} : {y - 18}", stroke = Tinte, lineWidth = 3 },
    new { type = "line", visible = oeffner ? 1 : 0, x1 = x + 56, y1 = y, x2 = x + 56, y2 = y - 9, stroke = Tinte, lineWidth = 3 },
    new { type = "text", x = x + 35, y = y - 33, text = $"S{nr}" + (oeffner ? " (Öffner)" : ""), size = 15, bold = true, align = "center", fill = Tinte } };
object Gruppe(int nr, params object[][] teile) => new { type = "group", visible = $"art == {nr}", children = teile.SelectMany(t => t).ToArray() };
const double Y = 130;
Scene(new { width = 720, height = 260, background = "white", objects = new object[] {
    new { type = "line", x1 = 40, y1 = 20, x2 = 40, y2 = 240, stroke = An, lineWidth = 6 },
    new { type = "text", x = 52, y = 34, text = "24 V", size = 15, fill = Tinte },
    new { type = "line", x1 = 680, y1 = 20, x2 = 680, y2 = 240, stroke = Tinte, lineWidth = 6 },
    new { type = "text", x = 668, y = 34, text = "0 V", size = 15, fill = Tinte, align = "right" },
    Gruppe(0, new[] { L(40, Y, 160, Y, "ein"), L(230, Y, 360, Y, "c1"), L(430, Y, 570, Y, "q") }, Kontakt("a", 1, 160, Y, "c1", false), Kontakt("a", 2, 360, Y, "c2", false)),
    Gruppe(1, new[] { L(40, Y, 160, Y, "ein"), L(160, 80, 160, 190, "ein"), L(160, 80, 230, 80, "ein"), L(160, 190, 230, 190, "ein"),
        L(300, 80, 380, 80, "q"), L(300, 190, 380, 190, "q"), L(380, 80, 380, 190, "q"), L(380, Y, 570, Y, "q") },
        Kontakt("b", 1, 230, 80, "c1", false), Kontakt("b", 2, 230, 190, "c2", false)),
    Gruppe(2, new[] { L(40, Y, 260, Y, "ein"), L(330, Y, 570, Y, "q") }, Kontakt("c", 1, 260, Y, "c1", true)),
    Gruppe(3, new[] { L(40, Y, 110, Y, "ein"), L(110, 80, 110, 190, "ein"), L(110, 80, 160, 80, "ein"), L(110, 190, 160, 190, "ein"),
        L(230, 80, 290, 80, "mitte"), L(230, 190, 290, 190, "mitte"), L(290, 80, 290, 190, "mitte"), L(290, Y, 400, Y, "mitte"), L(470, Y, 570, Y, "q") },
        Kontakt("d", 1, 160, 80, "c1", false), Kontakt("d", 2, 160, 190, "c2", false), Kontakt("d", 3, 400, Y, "c3", false)),
    new { type = "circle", x = 596, y = Y, r = 26, fill = "q > 0.5 ? '#ffd23f' : 'white'", stroke = Tinte, lineWidth = 3 },
    new { type = "line", x1 = 578, y1 = Y - 18, x2 = 614, y2 = Y + 18, stroke = Tinte, lineWidth = 2 }, new { type = "line", x1 = 578, y1 = Y + 18, x2 = 614, y2 = Y - 18, stroke = Tinte, lineWidth = 2 },
    new { type = "line", x1 = 622, y1 = Y, x2 = 680, y2 = Y, stroke = Tinte, lineWidth = 4 },
    new { type = "text", x = 596, y = 182, text = "H1", size = 15, bold = true, align = "center", fill = Tinte },
} }).Show();

Interact(() => {
    int k = art.Index;
    bool c1 = k == 2 ? !s[0] : s[0], c2 = s[1], c3 = s[2], mitte = c1 || c2;
    bool q = k switch { 0 => c1 && c2, 1 => c1 || c2, 2 => c1, _ => mitte && c3 };
    Signal("art", k); Signal("ein", 1);
    foreach (var (n, v) in new[] { ("s1", s[0]), ("s2", s[1]), ("s3", s[2]), ("c1", c1), ("c2", c2), ("c3", c3), ("mitte", mitte), ("q", q) }) Signal(n, v ? 1 : 0);
    int benutzt = k == 2 ? 1 : k == 3 ? 3 : 2;
    for (int i = 0; i < benutzt; i++) Readout($"S{i + 1}", s[i] ? "1, betätigt" : "0, nicht betätigt");
    Readout("Lampe H1", q ? "1, leuchtet" : "0, dunkel");
    Readout("Gleichung", "H1 := " + schaltungen[k].Split(": ")[1]);
});
