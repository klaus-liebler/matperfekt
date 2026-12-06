// Wie weit ist es bis zur Instabilität? Bode-Diagramm, Ortskurve und Sprungantwort des Kreises mit P-Regler an einer P-T3-Strecke.
var s = Tf("s");
var strecke = 1 / ((s + 1) * (5 * s + 1) * (10 * s + 1));
var ws = Logspace(-2, 1, 400);
var t = Linspace(0, 80, 2000);
var KR = Slider("K_PR", 0.5, 60, 5, "", 1, log: true);

Interact(() => {
    var offen = KR.Value * strecke;
    var r = BodeResponse(offen, ws);
    var m = Margin(offen);
    Subplot(2, 2, 1);
    YLine(0);
    Plot(ws, r.MagDb, "offener Kreis", null, "#0082c8");
    if (!double.IsNaN(m.Wcg)) Plot(new[] { m.Wcg, m.Wcg }, new[] { 0, -m.GmDb }, null, null, "#d96a00", 4);
    Title("Offener Kreis: Amplitude in dB"); Labels(xscale: "log"); Axis(0.01, 10, -70, 50);
    Subplot(2, 2, 3);
    YLine(-180);
    Plot(ws, r.PhaseDeg, "offener Kreis", null, "#0082c8");
    if (!double.IsNaN(m.Wcp)) Plot(new[] { m.Wcp, m.Wcp }, new[] { -180, m.Pm - 180 }, null, null, "#d96a00", 4);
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

// Margin liefert unendlich, wenn die Kurve die Grenze nie erreicht
void Reserven(MarginResult m) {
    double ar = m.GmDb, pr = m.Pm;
    Readout("Amplitudenreserve", ar, "dB", 1, ar >= 6);
    if (double.IsInfinity(pr)) Readout("Phasenreserve", "immer ausreichend", true); else Readout("Phasenreserve", pr, "°", 0, pr >= 30);
    Readout("Regelkreis", ar <= 0 || pr <= 0 ? "instabil" : pr >= 50 && ar >= 6 ? "gutes Führungsverhalten" : pr >= 30 && ar >= 6 ? "gutes Störverhalten" : "stabil, aber knapp", ar > 0 && pr > 0);
}
