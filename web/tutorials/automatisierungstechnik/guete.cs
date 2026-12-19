// Gütemaße an der Sprungantwort des geschlossenen Kreises: Druckstrecke mit PI-Regler, Sollwertsprung von 0 auf 2 bar.
var KP = Slider("K_P", 5, 150, 60, "%/bar", 0);
var TN = Slider("Nachstellzeit T_N", 2, 25, 5, "s", 1);
var tol = Slider("Toleranz ±", 1, 10, 5, "%", 0);
var mitI = Toggle("I-Anteil", true);
const double Ende = 60, Soll = 2;
var s = Tf("s");

var m = new Model(Ende, 0.02);
var w = m.Add("Step", new { Zeit = 0, Endwert = Soll }, "w");
var e = m.Add("Sum", new { Vorzeichen2 = -1 }, "e");
var regler = m.Add("PID", new { Struktur = 1, Kp = 60, Tn = 5, D_aktiv = 0 }, "Regler");
var strecke = m.Add(0.05 / ((6 * s + 1) * (2 * s + 1) * (s + 1)), "Druckstrecke");
m.Connect(w, e.In(0)); m.Chain(e, regler, strecke.In); m.Connect(strecke.Out, e.In(1));
m.Connect(strecke.Out, m.Add("ToWorkspace", new { Variable = "x" }));

Interact(() => {
    TN.Enabled = mitI;
    regler["Kp"] = KP.Value; regler["Tn"] = TN.Value; regler["I_aktiv"] = mitI.Value;
    var r = Simulate(m).Out["x"];
    double band = Soll * tol / 100;
    bool Drin(double x) => Math.Abs(x - Soll) <= band;
    int an = Array.FindIndex(r.Y, Drin), aus = Array.FindLastIndex(r.Y, x => !Drin(x)) + 1;
    bool ruhig = aus < r.T.Length;
    double gipfel = r.Y.Max(), ueber = Math.Max(0, 100 * (gipfel - Soll) / Soll), rest = Soll - r.Y[^1];
    Band(Soll - band, Soll + band, "#e9f4ea");
    if (an >= 0) XLine(r.T[an], "T_{an}");
    if (ruhig && aus != an) XLine(r.T[aus], "T_{aus}");
    Plot(new[] { 0.0, Ende }, new[] { Soll, Soll }, "Sollwert w", "dash", "#4a5560");
    Plot(r.T, r.Y, "Druck x", null, "#0082c8");
    if (ueber > 0.5) Point(r.T[Array.IndexOf(r.Y, gipfel)], gipfel, "x_m", "#d96a00");
    if (Math.Abs(rest) > 0.02) Plot(new[] { Ende - 2, Ende - 2 }, new[] { r.Y[^1], Soll }, "bleibende Regeldifferenz", null, "#b3261e", 3);
    Title("Druck in bar"); XLabel("t in s"); Axis(0, Ende, 0, Math.Max(3.2, gipfel * 1.05));
    Readout("Überschwingweite x_m", ueber, "%", 0, ueber <= 10);
    if (an >= 0) Readout("Anregelzeit T_an", r.T[an], "s", 1); else Readout("Anregelzeit T_an", "wird nicht erreicht");
    if (ruhig) Readout("Ausregelzeit T_aus", r.T[aus], "s", 1, r.T[aus] <= 15); else Readout("Ausregelzeit T_aus", "wird nicht erreicht", false);
    Readout("Regeldifferenz am Ende", rest, "bar", 2);
});
