// Glieder zusammenschalten: Reihe, Parallel und Kreis aus zwei Gliedern; Übertragungsfunktion und Endwert.
using static MatPerfekt.Scripting.Sketch;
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

// Skizze: drei Varianten, die passende ist sichtbar (Signal "art")
Scene(new {
    width = 520, height = 170, background = "white",
    objects = new object[] {
        When("art == 'Reihe'", Arrow(40, 85, 130, 85), Arrow(220, 85, 300, 85), Arrow(390, 85, 480, 85), Block(130, 62, "G_1: {a1}"), Block(300, 62, "G_2: {a2}")),
        When("art == 'Parallel'", Arrow(40, 85, 120, 85, 120, 40, 215, 40), Arrow(120, 85, 120, 130, 215, 130), Arrow(305, 40, 390, 40, 390, 74), Arrow(305, 130, 390, 130, 390, 96),
            Arrow(401, 85, 480, 85), Block(215, 17, "G_1: {a1}"), Block(215, 107, "G_2: {a2}"), Junction(390, 85)),
        When("art == 'Kreis'", Arrow(40, 40, 109, 40), Arrow(131, 40, 215, 40), Arrow(305, 40, 480, 40), Arrow(400, 40, 400, 130, 305, 130), Arrow(215, 130, 120, 130, 120, 51),
            Block(215, 17, "G_1: {a1}"), Block(215, 107, "G_2: {a2}"), Junction(120, 40, true)),
    } }).Show(0.6);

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
    return a == "P" ? Tf(new[] { K }, new[] { 1.0 }) : a == "I" ? Tf(new[] { K }, new[] { 1.0, 0 }) : Lag(K, T);
}
var t = Linspace(0, 20, 1200);

Interact(() => {
    Tf g1 = Baue(a1, K1, T1), g2 = Baue(a2, K2, T2);
    Tf g = art == "Reihe" ? g1 * g2 : art == "Parallel" ? g1 + g2 : Feedback(g1, g2);
    g = Tf(Poly.Trim(g.Num), Poly.Trim(g.Den));
    double? ende = IsStable(g) ? DcGain(g) : null;
    Plot(t, StepResponse(g, t).Y, null, null, "#0082c8");
    if (ende is double e) YLine(e, "Endwert");
    Title("Sprungantwort der ganzen Schaltung"); XLabel("t in s");
    Readout("G(s)", $"{Klammer(Polynom(g.Num))} / {Klammer(Polynom(g.Den))}");
    if (ende is double w) Readout("Endwert nach dem Endwertsatz", w, "", 2);
    else Readout("Endwert nach dem Endwertsatz", "keiner, das Glied ist nicht stabil");
    Signal("art", art); Signal("a1", a1); Signal("a2", a2);
});
