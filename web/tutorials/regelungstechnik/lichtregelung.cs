// P-Regler im Kennlinienbild: Strecke und Regler als Geraden, der Schnittpunkt ist der Beharrungszustand.
const double KS = 0.5, W = 500;
var KR = Slider("K_PR", 0, 10, 1.5, "W/lux", 1);
var z = Slider("Sonne z", 0, 1500, 0, "W", 0);
var y0 = Slider("Arbeitspunkt y₀", 0, 1500, 1000, "W", 0);

Interact(() => {
    // Strecke x = K_S·(y + z), Regler y = K_PR·(w − x) + y₀: beide gleichzeitig erfüllt im Schnittpunkt
    double x = KS * (KR * W + y0 + z) / (1 + KS * KR), y = KR * (W - x) + y0;
    YLine(W, "Sollwert");
    Plot(new[] { 0.0, 2000 }, new[] { KS * z, KS * (2000 + z) }, "Strecke", null, "#0082c8");
    Plot(new[] { 0.0, 1000 }.Map(q => KR * (W - q) + y0), new[] { 0.0, 1000 }, "Regler", null, "#d96a00");
    Point(y, x, $"{x:F0} lux", "#1d252c");
    Title("Beleuchtungsstärke x in lux"); XLabel("Lampenleistung y in W"); Axis(0, 2000, 0, 1000);
    Readout("Beleuchtungsstärke", x, "lux", 1);
    Readout("Bleibende Regeldifferenz", W - x, "lux", 1, Math.Abs(W - x) < 25);
    Readout("Ohne Regler wären es", KS * (y0 + z), "lux", 0);
    if (y < 0) Readout("Lampenleistung", "negativ, also unmöglich"); else Readout("Lampenleistung", y, "W", 0);
});
