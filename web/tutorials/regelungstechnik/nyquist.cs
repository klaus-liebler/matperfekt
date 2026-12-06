// Wie weit ist es bis zur Instabilität? Bode-Diagramm, Ortskurve und Sprungantwort des Kreises mit P-Regler an einer P-T3-Strecke.
var strecke = Lag(1, 1, 5, 10);
var ws = Logspace(-2, 1, 400);
var t = Linspace(0, 80, 2000);
var KR = Slider("K_PR", 0.5, 60, 5, "", 1, log: true);

Interact(() => {
    var offen = KR.Value * strecke;
    var r = BodeData(offen, ws);
    var m = StabilityMargins(offen);
    Subplot(2, 2, 1);
    YLine(0);
    Plot(ws, r.MagDb, "offener Kreis", null, "#0082c8");
    if (!double.IsNaN(m.W180)) Plot(new[] { m.W180, m.W180 }, new[] { 0, -m.GainMargin }, null, null, "#d96a00", 4);
    Title("Offener Kreis: Amplitude in dB"); Labels(xscale: "log"); Axis(0.01, 10, -70, 50);
    Subplot(2, 2, 3);
    YLine(-180);
    Plot(ws, r.PhaseDeg, "offener Kreis", null, "#0082c8");
    if (!double.IsNaN(m.WCrossover)) Plot(new[] { m.WCrossover, m.WCrossover }, new[] { -180, m.PhaseMargin - 180 }, null, null, "#d96a00", 4);
    Title("Offener Kreis: Phase in Grad"); XLabel("ω in 1/s"); Labels(xscale: "log"); Axis(0.01, 10, -280, 10);
    Subplot(2, 2, 2);
    XLine(0); YLine(0);
    var betrag = r.MagDb.Map(a => Math.Pow(10, a / 20));
    Plot(betrag.Select((b, i) => b * Math.Cos(r.PhaseDeg[i] * Math.PI / 180)).ToArray(), betrag.Select((b, i) => b * Math.Sin(r.PhaseDeg[i] * Math.PI / 180)).ToArray(), null, null, "#0082c8");
    Point(-1, 0, "−1", "#d96a00");
    Title("Ortskurve des offenen Kreises"); XLabel("Realteil"); Axis(-3, 2, -2.5, 1.5); AxisEqual();
    Subplot(2, 2, 4);
    YLine(1);
    Plot(t, StepResponse(Feedback(offen, 1), t).Y.Map(v => Math.Clamp(v, -1e6, 1e6)), null, null, "#0082c8");
    Title("Geschlossener Kreis: Sprungantwort"); XLabel("t in s"); Axis(0, 80, -0.5, 2.5);
    Reserven(m);
});

void Reserven(Margins m) {
    double ar = double.IsNaN(m.GainMargin) ? double.PositiveInfinity : m.GainMargin, pr = double.IsNaN(m.PhaseMargin) ? double.PositiveInfinity : m.PhaseMargin;
    Readout("Amplitudenreserve", ar, "dB", 1, ar >= 6);
    if (double.IsInfinity(pr)) Readout("Phasenreserve", "immer ausreichend", true); else Readout("Phasenreserve", pr, "°", 0, pr >= 30);
    Readout("Regelkreis", ar <= 0 || pr <= 0 ? "instabil" : pr >= 50 && ar >= 6 ? "gutes Führungsverhalten" : pr >= 30 && ar >= 6 ? "gutes Störverhalten" : "stabil, aber knapp", ar > 0 && pr > 0);
}
