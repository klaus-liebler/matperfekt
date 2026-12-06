// Wann genügt ein statisches Modell? Ventil (schnell) und Raum (langsam) in Reihe, einmal mit, einmal ohne Ventildynamik.
var T1 = Slider("Zeitkonstante Ventil", 0.1, 40, 1, "min", 1, log: true);
var T2 = Slider("Zeitkonstante Raum", 5, 60, 30, "min", 0);

Interact(() => {
    var s = Tf("s");
    var t = Linspace(0, 5 * (T1 + T2), 600);
    var genau = StepResponse(6 / ((T1.Value * s + 1) * (T2.Value * s + 1)), t).Y;
    var einfach = StepResponse(6 / (T2.Value * s + 1), t).Y;
    double fehler = 100 * genau.Select((v, i) => Math.Abs(v - einfach[i])).Max() / 6;
    Fill(t, genau, einfach, "#fbe3cd");
    Plot(t, genau, "Ventil dynamisch", null, "#0082c8");
    Plot(t, einfach, "Ventil statisch", null, "#d96a00");
    Title("Erwärmung des Raums in K"); XLabel("t in min");
    Readout("Verhältnis Ventil zu Raum", T1 / T2, "", 3);
    Readout("Größter Fehler", fehler, "%", 1, fehler < 5);
});
