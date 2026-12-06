// Einstellregeln im Vergleich: zwei Regeln an derselben Strecke (P-T3 mit Totzeit), Führungssprung und Störung.
string Fmt(double v, int n) => v.ToString("F" + n).Replace('.', ',');
string[] Regeln = { "Ziegler-Nichols", "Chien, Hrones, Reswick", "Samal", "T-Summe normal", "T-Summe schnell" };
const double Ende = 160;
var s = Tf("s");
var strecke = 1 / ((8 * s + 1) * (2 * s + 1) * (s + 1));
var ra = Choice("Regel A", Regeln, "Ziegler-Nichols");
var rb = Choice("Regel B", Regeln, "T-Summe normal");
var typ = Choice("Reglertyp", new[] { "P", "PI", "PID" }, "PI");
var tot = Slider("Totzeit der Strecke", 0, 8, 1, "s", 1);
var ziel = Choice("Ziel (CHR, Samal)", "Führung", "Störung");
var ueber = Choice("Verlauf (CHR, Samal)", "aperiodisch", "20 % Überschwingen");
var tangente = InflectionTangent(strecke);
const double Aus = double.PositiveInfinity;

// Die Tabellen der Einstellregeln: K_PR, T_N, T_V für P, PI und PID (K_S = 1)
(double KP, double TN, double TV) Waehle(string art, (double, double, double) p, (double, double, double) pi, (double, double, double) pid) =>
    art == "P" ? p : art == "PI" ? pi : pid;
(double KP, double TN, double TV) ZieglerNichols(string art, double te, double tb) =>
    Waehle(art, (tb / te, Aus, 0), (0.9 * tb / te, 3.33 * te, 0), (1.2 * tb / te, 2 * te, 0.5 * te));
// Spalten: aperiodisch Störung, aperiodisch Führung, 20 % Störung, 20 % Führung
(double KP, double TN, double TV) Chr(string art, double te, double tb, int c) => Waehle(art,
    (new[] { 0.3, 0.3, 0.7, 0.7 }[c] * tb / te, Aus, 0),
    (new[] { 0.6, 0.35, 0.7, 0.6 }[c] * tb / te, new[] { 4 * te, 1.2 * tb, 2.3 * te, tb }[c], 0),
    (new[] { 0.95, 0.6, 1.2, 0.95 }[c] * tb / te, new[] { 2.4 * te, tb, 2 * te, 1.35 * tb }[c], new[] { 0.42, 0.5, 0.42, 0.47 }[c] * te));
(double KP, double TN, double TV) Samal(string art, double te, double tb, int c) => Waehle(art,
    (new[] { 0.11, 0.13, 0.22, 0.25 }[c] * tb / te, Aus, 0),
    (new[] { 0.16, 0.1, 0.37, 0.18 }[c] * tb / te, new[] { 0.51, 0.57, 0.41, 0.46 }[c] * tb, 0),
    (new[] { 0.68, 0.38, 0.7, 0.55 }[c] * tb / te, new[] { 0.6, 0.51, 0.7, 0.65 }[c] * tb, new[] { 0.68, 0.6, 0.81, 0.75 }[c] * tb));
(double KP, double TN, double TV) TSumme(string art, double summe, bool schnell) => (art, schnell) switch
{
    ("P", _) => (1, Aus, 0),
    ("PI", true) => (1, 0.7 * summe, 0),
    ("PID", true) => (2, 0.8 * summe, 0.194 * summe),
    ("PI", false) => (0.5, 0.5 * summe, 0),
    _ => (1, 0.66 * summe, 0.167 * summe),
};
string Beschreibe((double KP, double TN, double TV) r) => $"K_PR = {Fmt(r.KP, 2)}{(double.IsFinite(r.TN) ? $", T_N = {Fmt(r.TN, 1)} s" : "")}{(r.TV > 0 ? $", T_V = {Fmt(r.TV, 1)} s" : "")}";

// Regelkreis aus Blöcken: Sollwertsprung, Störung am Eingang der Strecke nach der Hälfte der Zeit, PIDT1-Regler
var m = new Model(Ende, 0.02);
var w = m.Add("Step", new { Zeit = 0, Endwert = 1 }, "w");
var e = m.Add("Sum", new { Vorzeichen2 = -1 }, "e");
var regler = m.Add("PIDT1", new { Struktur = 1 }, "Regler");
var z = m.Add("Step", new { Zeit = Ende / 2, Endwert = -0.5 }, "z");
var u = m.Add("Sum", new { Vorzeichen2 = 1 });
var totzeit = m.Add("TransportDelay", new { Totzeit = 1 }, "Totzeit");
var g = m.Add(strecke, "Strecke");
m.Connect(w, e.In(0)); m.Connect(e, regler); m.Connect(regler, u.In(0)); m.Connect(z, u.In(1)); m.Chain(u, totzeit, g.In); m.Connect(g.Out, e.In(1));
m.Connect(g.Out, m.Add("ToWorkspace", new { Variable = "x" }));
m.Connect(regler, m.Add("ToWorkspace", new { Variable = "y" }));

Interact(() => {
    double TE = tangente.TE + tot, TB = tangente.TB, summe = 8 + 2 + 1 + tot;
    int spalte = (ueber != "aperiodisch" ? 2 : 0) + (ziel == "Führung" ? 1 : 0);
    ziel.Enabled = ueber.Enabled = new[] { ra.Value, rb.Value }.Any(r => r == Regeln[1] || r == Regeln[2]);
    totzeit["Totzeit"] = tot.Value;
    (TimeSeries X, TimeSeries Y, (double KP, double TN, double TV) R, string Ts) Lauf(string name) {
        var r = name switch {
            "Ziegler-Nichols" => ZieglerNichols(typ, TE, TB),
            "Chien, Hrones, Reswick" => Chr(typ, TE, TB, spalte),
            "Samal" => Samal(typ, TE, TB, spalte),
            "T-Summe normal" => TSumme(typ, summe, false),
            _ => TSumme(typ, summe, true),
        };
        regler["Kp"] = r.KP; regler["Tn"] = double.IsFinite(r.TN) ? r.TN : 1; regler["I_aktiv"] = double.IsFinite(r.TN);
        regler["Tv"] = r.TV; regler["D_aktiv"] = r.TV > 0; regler["T1"] = 0.2 * r.TV;
        var res = Simulate(m).Out;
        // Ausregelzeit des Führungssprungs (bis zur Störung), Toleranz ±5 %
        double ts = StepInfo(res["x"].Y[..4000], res["x"].T[..4000], 1, 0.05).SettlingTime;
        return (res["x"], res["y"], r, double.IsNaN(ts) ? "nicht ausgeregelt" : $"nach {ts:F0} s ausgeregelt");
    }
    var A = Lauf(ra); var B = Lauf(rb);
    Subplot(2, 1, 1);
    YLine(1);
    Plot(A.X.T, A.X.Y, $"A: {ra}", null, "#0082c8");
    Plot(B.X.T, B.X.Y, $"B: {rb}", null, "#d96a00");
    Title("Regelgröße x"); Axis(0, Ende, -0.1, 2);
    Subplot(2, 1, 2);
    Plot(A.Y.T, A.Y.Y, $"A: {ra}", null, "#0082c8");
    Plot(B.Y.T, B.Y.Y, $"B: {rb}", null, "#d96a00");
    Title("Stellgröße y"); XLabel("t in s"); Axis(0, Ende, -1, 8);
    double S = TE / TB;
    string Art((double KP, double TN, double TV) r) => r.TV > 0 ? "PID" : double.IsFinite(r.TN) ? "PI" : "P";
    Readout("Schwierigkeitsgrad T_E/T_B", $"{Fmt(S, 2)}, {(S < 0.1 ? "gut" : S < 0.3 ? "mäßig" : "schwer")}");
    Readout($"Regel A ({Art(A.R)}), {A.Ts}", Beschreibe(A.R));
    Readout($"Regel B ({Art(B.R)}), {B.Ts}", Beschreibe(B.R));
});
