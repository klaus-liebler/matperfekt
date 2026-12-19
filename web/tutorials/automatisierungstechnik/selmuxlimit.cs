// SEL (Hand/Automatik), LIMIT (Stellgröße begrenzen) und MUX (Betriebsart wählt die Nachlaufzeit)
var tAuto = Slider("Umschalten auf Automatik bei t", 0, 100, 35, "s", 0);
var yHand = Slider("Handwert", 0, 100, 30, "%", 0);
var MN = Slider("Untergrenze MN", 0, 40, 20, "%", 0);
var MX = Slider("Obergrenze MX", 50, 100, 80, "%", 0);
var art = Choice("Betriebsart K", "0: Sparen", "1: Normal", "2: Sommer");
const double Ende = 100;

var m = new Model(Ende, 0.1);
var regler = m.Add("Sine", new { Amplitude = 45, Frequenz_Hz = 0.02, Offset = 55 }, "y_regler");
var hand = m.Add("Constant", new { Wert = 30 }, "y_hand"); var auto = m.Add("Step", new { Zeit = 35, Endwert = 1 }, "Auto");
var sel = m.Add("Switch", new { Schwelle = 0.5 }, "SEL"); var limit = m.Add("Saturation", new { Min = 20, Max = 80 }, "LIMIT");
m.Connect(regler, sel.In(0)); m.Connect(auto, sel.In(1)); m.Connect(hand, sel.In(2)); m.Chain(sel, limit);
// MUX: der oberste Eingang K wählt, gezählt ab 0 wie in der Norm
var k = m.Add("Constant", new { Wert = 0 }, "K"); var mux = m.Add("MultiportSwitch", new { Eingaenge = 3, Zaehlung = 1 }, "MUX");
var zeiten = new[] { 10, 30, 60 };
m.Connect(k, mux.In(0));
for (int i = 0; i < 3; i++) m.Connect(m.Add("Constant", new { Wert = zeiten[i] }, "IN" + i), mux.In(i + 1));
// Die Pumpe läuft von 5 s bis 25 s, der Lüfter läuft um PT nach
var pumpe = m.Add("SignalEditor", new { Zeiten = new[] { 0, 5, 25 }, Werte = new[] { 0, 1, 0 }, Interpolation = 1 }, "Pumpe");
var tof = m.Add("TOF", new { PT = 10 }, "TOF");
m.Chain(pumpe, tof);
foreach (var (n, b) in new[] { ("yr", regler), ("sel", sel), ("y", limit), ("pt", mux), ("p", pumpe), ("l", tof), ("g", auto) }) m.Connect(b, m.Add("ToWorkspace", new { Variable = n }));

Interact(() => {
    auto["Zeit"] = tAuto.Value; hand["Wert"] = yHand.Value; limit["Min"] = MN.Value; limit["Max"] = MX.Value;
    k["Wert"] = art.Index;
    double pt = Simulate(m).Out["pt"].Y[^1];
    tof["PT"] = pt; // der MUX liefert die Zeit für den TOF
    var r = Simulate(m).Out;
    var t = r["y"].T; var y = r["y"].Y; var s = r["sel"].Y; var g = r["g"].Y;
    Subplot(3, 1, new[] { 1, 2 });
    Band(MN, MX, "#e9f4ea");
    Plot(t, r["yr"].Y, "Regler", "--", "#8b969e");
    Plot(t, s, "nach SEL", null, "#0082c8");
    Plot(t, y, "nach LIMIT: an das Ventil", null, "#d96a00", 3);
    XLine(tAuto, "Auto = 1", "#4a5560");
    Title("Stellgröße in %"); Axis(0, Ende, 0, 118);
    Subplot(3, 1, 3);
    Plot(t, r["p"].Y.Map(q => 1.2 + 0.8 * q), "Pumpe", "stairs", "#0082c8"); Plot(t, r["l"].Y.Map(q => 0.8 * q), "Lüfter", "stairs", "#12946a", 2.5);
    Title($"Lüfternachlauf mit PT = MUX({art.Index}, 10 s, 30 s, 60 s)"); XLabel("t in s"); Axis(0, Ende, -0.2, 2.8);
    int um = Array.FindIndex(g, q => q > 0.5);
    Readout("Sprung beim Umschalten", um > 0 ? Math.Abs(y[um] - y[um - 1]) : 0, "%", 0);
    Readout("Handwert am Ventil", Math.Clamp(yHand, MN, MX), "%", 0, yHand >= MN && yHand <= MX);
    Readout("PT aus dem MUX", pt, "s", 0);
    Readout("Lüfter steht ab", 25 + pt, "s", 0);
});
