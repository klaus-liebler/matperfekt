// Signalarten: analog, digital (abgetastet und quantisiert) und binär am Beispiel eines Drucks von 0 bis 10 bar
var bits = Slider("Auflösung", 1, 12, 3, "Bit", 0);
var TA = Slider("Abtastzeit T_A", 0.05, 3, 0.5, "s", 2);
var punkt = Slider("Schaltpunkt des Druckschalters", 1, 9, 6, "bar", 1);

var m = new Model(20, 0.01);
var grund = m.Add("Sine", new { Amplitude = 3.2, Frequenz_Hz = 0.08, Offset = 5 }, "Druck");
var welle = m.Add("Sine", new { Amplitude = 0.9, Frequenz_Hz = 0.37 }, "Pulsation");
var druck = m.Add("Sum", new { Vorzeichen2 = 1 }, "analog");
var halten = m.Add("ZOH", new { Abtastzeit = 0.5 }, "Abtastung");
var stufen = m.Add("Quantizer", new { Intervall = 1 }, "Quantisierung");
var schalter = m.Add("CompareToConstant", new { Operator = 5, Konstante = 6 }, "Druckschalter");
m.Connect(grund, druck.In(0)); m.Connect(welle, druck.In(1)); m.Chain(druck, halten, stufen); m.Connect(druck, schalter);
foreach (var (n, b) in new[] { ("a", druck), ("d", stufen), ("b", schalter) }) m.Connect(b, m.Add("ToWorkspace", new { Variable = n }));

Interact(() => {
    double n = Math.Pow(2, bits), lsb = 10 / (n - 1);
    halten["Abtastzeit"] = TA.Value; stufen["Intervall"] = lsb; schalter["Konstante"] = punkt.Value;
    var r = Simulate(m).Out;
    var t = r["a"].T; var a = r["a"].Y; var d = r["d"].Y; var b = r["b"].Y;
    Subplot(3, 1, new[] { 1, 2 });
    if (bits <= 4) for (int i = 0; i < n; i++) Plot(new[] { 0.0, 20 }, new[] { i * lsb, i * lsb }, null, null, "#e3e8ec", 1);
    YLine(punkt, "Schaltpunkt", "#12946a");
    Plot(t, a, "analog", null, "#0082c8");
    Plot(t, d, "digital", "stairs", "#d96a00");
    Title("Druck in bar"); Axis(0, 20, 0, 10);
    Subplot(3, 1, 3);
    Plot(t, b, null, "stairs", "#12946a", 2.5);
    Title("Druckschalter (binär)"); XLabel("t in s"); Axis(0, 20, -0.2, 1.3);
    Readout("Anzahl der Stufen", n, "", 0);
    Readout("Höhe einer Stufe", lsb < 0.1 ? 1000 * lsb : lsb, lsb < 0.1 ? "mbar" : "bar", lsb < 0.1 ? 1 : 2);
    Readout("Größte Abweichung digital − analog", a.Zip(d, (x, y) => Math.Abs(x - y)).Max(), "bar", 2);
    Readout("Speicherbedarf", bits / TA, "Bit/s", 0);
});
