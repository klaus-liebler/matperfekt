// Lead und Lag: Ein Korrekturglied (1 + T_D s)/(1 + T_1 s) hebt oder senkt die Phase; Reserven und Sprungantwort im Vergleich zum P-Regler.
var strecke = Lag(1, 1, 5, 10);
var ws = Logspace(-2, 1, 400);
var t = Linspace(0, 80, 2000);
var KR = Slider("K_PR", 0.5, 60, 8, "", 1, log: true);
var TD = Slider("T_D", 0.1, 100, 5, "s", 1, log: true);
var T1 = Slider("T_1", 0.1, 100, 5, "s", 1, log: true);

Interact(() => {
    var nurP = KR.Value * strecke;
    var offen = TD.Value == T1.Value ? nurP : Tf(new[] { TD.Value, 1 }, new[] { T1.Value, 1 }) * nurP;
    var r = BodeData(offen, ws);
    var v = BodeData(nurP, ws);
    var m = StabilityMargins(offen);
    Subplot(2, 2, 1);
    YLine(0);
    Plot(ws, v.MagDb, "nur P-Regler", null, "#9ccbe6");
    Plot(ws, r.MagDb, "offener Kreis", null, "#0082c8");
    if (!double.IsNaN(m.W180)) Plot(new[] { m.W180, m.W180 }, new[] { 0, -m.GainMargin }, null, null, "#d96a00", 4);
    Title("Offener Kreis: Amplitude in dB"); Labels(xscale: "log"); Axis(0.01, 10, -70, 50);
    Subplot(2, 2, 3);
    YLine(-180);
    Plot(ws, v.PhaseDeg, "nur P-Regler", null, "#9ccbe6");
    Plot(ws, r.PhaseDeg, "offener Kreis", null, "#0082c8");
    if (!double.IsNaN(m.WCrossover)) Plot(new[] { m.WCrossover, m.WCrossover }, new[] { -180, m.PhaseMargin - 180 }, null, null, "#d96a00", 4);
    Title("Offener Kreis: Phase in Grad"); XLabel("ω in 1/s"); Labels(xscale: "log"); Axis(0.01, 10, -280, 10);
    Subplot(2, 2, new[] { 2, 4 });
    YLine(1);
    Plot(t, StepResponse(Feedback(nurP, 1), t).Y.Map(q => Math.Clamp(q, -1e6, 1e6)), "nur P-Regler", null, "#9ccbe6");
    Plot(t, StepResponse(Feedback(offen, 1), t).Y.Map(q => Math.Clamp(q, -1e6, 1e6)), "mit Glied", null, "#0082c8");
    Title("Geschlossener Kreis: Sprungantwort"); XLabel("t in s"); Axis(0, 80, -0.5, 2.5);
    Reserven(m);
});

void Reserven(Margins m) {
    double ar = double.IsNaN(m.GainMargin) ? double.PositiveInfinity : m.GainMargin, pr = double.IsNaN(m.PhaseMargin) ? double.PositiveInfinity : m.PhaseMargin;
    Readout("Amplitudenreserve", ar, "dB", 1, ar >= 6);
    if (double.IsInfinity(pr)) Readout("Phasenreserve", "immer ausreichend", true); else Readout("Phasenreserve", pr, "°", 0, pr >= 30);
    Readout("Regelkreis", ar <= 0 || pr <= 0 ? "instabil" : pr >= 50 && ar >= 6 ? "gutes Führungsverhalten" : pr >= 30 && ar >= 6 ? "gutes Störverhalten" : "stabil, aber knapp", ar > 0 && pr > 0);
}
