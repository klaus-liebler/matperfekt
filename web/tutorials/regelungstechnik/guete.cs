// Wie gut regelt der Kreis? Überschwingweite, Anregel- und Ausregelzeit nach einem Sprung von Führungs- oder Störgröße.
var art = Choice("Sprung", "Führungsgröße w", "Störgröße z");
var KR = Slider("K_PR", 0.2, 8, 2.5, "", 1);
var TN = Slider("Nachstellzeit T_N", 1, 20, 4, "s", 1);
var tol = Slider("Toleranz ±", 1, 10, 5, "%", 0);
var mitI = Toggle("I-Anteil", true);
var t = Linspace(0, 40, 2001);

Interact(() => {
    TN.Enabled = mitI;
    bool fuehrung = art.Value.StartsWith("F");
    double w = fuehrung ? 1 : 0;
    var x = SimulateLoop(Lag(1, 2, 1, 0.5), new PidController(KR, mitI ? TN : double.PositiveInfinity), t, _ => w, inputDisturbance: _ => 1 - w).X;
    var q = ControlQuality(t, x, w, 0, tol / 100);
    Band(w - tol / 100, w + tol / 100, "#e9f4ea");
    if (q.RiseTime > 0) XLine(q.Start + q.RiseTime, "T_cr");
    if (q.SettlingTime > 0) XLine(q.Start + q.SettlingTime, "T_cs");
    Plot(new[] { 0.0, 40 }, new[] { w, w }, "w", "dash", "#4a5560");
    Plot(t, x, "x", null, "#0082c8");
    Title("Regelgröße x"); XLabel("t in s"); Axis(0, 40, fuehrung ? -0.05 : -0.8, fuehrung ? 2 : 1);
    Readout("Überschwingweite x_m", 100 * q.Overshoot, "%", 0);
    Readout("Anregelzeit T_cr", q.RiseTime, "s", 1);
    if (double.IsNaN(q.SettlingTime)) Readout("Ausregelzeit T_cs", "wird nicht erreicht"); else Readout("Ausregelzeit T_cs", q.SettlingTime, "s", 1);
    Readout("Regeldifferenz am Ende", 100 * q.SteadyError, "%", 1);
});
