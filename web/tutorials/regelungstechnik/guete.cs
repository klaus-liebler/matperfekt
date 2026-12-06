// Wie gut regelt der Kreis? Überschwingweite, Anregel- und Ausregelzeit nach einem Sprung von Führungs- oder Störgröße.
var art = Choice("Sprung", "Führungsgröße w", "Störgröße z");
var KR = Slider("K_PR", 0.2, 8, 2.5, "", 1);
var TN = Slider("Nachstellzeit T_N", 1, 20, 4, "s", 1);
var tol = Slider("Toleranz ±", 1, 10, 5, "%", 0);
var mitI = Toggle("I-Anteil", true);
var s = Tf("s");

// Regelkreis aus Blöcken: Sprung auf w oder auf z (am Eingang der Strecke), PI-Regler, Strecke P-T3
var m = new Model(40, 0.02);
var w = m.Add("Step", new { Zeit = 0, Endwert = 1 }, "w");
var e = m.Add("Sum", new { Vorzeichen2 = -1 }, "e");
var regler = m.Add("PID", new { Struktur = 1, Kp = 2.5, Tn = 4, D_aktiv = 0 }, "Regler");
var z = m.Add("Step", new { Zeit = 0, Endwert = 0 }, "z");
var y = m.Add("Sum", new { Vorzeichen2 = 1 }, "y");
var strecke = m.Add(1 / ((2 * s + 1) * (s + 1) * (0.5 * s + 1)), "Strecke");
var x = m.Add("ToWorkspace", new { Variable = "x" });
m.Connect(w, e.In(0)); m.Connect(e, regler); m.Connect(regler, y.In(0)); m.Connect(z, y.In(1));
m.Connect(y, strecke.In); m.Connect(strecke.Out, x); m.Connect(strecke.Out, e.In(1));

// Kennwerte nach DIN IEC 60050-351: Nach einer Störung beginnt die Zeit, wenn x das Toleranzband verlässt.
(double Ueber, double Tcr, double Tcs, double Bleibt, double Start) Guete(double[] t, double[] v, double soll, double band)
{
    int n = t.Length;
    bool Drin(int i) => Math.Abs(v[i] - soll) <= band;
    bool fuehrung = Math.Abs(v[0] - soll) > band;
    int i0 = 0;
    if (!fuehrung) while (i0 < n && Drin(i0)) i0++;
    double ueber = 0;
    for (int i = 0; i < n; i++) ueber = Math.Max(ueber, fuehrung ? (v[i] - soll) * Math.Sign(soll - v[0]) : Math.Abs(v[i] - soll));
    if (i0 == n) return (ueber, 0, 0, soll - v[^1], t[0]);
    int an = i0; while (an < n && !Drin(an)) an++;
    int aus = n - 1; while (aus >= 0 && Drin(aus)) aus--;
    return (ueber, an < n ? t[an] - t[i0] : double.NaN, aus < n - 1 ? t[aus + 1] - t[i0] : double.NaN, soll - v[^1], t[i0]);
}

Interact(() => {
    TN.Enabled = mitI;
    bool fuehrung = art.Value.StartsWith("F");
    double soll = fuehrung ? 1 : 0;
    w["Endwert"] = soll; z["Endwert"] = 1 - soll;
    regler["Kp"] = KR.Value; regler["Tn"] = TN.Value; regler["I_aktiv"] = mitI.Value;
    var r = Simulate(m).Out["x"];
    var q = Guete(r.T, r.Y, soll, tol / 100);
    Band(soll - tol / 100, soll + tol / 100, "#e9f4ea");
    if (q.Tcr > 0) XLine(q.Start + q.Tcr, "T_cr");
    if (q.Tcs > 0) XLine(q.Start + q.Tcs, "T_cs");
    Plot(new[] { 0.0, 40 }, new[] { soll, soll }, "w", "dash", "#4a5560");
    Plot(r.T, r.Y, "x", null, "#0082c8");
    Title("Regelgröße x"); XLabel("t in s"); Axis(0, 40, fuehrung ? -0.05 : -0.8, fuehrung ? 2 : 1);
    Readout("Überschwingweite x_m", 100 * q.Ueber, "%", 0);
    Readout("Anregelzeit T_cr", q.Tcr, "s", 1);
    if (double.IsNaN(q.Tcs)) Readout("Ausregelzeit T_cs", "wird nicht erreicht"); else Readout("Ausregelzeit T_cs", q.Tcs, "s", 1);
    Readout("Regeldifferenz am Ende", 100 * q.Bleibt, "%", 1);
});
