// Glieder zusammenschalten: Reihe, Parallel und Kreis aus zwei Gliedern; Übertragungsfunktion und Endwert.
string Polynom(double[] p) {
    var teile = p.Select((c, i) => (c, n: p.Length - 1 - i)).Where(q => Math.Abs(q.c) >= 1e-9).Select(q => {
        double a = Math.Abs(q.c);
        string s = q.n == 0 ? "" : "s" + (q.n > 1 ? "⁰¹²³⁴⁵⁶⁷⁸⁹"[q.n].ToString() : "");
        string zahl = q.n > 0 && Math.Abs(a - 1) < 1e-9 ? "" : a.ToString("0.##").Replace('.', ',');
        return $"{(q.c < 0 ? "−" : "+")} {zahl}{s}";
    }).ToList();
    return teile.Count == 0 ? "0" : string.Join(" ", teile).TrimStart('+', ' ');
}
string Klammer(string p) => p.Contains(' ') ? $"({p})" : p;

string[] Arten = { "P", "I", "P-T1" };
var a1 = Choice("Glied 1", Arten, "P-T1");
var a2 = Choice("Glied 2", Arten, "P-T1");
var K1 = Slider("K_1", 0.1, 10, 2, "", 1);
var K2 = Slider("K_2", 0.1, 10, 1, "", 1);
var T1 = Slider("T_1", 0.1, 5, 1, "s", 1);
var T2 = Slider("T_2", 0.1, 5, 2, "s", 1);
var art = Choice("Schaltung", "Reihe", "Parallel", "Kreis");
Tf Baue(string a, double K, Slider T) {
    T.Enabled = a == "P-T1";
    return a == "P" ? Tf(new[] { K }, new[] { 1.0 }) : a == "I" ? Tf(new[] { K }, new[] { 1.0, 0 }) : Tf(new[] { K }, new[] { T.Value, 1 });
}

// Die Schaltung als Modell aus zwei Übertragungsblöcken, angezeigt und simuliert
Model Schaltung(Tf g1, Tf g2, string art) {
    var m = new Model(20, 0.02);
    BlockRef Bei(BlockRef b, double x, double y) { b.X = x; b.Y = y; return b; }
    var u = Bei(m.Add("Step", new { Zeit = 0, Endwert = 1 }, "u"), 20, 100);
    var y = Bei(m.Add("ToWorkspace", new { Variable = "y" }, "y"), 480, 100);
    var b1 = m.Add(g1, "G_1"); var b2 = m.Add(g2, "G_2");
    if (art == "Reihe") {
        Bei(b1.In, 140, 100); Bei(b2.In, 310, 100);
        m.Connect(u, b1.In); m.Connect(b1.Out, b2.In); m.Connect(b2.Out, y);
    } else if (art == "Parallel") {
        var summe = Bei(m.Add("Sum", new { Vorzeichen2 = 1 }, "Summe"), 370, 100);
        Bei(b1.In, 190, 30); Bei(b2.In, 190, 170);
        m.Connect(u, b1.In); m.Connect(u, b2.In); m.Connect(b1.Out, summe.In(0)); m.Connect(b2.Out, summe.In(1)); m.Connect(summe, y);
    } else {
        var summe = Bei(m.Add("Sum", new { Vorzeichen2 = -1 }, "Summe"), 110, 100);
        Bei(b1.In, 230, 100); Bei(b2.In, 230, 210);
        m.Connect(u, summe.In(0)); m.Connect(summe, b1.In); m.Connect(b1.Out, y); m.Connect(b1.Out, b2.In); m.Connect(b2.Out, summe.In(1));
    }
    return m;
}

Interact(() => {
    Tf g1 = Baue(a1, K1, T1), g2 = Baue(a2, K2, T2);
    Tf g = art == "Reihe" ? g1 * g2 : art == "Parallel" ? g1 + g2 : Feedback(g1, g2);
    g = Tf(Poly.Trim(g.Num), Poly.Trim(g.Den));
    double? ende = IsStable(g) ? DcGain(g) : null;
    var m = Schaltung(g1, g2, art);
    Show(m);
    var r = Simulate(m).Out["y"];
    Plot(r.T, r.Y, null, null, "#0082c8");
    if (ende is double e) YLine(e, "Endwert");
    Title("Sprungantwort der ganzen Schaltung"); XLabel("t in s");
    Readout("G(s)", $"{Klammer(Polynom(g.Num))} / {Klammer(Polynom(g.Den))}");
    if (ende is double w) Readout("Endwert nach dem Endwertsatz", w, "", 2);
    else Readout("Endwert nach dem Endwertsatz", "keiner, das Glied ist nicht stabil");
});
