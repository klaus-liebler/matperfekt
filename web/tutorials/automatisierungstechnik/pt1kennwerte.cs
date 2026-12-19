// P-T1 aus der Sprungantwort: Endwert und 63-%-Zeit mit Griffen ablesen. Bandantrieb, Sprung auf 40 Hz.
const double U = 40;
var zufall = new Random();
double K0 = 0.55, T0 = 0.8;
var gK = Handle("Endwert", 4.6, 16, "#12946a"); (gK.YMin, gK.YMax) = (1, 45);
var gT = Handle("T", 2, 10, "#d96a00"); (gT.XMin, gT.XMax) = (0.02, 5);
var rauschen = Toggle("Messrauschen", true);
var modell = Toggle("Mein Modell einblenden", false);
var tangente = Toggle("Tangente am Nullpunkt", false);
Button("Neuer Antrieb", () => {
    K0 = 0.3 + 0.6 * zufall.NextDouble(); T0 = 0.4 + 0.8 * zufall.NextDouble();
    modell.Value = false; tangente.Value = false;
});

var m = new Model(5, 0.01);
var antrieb = m.Add("PT1", new { K = 0.55, T = 0.8 }, "Bandantrieb");
var messung = m.Add("Sum", new { Vorzeichen2 = 1 }, "Messung");
var noise = m.Add("Noise", new { Standardabweichung = 0.2, Abtastzeit = 0.01 }, "Rauschen");
m.Connect(m.Add("Constant", new { Wert = U }, "Frequenz"), antrieb);
m.Connect(antrieb, messung.In(0)); m.Connect(noise, messung.In(1)); m.Connect(messung, m.Add("ToWorkspace", new { Variable = "v" }));

Interact(() => {
    antrieb["K"] = K0; antrieb["T"] = T0; noise["Standardabweichung"] = rauschen ? 0.2 : 0;
    var r = Simulate(m).Out["v"];
    double ende = gK.Y, T = gT.X, K = ende / U;
    gK.X = 4.6; gT.Y = (1 - Math.Exp(-1)) * ende;
    Plot(new[] { 0.0, 5 }, new[] { ende, ende }, null, "dash", "#12946a", 1.3);
    Plot(new[] { 0, 5.0 }, new[] { gT.Y, gT.Y }, null, "dash", "#8b969e", 1.2);
    Plot(new[] { T, T }, new[] { 0, gT.Y }, null, "dash", "#d96a00", 1.2);
    Plot(r.T, r.Y, "Messung", null, "#0082c8");
    if (modell) Plot(r.T, r.T.Map(t => ende * (1 - Math.Exp(-t / T))), "Ihr Modell", null, "#12946a");
    if (tangente) Plot(new[] { 0, T, T }, new[] { 0, ende, 0 }, "Tangente am Nullpunkt", null, "#8a4fbf", 1.5);
    Point(0.1, gT.Y, "63 %", "#5f6b76");
    Draw(gK, "Endwert"); Draw(gT, "T");
    Title("Bandgeschwindigkeit in cm/s nach einem Sprung auf 40 Hz"); XLabel("t in s"); Axis(0, 5, 0, 45);
    Readout("K = Endwert / 40 Hz", K, "(cm/s)/Hz", 2, Math.Abs(K - K0) <= 0.03 * K0);
    Readout("T", T, "s", 2, Math.Abs(T - T0) <= 0.07 * T0);
    Readout("95 % nach 3T", 3 * T, "s", 1);
});
