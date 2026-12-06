// Mit und ohne Ausgleich: Raumtemperatur (P-T1) findet einen Beharrungswert, die Badewanne (I-Glied) nicht.
var u = Slider("Ventilöffnung", 0, 100, 40, "%", 0);
var dauer = Slider("Beobachtung", 10, 180, 60, "min", 0);
var zu = Toggle("Ventil nach 20 min schließen");
var rand = Toggle("Wanne läuft bei 45 cm über", true);

Interact(() => {
    var t = Linspace(0, dauer, 600);
    var ein = t.Map(s => zu && s > 20 ? 0 : u);
    var raum = LsimResponse(Tf(new[] { 0.16 }, new[] { 15.0, 1 }), ein, t, "foh").Y.Map(v => 15 + v);
    var wanne = LsimResponse(Tf(new[] { 0.02 }, new[] { 1.0, 0 }), ein, t, "foh").Y.Map(v => rand ? Math.Min(v, 45) : v);
    double ende = 15 + 0.16 * ein[^1];
    Subplot(1, 2, 1);
    Plot(t, raum, "Raum", null, "#0082c8");
    YLine(ende, "Beharrungswert");
    Title("Raumtemperatur in °C"); XLabel("t in min"); Axis(double.NaN, double.NaN, 14, 33);
    Subplot(1, 2, 2);
    Plot(t, wanne, "Wanne", null, "#0082c8");
    if (rand) YLine(45, "Überlauf");
    Title("Wasserstand in cm"); XLabel("t in min"); Axis(double.NaN, double.NaN, 0, Math.Max(50, wanne[^1] * 1.05));
    Readout("Beharrungswert im Raum", ende, "°C", 1);
    Readout("Wasserstand am Ende", wanne[^1], "cm", 1);
});
