// Füllstandsstrecke: nichtlineares Modell (Torricelli) und P-T1 um den Arbeitspunkt, Sprung des Zuflusses bei t = 10 s
const double k = 20;
var h0 = Slider("Arbeitspunkt h_0", 2, 12, 9, "cm", 1);
var dq = Slider("Sprung des Zuflusses Δq", -20, 20, 5, "cm³/s", 0);
var A = Slider("Grundfläche A", 50, 200, 100, "cm²", 0);
const double Ende = 250, Sprung = 10;

var m = new Model(Ende, 0.1);
var zu = m.Add("Step", new { Zeit = Sprung, Endwert = 0, Anfangswert = 0 }, "q_zu");
// nichtlinear: h′ = (q_zu − k·√h)/A
var bilanz = m.Add("Sum", new { Vorzeichen2 = -1 }, "Bilanz");
var jeA = m.Add("Gain", new { K = 0.01 }, "durch_A");
var h = m.Add("IntegratorLimited", new { Startwert = 9, Min = 0, Max = 30 }, "h");
var wurzel = m.Add("Sqrt");
var ab = m.Add("Gain", new { K = k }, "k");
m.Connect(zu, bilanz.In(0)); m.Chain(bilanz, jeA, h, wurzel, ab); m.Connect(ab, bilanz.In(1));
m.Connect(h, m.Add("ToWorkspace", new { Variable = "h" }));
// linear: P-T1 mit K und T aus dem Arbeitspunkt, rechnet nur mit Abweichungen
var dzu = m.Add("Step", new { Zeit = Sprung, Endwert = 0 }, "Delta_q");
var pt1 = m.Add("PT1", new { K = 1, T = 1 }, "PT1");
m.Chain(dzu, pt1, m.Add("ToWorkspace", new { Variable = "dh" }));

Interact(() => {
    double q0 = k * Math.Sqrt(h0), K = 2 * Math.Sqrt(h0) / k, T = A * K;
    double q1 = Math.Max(0, q0 + dq), d = q1 - q0;
    zu["Anfangswert"] = q0; zu["Endwert"] = q1; h["Startwert"] = h0.Value; jeA["K"] = 1 / A;
    dzu["Endwert"] = d; pt1["K"] = K; pt1["T"] = T;
    var r = Simulate(m);
    var t = r.Out["h"].T; var echt = r.Out["h"].Y; var linear = r.Out["dh"].Y.Map(x => x + h0);
    YLine(h0, "h_0");
    Plot(t, echt, "Behälter mit Torricelli", null, "#0082c8");
    Plot(t, linear, "P-T1 um den Arbeitspunkt", "dash", "#d96a00");
    if (d != 0) Point(Sprung + T, h0 + K * d * (1 - Math.Exp(-1)), "63 % nach T", "#12946a");
    double lo = Math.Min(echt.Min(), linear.Min()), hi = Math.Max(echt.Max(), linear.Max());
    Title("Füllstand in cm"); XLabel("t in s"); Axis(0, Ende, Math.Min(0, lo), Math.Max(16, hi * 1.05));
    double ende = Math.Pow(q1 / k, 2);
    Readout("K = 2√h_0/k", K, "s/cm²", 2);
    Readout("T = A·K", T, "s", 0);
    Readout("Endwert wirklich", ende, "cm", 1);
    Readout("Endwert nach P-T1", h0 + K * d, "cm", 1);
    Readout("Fehler am Ende", h0 + K * d - ende, "cm", 1, Math.Abs(h0 + K * d - ende) < 0.3);
});
