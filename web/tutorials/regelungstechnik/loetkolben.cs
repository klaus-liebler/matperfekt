// P-Regler am Lötkolben: Je größer K_PR, desto kleiner die bleibende Regeldifferenz, bis die Heizleistung an ihre Grenze kommt.
const double KS = 10, T = 15, W = 300;
var KR = Slider("K_PR", 0.1, 10, 1, "W/K", 1, log: true);
var YH = Slider("Größte Heizleistung Y_H", 40, 600, 600, "W", 0);
var grenze = Toggle("Heizleistung begrenzt", true);

// P-Regler (Verstärkung), Heizung mit Grenze (Begrenzung), Kolben als P-T1
var m = new Model(20, 0.0025);
var w = m.Add("Constant", new { Wert = W }, "w");
var e = m.Add("Sum", new { Vorzeichen2 = -1 }, "e");
var regler = m.Add("Gain", new { K = 1 }, "P-Regler");
var heizung = m.Add("Saturation", new { Min = 0, Max = 600 }, "Heizung");
var kolben = m.Add("PT1", new { K = KS, T = T }, "Kolben");
m.Connect(w, e.In(0)); m.Chain(e, regler, heizung, kolben); m.Connect(kolben, e.In(1));
m.Connect(kolben, m.Add("ToWorkspace", new { Variable = "x" }));
m.Connect(heizung, m.Add("ToWorkspace", new { Variable = "y" }));

Interact(() => {
    YH.Enabled = grenze;
    regler["K"] = KR.Value;
    heizung["Max"] = grenze ? YH.Value : 1e9;
    var r = Simulate(m);
    double k = KS * KR, ende = W * k / (1 + k);
    Subplot(2, 1, 1);
    Plot(new[] { 0.0, 20 }, new[] { W, W }, "w", "dash", "#4a5560");
    Plot(r.Out["x"].T, r.Out["x"].Y, "x", null, "#0082c8");
    Title("Erwärmung x in K"); Axis(0, 20, 0, 330);
    Subplot(2, 1, 2);
    Plot(r.Out["y"].T, r.Out["y"].Y, null, null, "#d96a00");
    Title("Heizleistung y in W"); XLabel("t in s"); Axis(0, 20);
    Readout("Beharrungswert", ende, "K", 1);
    Readout("Bleibende Regeldifferenz", W - ende, "K", 1);
    Readout("T* ohne Grenze", T / (1 + k), "s", 2);
    if (grenze) Readout("Proportionalbereich X_P", YH / KR, "K", 0); else Readout("Proportionalbereich X_P", "ohne Grenze unendlich");
});
