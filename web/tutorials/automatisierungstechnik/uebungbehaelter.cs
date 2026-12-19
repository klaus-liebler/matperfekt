// Übung: Zeitkonstante und Verstärkung eines Behälters aus A, h0 und q0 berechnen und gegen die Messung prüfen
var zufall = new Random();
double A = 80, h0 = 10, q0 = 40;
var T = Slider("Ihre Zeitkonstante T", 1, 150, 15, "s", 0);
var K = Slider("Ihre Verstärkung K", 0.05, 1.5, 0.2, "s/cm²", 2);
var loesung = Toggle("Lösung zeigen", false);
Button("Neue Aufgabe", () => {
    A = 10 * zufall.Next(5, 13); h0 = zufall.Next(6, 15); q0 = 5 * zufall.Next(6, 13);
    loesung.Value = false;
});

// Messung: Behälter mit Torricelli, der Zufluss springt bei t = 0 um 5 %
var m = new Model(300, 0.1);
var zu = m.Add("Constant", new { Wert = 42 }, "q_zu");
var bilanz = m.Add("Sum", new { Vorzeichen2 = -1 }, "Bilanz");
var jeA = m.Add("Gain", new { K = 0.01 }, "durch_A");
var h = m.Add("IntegratorLimited", new { Startwert = 10, Min = 0, Max = 60 }, "h");
var ab = m.Add("Gain", new { K = 1 }, "k");
m.Connect(zu, bilanz.In(0)); m.Chain(bilanz, jeA, h, m.Add("Sqrt"), ab); m.Connect(ab, bilanz.In(1));
m.Connect(h, m.Add("ToWorkspace", new { Variable = "h" }));

Interact(() => {
    double dq = 0.05 * q0, T0 = 2 * A * h0 / q0, K0 = 2 * h0 / q0;
    zu["Wert"] = q0 + dq; jeA["K"] = 1 / A; h["Startwert"] = h0; ab["K"] = q0 / Math.Sqrt(h0);
    m.StopTime = Math.Ceiling(5 * T0);
    var r = Simulate(m).Out["h"];
    double hub = r.Y[^1] - h0;
    Plot(r.T, r.Y, "Messung", null, "#0082c8", 2.5);
    Plot(r.T, r.T.Map(t => h0 + K * dq * (1 - Math.Exp(-t / T))), "Ihr Modell", "dash", "#d96a00");
    YLine(h0 + (1 - Math.Exp(-1)) * hub, "63 %");
    if (loesung) XLine(T0, "T");
    Title($"Füllstand in cm nach einem Sprung des Zuflusses um {Decimal(dq, 2)} cm³/s"); XLabel("t in s");
    Axis(0, m.StopTime, h0 - 0.1 * hub, h0 + 1.6 * hub);
    Readout("Gegeben: A", A, "cm²", 0);
    Readout("Gegeben: h_0", h0, "cm", 0);
    Readout("Gegeben: q_0", q0, "cm³/s", 0);
    Readout("Ihr T", T, "s", 0, Math.Abs(T - T0) <= 0.05 * T0);
    Readout("Ihr K", K, "s/cm²", 2, Math.Abs(K - K0) <= 0.05 * K0);
    if (loesung) Readout("Lösung", $"T = {Decimal(T0, 0)} s, K = {Decimal(K0, 2)} s/cm²");
});
