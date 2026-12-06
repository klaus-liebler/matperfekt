// P-Regler am Lötkolben: Je größer K_PR, desto kleiner die bleibende Regeldifferenz, bis die Heizleistung an ihre Grenze kommt.
const double KS = 10, T = 15, W = 300;
var KR = Slider("K_PR", 0.1, 10, 1, "W/K", 1, log: true);
var YH = Slider("Größte Heizleistung Y_H", 40, 600, 600, "W", 0);
var grenze = Toggle("Heizleistung begrenzt", true);
var t = Linspace(0, 20, 8001);

Interact(() => {
    YH.Enabled = grenze;
    var r = SimulateLoop(Lag(KS, T), new PidController(KR, min: 0, max: grenze ? YH : double.PositiveInfinity), t, W);
    double k = KS * KR, ende = W * k / (1 + k);
    Subplot(2, 1, 1);
    Plot(new[] { 0.0, 20 }, new[] { W, W }, "w", "dash", "#4a5560");
    Plot(t, r.X, "x", null, "#0082c8");
    Title("Erwärmung x in K"); Axis(0, 20, 0, 330);
    Subplot(2, 1, 2);
    Plot(t, r.Y, null, null, "#d96a00");
    Title("Heizleistung y in W"); XLabel("t in s"); Axis(0, 20);
    Readout("Beharrungswert", ende, "K", 1);
    Readout("Bleibende Regeldifferenz", W - ende, "K", 1);
    Readout("T* ohne Grenze", T / (1 + k), "s", 2);
    if (grenze) Readout("Proportionalbereich X_P", YH / KR, "K", 0); else Readout("Proportionalbereich X_P", "ohne Grenze unendlich");
});
