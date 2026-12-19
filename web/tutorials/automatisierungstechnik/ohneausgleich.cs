// Strecken mit und ohne Ausgleich: freier Abfluss gegen Pumpe mit festem Förderstrom, Puls auf den Zufluss
const double k = 20, H0 = 9, Hoch = 20, Ende = 200, Ab = 10;
var dq = Slider("Zusätzlicher Zufluss Δq", -20, 20, 8, "cm³/s", 0);
var dauer = Slider("Dauer des Pulses", 5, 190, 190, "s", 0);
var A = Slider("Grundfläche A", 50, 200, 100, "cm²", 0);

var m = new Model(Ende, 0.1);
var zu = m.Add("SignalEditor", new { Zeiten = new[] { 0.0, 10, 200 }, Werte = new[] { 0.0, 8, 0 }, Interpolation = 1 }, "Delta_q");
var q0 = m.Add("Constant", new { Wert = k * Math.Sqrt(H0) }, "q_0");
var jeA = new BlockRef[2]; var h = new BlockRef[2];
for (int i = 0; i < 2; i++) {
    var summe = m.Add("Sum", new { Vorzeichen2 = -1, Vorzeichen3 = 1 }, "Bilanz_" + (i + 1));
    jeA[i] = m.Add("Gain", new { K = 0.01 }, "durch_A_" + (i + 1));
    h[i] = m.Add("IntegratorLimited", new { Startwert = H0, Min = 0, Max = Hoch }, "h_" + (i + 1));
    m.Connect(q0, summe.In(0)); m.Connect(zu, summe.In(2)); m.Chain(summe, jeA[i], h[i], m.Add("ToWorkspace", new { Variable = "h" + (i + 1) }));
    if (i == 0) { var ab = m.Add("Gain", new { K = k }, "k"); m.Chain(h[i], m.Add("Sqrt"), ab); m.Connect(ab, summe.In(1)); }   // Torricelli
    else m.Connect(q0, summe.In(1));                                                                                           // Pumpe: fest
}

Interact(() => {
    double bis = Math.Min(Ende, Ab + dauer);
    zu["Zeiten"] = new[] { 0.0, Ab, bis >= Ende ? Ende + 1 : bis }; zu["Werte"] = new[] { 0, dq.Value, bis >= Ende ? dq.Value : 0 };
    foreach (var b in jeA) b["K"] = 1 / A;
    var r = Simulate(m);
    var t = r.Out["h1"].T; var h1 = r.Out["h1"].Y; var h2 = r.Out["h2"].Y;
    Subplot(3, 1, 1);
    Plot(t, t.Map(x => x >= Ab && x < bis ? dq.Value : 0), null, "stairs", "#d96a00");
    Title("Zusätzlicher Zufluss in cm³/s"); Axis(0, Ende, -22, 22);
    Subplot(3, 1, new[] { 2, 3 });
    YLine(Hoch, "Überlauf");
    Plot(t, h1, "freier Abfluss: mit Ausgleich", null, "#0082c8", 2.5);
    Plot(t, h2, "Pumpe: ohne Ausgleich", null, "#c23b3b", 2.5);
    Title("Füllstand in cm"); XLabel("t in s"); Axis(0, Ende, 0, 21);
    int voll = Array.FindIndex(h2, x => x >= Hoch - 1e-6), leer = Array.FindIndex(h2, x => x <= 1e-6);
    Readout("K_I = 1/A", 1 / A, "1/cm²", 4);
    Readout("Steigung ohne Ausgleich", dq / A, "cm/s", 3);
    Readout("Ende mit Ausgleich", h1[^1], "cm", 1);
    if (voll >= 0) Readout("Ende ohne Ausgleich", $"läuft über nach {Decimal(t[voll] - Ab, 0)} s", false);
    else if (leer >= 0) Readout("Ende ohne Ausgleich", $"leer nach {Decimal(t[leer] - Ab, 0)} s", false);
    else Readout("Ende ohne Ausgleich", h2[^1], "cm", 1);
});
