// Mit dem Sinus messen: Ein- und Ausgang nach dem Einschwingen, Messpunkte für Amplitude und Phase eintragen.
var s = Tf("s");
var glieder = new Dictionary<string, Tf> {
    ["P-T1"] = 2 / (s + 1), ["P-T2, schwach gedämpft"] = 1 / (s * s + 0.4 * s + 1), ["P-T3"] = 3 / ((s + 1) * (0.5 * s + 1) * (0.2 * s + 1)), ["D-T1"] = s / (0.5 * s + 1) };
var glied = Choice("Glied", glieder.Keys.ToArray());
var w = Slider("Kreisfrequenz ω", 0.05, 100, 1, "1/s", 2, log: true);
var kurve = Toggle("Berechnete Kurve");
var punkte = new List<(double W, double A, double P)>();
// Amplitude und Phase bei q; die Phase auf einem Raster von kleinen Frequenzen her verfolgt (sonst wäre sie nur bis auf 360° bestimmt)
(double W, double A, double P) Wert(double q) { var r = BodeResponse(glieder[glied], Logspace(-3, Math.Log10(q), 200)); return (q, r.MagDb[^1], r.PhaseDeg[^1]); }
Button("Messpunkt eintragen", () => punkte.Add(Wert(w)));
Button("Löschen", () => punkte.Clear());
var ws = Logspace(Math.Log10(0.05), 2, 300);
string vorher = glied;

Interact(() => {
    if (glied != vorher) { vorher = glied; punkte.Clear(); }
    var m = Wert(w);
    double a = Math.Pow(10, m.A / 20), T = 2 * Math.PI / w;
    var t = Linspace(0, 2 * T, 500);
    var r = BodeResponse(glieder[glied], ws);
    Subplot(2, 2, new[] { 1, 3 });
    Plot(t, t.Map(x => Math.Sin(w * x)), "u", null, "#d96a00");
    Plot(t, t.Map(x => a * Math.Sin(w * x + m.P * Math.PI / 180)), "v", null, "#0082c8");
    Title("Nach dem Einschwingen"); XLabel("t in s"); Axis(0, 2 * T, -3.2, 3.2);
    Subplot(2, 2, 2);
    if (kurve) Plot(ws, r.MagDb, null, null, "#9ccbe6");
    foreach (var q in punkte) Point(q.W, q.A, null, "#0082c8");
    Point(m.W, m.A, null, "#d96a00");
    Title("Amplitude in dB"); Labels(xscale: "log"); Axis(0.05, 100, -60, 20);
    Subplot(2, 2, 4);
    if (kurve) Plot(ws, r.PhaseDeg, null, null, "#9ccbe6");
    foreach (var q in punkte) Point(q.W, q.P, null, "#0082c8");
    Point(m.W, m.P, null, "#d96a00");
    Title("Phase in Grad"); XLabel("ω in 1/s"); Labels(xscale: "log"); Axis(0.05, 100, -280, 100);
    Readout("Amplitudenverhältnis", a, "", 3);
    Readout("In Dezibel", m.A, "dB", 1);
    Readout("Phasenverschiebung", m.P, "°", 0);
    Readout("Schwingungsdauer", T, "s", 2);
});
