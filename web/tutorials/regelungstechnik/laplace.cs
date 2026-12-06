// Eine DGL in den Bildbereich transformieren, Schritt für Schritt: allgemein mit Anfangswerten und als LTI-DGL, aus der man
// G(s) abliest. Zur Kontrolle löst ein Modell aus Integrierern die DGL im Zeitbereich (nach der höchsten Ableitung aufgelöst).
string Z(double x, int d = 2) => Math.Round(x, d).ToString("0.##", System.Globalization.CultureInfo.InvariantCulture).Replace('.', ',').Replace('-', '−');
// Polynom aus Koeffizienten (höchste Potenz zuerst) als Text, z. B. "2s² + 3s + 1"
string P(params double[] c)
{
    string[] hoch = { "", "s", "s²", "s³" };
    var teile = new List<string>();
    for (int i = 0; i < c.Length; i++)
    {
        int k = c.Length - 1 - i;
        if (Math.Abs(c[i]) < 1e-9) continue;
        string zahl = k > 0 && Math.Abs(Math.Abs(c[i]) - 1) < 1e-9 ? "" : Z(Math.Abs(c[i]));
        teile.Add((c[i] < 0 ? "− " : teile.Count > 0 ? "+ " : "") + zahl + hoch[k]);
    }
    return teile.Count == 0 ? "0" : string.Join(" ", teile).Replace("+ − ", "− ");
}
// "− x" mit Vorzeichen zusammengefasst: − (−0,5) wird + 0,5
string Minus(double x, string nach = "") => (x < 0 ? "+ " : "− ") + Z(Math.Abs(x)) + nach;
string Klammer(string p) => p.Contains(' ') ? $"({p})" : p;

string[] Teile = { "Allgemeine DGL mit Anfangswerten", "LTI-DGL → Übertragungsfunktion" };
var teil = Choice("Teil", Teile);
var a2 = Slider("a_2", 0.2, 3, 1, "", 1);
var a1 = Slider("a_1", 0, 4, 1.5, "", 1);
var a0 = Slider("a_0", 0.2, 3, 1, "", 1);
var b1 = Slider("b_1", 0, 2, 0.5, "", 1);
var b0 = Slider("b_0", 0, 2, 1, "", 1);
var y0 = Slider("y(0)", -1, 1, 0.5, "", 1);
var yp0 = Slider("ẏ(0)", -1, 1, 0, "", 1);
int schritt = 1;
const int Schritte = 5;
Button("Nächster Schritt", () => schritt = Math.Min(Schritte, schritt + 1));
Button("Alle Schritte", () => schritt = Schritte);
Button("Von vorn", () => schritt = 1);

// Rechenweg als Szene: links die Bezeichnung des Schritts, rechts die Gleichung; Zeile k erscheint ab Schritt k
var zeilen = new List<object>();
for (int k = 1; k <= Schritte; k++)
{
    int y = 36 + (k - 1) * 62;
    zeilen.Add(new { type = "group", visible = $"schritt >= {k}", children = new object[] {
        new { type = "rect", x = 4, y = y - 28, w = 872, h = 56, fill = $"schritt == {k} ? '#fff1e0' : 'white'", stroke = "none" },
        new { type = "text", x = 12, y, w = 150, text = "{n" + k + "}", size = 15, fill = "#5f6b76" },
        new { type = "text", x = 175, y, w = 695, text = "{z" + k + "}", size = 21, fill = "#1d252c" } } });
}
Scene(new { width = 880, height = 36 + Schritte * 62 - 30, background = "white", objects = zeilen }).Show();

// Die DGL als Modell: ÿ = (b0·u + b1·u̇ − a1·ẏ − a0·y)/a2, zweimal integriert; Anfangswerte als Startwerte der Integrierer
var m = new Model(15, 0.005);
BlockRef Bei(BlockRef b, double x, double y) { b.X = x; b.Y = y; return b; }
var sprung = Bei(m.Add("Step", new { Zeit = 0, Endwert = 1 }, "Sprung"), 20, 30);
var sinus = Bei(m.Add("Sine", new { Amplitude = 0, Frequenz_Hz = 1 / (2 * Math.PI) }, "Sinus"), 20, 130);
var u = Bei(m.Add("Sum", new { Vorzeichen2 = 1 }, "u"), 110, 80);
var gb0 = Bei(m.Add("Gain", new { K = 1 }, "b0"), 220, 30);
var ddt = Bei(m.Add("Derivative", new { }, "du/dt"), 200, 140);
var gb1 = Bei(m.Add("Gain", new { K = 0 }, "b1"), 300, 140);
var rechts = Bei(m.Add("Sum", new { Vorzeichen2 = 1 }, "rechte_Seite"), 400, 40);
var minus1 = Bei(m.Add("Sum", new { Vorzeichen2 = -1 }, "minus_a1"), 490, 40);
var minus0 = Bei(m.Add("Sum", new { Vorzeichen2 = -1 }, "minus_a0"), 580, 40);
var durch = Bei(m.Add("Gain", new { K = 1 }, "durch_a2"), 670, 40);
var iyp = Bei(m.Add("Integrator", new { Startwert = 0 }, "y_Punkt"), 770, 40);
var iy = Bei(m.Add("Integrator", new { Startwert = 0 }, "y"), 870, 40);
var aus = Bei(m.Add("ToWorkspace", new { Variable = "y" }, "y_aus"), 970, 40);
var ga1 = Bei(m.Add("Gain", new { K = 1 }, "a1"), 640, 150);
var ga0 = Bei(m.Add("Gain", new { K = 1 }, "a0"), 740, 230);
m.Connect(sprung, u.In(0)); m.Connect(sinus, u.In(1));
m.Connect(u, gb0); m.Connect(u, ddt); m.Connect(ddt, gb1);
m.Connect(gb0, rechts.In(0)); m.Connect(gb1, rechts.In(1));
m.Connect(rechts, minus1.In(0)); m.Connect(ga1, minus1.In(1));
m.Connect(minus1, minus0.In(0)); m.Connect(ga0, minus0.In(1));
m.Connect(minus0, durch); m.Connect(durch, iyp); m.Connect(iyp, iy); m.Connect(iy, aus);
m.Connect(iyp, ga1); m.Connect(iy, ga0);
Show(m);

var s = Tf("s");
Interact(() => {
    bool lti = teil == Teile[1];
    double A2 = a2, A1 = a1, A0 = a0, B0 = b0;
    // Allgemeiner Teil: Eingang ist ein Sprung, rechts nur b0·u (u̇ eines Sprungs wäre ein Dirac-Stoß);
    // LTI-Teil: Anfangswerte null, Eingang u = sin t, damit auch u̇ im Modell glatt ist
    double B1 = lti ? b1 : 0, Y0 = lti ? 0 : y0, YP0 = lti ? 0 : yp0;
    string A = P(a2, a1, a0), B = P(B1, b0);
    Signal("schritt", schritt);
    var n = new string[Schritte];
    var z = new string[Schritte];
    if (!lti)
    {
        n[0] = "DGL im Zeitbereich"; z[0] = $"{Z(a2)}·ÿ(t) + {Z(a1)}·ẏ(t) + {Z(a0)}·y(t) = {Z(b0)}·u(t),   y(0) = {Z(Y0)},  ẏ(0) = {Z(YP0)}";
        n[1] = "Term für Term"; z[1] = $"{Z(a2)}·[s²·Y(s) − s·y(0) − ẏ(0)] + {Z(a1)}·[s·Y(s) − y(0)] + {Z(a0)}·Y(s) = {Z(b0)}·U(s)";
        n[2] = "Anfangswerte einsetzen"; z[2] = $"{Z(a2)}·[s²·Y(s) {Minus(Y0, "·s")} {Minus(YP0)}] + {Z(a1)}·[s·Y(s) {Minus(Y0)}] + {Z(a0)}·Y(s) = {Z(b0)}·U(s)";
        string rest = P(a2 * Y0, a2 * YP0 + a1 * Y0);
        n[3] = "Y(s) sammeln"; z[3] = $"({A})·Y(s) = {Z(b0)}·U(s) + {Klammer(rest)}";
        n[4] = "Nach Y(s) auflösen"; z[4] = $"Y(s) = {Z(b0)}/({A}) · U(s)  +  {Klammer(rest)}/({A}),   U(s) = 1/s";
    }
    else
    {
        n[0] = "LTI-DGL"; z[0] = $"{Z(a2)}·ÿ(t) + {Z(a1)}·ẏ(t) + {Z(a0)}·y(t) = {Z(B1)}·u̇(t) + {Z(b0)}·u(t),   alle Anfangswerte 0";
        n[1] = "Term für Term"; z[1] = $"{Z(a2)}·s²·Y(s) + {Z(a1)}·s·Y(s) + {Z(a0)}·Y(s) = {Z(B1)}·s·U(s) + {Z(b0)}·U(s)";
        n[2] = "Ausklammern"; z[2] = $"({A})·Y(s) = {Klammer(B)}·U(s)";
        n[3] = "G(s) = Y(s)/U(s)"; z[3] = $"G(s) = {Klammer(B)}/({A})";
        n[4] = "Schnell abgelesen"; z[4] = "Koeffizienten links (vor y, ẏ, ÿ) → Nenner,  rechts (vor u, u̇) → Zähler";
    }
    for (int k = 0; k < Schritte; k++) { Signal("n" + (k + 1), n[k]); Signal("z" + (k + 1), z[k]); }

    // Modell im Zeitbereich
    durch["K"] = 1 / a2.Value; ga1["K"] = a1.Value; ga0["K"] = a0.Value; gb0["K"] = b0.Value; gb1["K"] = B1;
    iy["Startwert"] = Y0; iyp["Startwert"] = YP0;
    sprung["Endwert"] = lti ? 0 : 1; sinus["Amplitude"] = lti ? 1 : 0;
    var sim = Simulate(m).Out["y"];
    var t = sim.T;

    // Lösung aus dem Bildbereich, zurücktransformiert
    var G = (B1 * s + B0) / (A2 * s * s + A1 * s + A0);
    Plot(t, sim.Y, "Modell (Integrierer)", null, "#0082c8", 4);
    if (!lti)
    {
        var erzwungen = StepResponse(G, t).Y;
        // Anfangswertanteil: Impulsantwort von rest/A = Sprungantwort von s·rest/A
        var anfang = Y0 == 0 && YP0 == 0 ? t.Map(_ => 0.0) : StepResponse(s * (A2 * Y0 * s + (A2 * YP0 + A1 * Y0)) / (A2 * s * s + A1 * s + A0), t).Y;
        Plot(t, erzwungen, "erzwungener Anteil", "dash", "#12946a", 1.5);
        Plot(t, anfang, "Anfangswertanteil", "dash", "#8a4fbf", 1.5);
        Plot(t, Map(erzwungen, anfang, (p, q) => p + q), "y(t) aus Y(s)", null, "#d96a00", 1.5);
        Title("Sprungantwort mit Anfangswerten");
        Readout("Abweichung Modell / Bildbereich", t.Select((_, i) => Math.Abs(sim.Y[i] - erzwungen[i] - anfang[i])).Max(), "", 4);
    }
    else
    {
        var uSin = t.Map(Math.Sin);
        var y = LsimResponse(G, uSin, t).Y;
        Plot(t, uSin, "u(t) = sin t", "dash", "#5f6b76", 1.3);
        Plot(t, y, "y(t) aus G(s)", null, "#d96a00", 1.5);
        Title("Antwort auf u = sin t, Anfangswerte 0");
        Readout("G(s)", $"{Klammer(B)} / ({A})");
        Readout("K = G(0) = b_0/a_0", b0 / a0, "", 2);
        Readout("Abweichung Modell / G(s)", t.Select((_, i) => Math.Abs(sim.Y[i] - y[i])).Max(), "", 4);
    }
    // Pole: Nullstellen des Nenners, gelten für beide Teile
    double d = a1 * a1 - 4 * a2 * a0;
    Readout("Pole", d >= 0 ? $"{Z((-a1 + Math.Sqrt(d)) / (2 * a2))} und {Z((-a1 - Math.Sqrt(d)) / (2 * a2))}"
        : $"{Z(-a1 / (2 * a2))} ± {Z(Math.Sqrt(-d) / (2 * a2))}j");
    XLabel("t in s"); Axis(0, 15);
});
