// Regelschwingungen unter der Dusche: Sie sind der Regler, das Wasser braucht eine Laufzeit bis zum Duschkopf.
var mischer = Slider("Mischer, kalt bis heiß", 0, 100, 10, "%", 0);
var laufzeit = Slider("Laufzeit im Rohr", 0, 6, 2.5, "s", 1);
var temperatur = Strip("Wassertemperatur in °C", 40, new[] { "Sollwert", "Istwert" }, new[] { "#4a5560", "#0082c8" }, 10, 60, "", styles: new[] { "dash", "" });
temperatur.Band(37, 39, "#cdebd9");
var hebel = Strip("Mischerhebel in %", 40, new[] { "Mischer" }, new[] { "#d96a00" }, 0, 100);

// Wasserweg als Blöcke: Mischer (10 °C + 0,5 K je %) plus Störung, Laufzeit im Rohr (Totzeit), Duschkopf als
// Verzögerung 1. Ordnung (T = 0,8 s), hier aus Integrator und Rückführung, damit er wie das Rohr bei 15 °C startet
var m = new Model(double.PositiveInfinity, 0.01);
var hahn = m.Add("Constant", new { Wert = 15 }, "Mischer");
var stoer = m.Add("Constant", new { Wert = 0 }, "Spuelung");
var summe = m.Add("Sum", new { Vorzeichen2 = 1 }, "Mischen");
var rohr = m.Add("TransportDelay", new { Totzeit = 2.5, Anfangswert = 15 }, "Rohr");
var diff = m.Add("Sum", new { Vorzeichen2 = -1 }, "Angleichen");
var kopf = m.Add("Integrator", new { Startwert = 15 }, "Duschkopf");
var istwert = m.Add("ToWorkspace", new { Variable = "x" }, "Temperatur");
m.Connect(hahn, summe.In(0)); m.Connect(stoer, summe.In(1)); m.Chain(summe, rohr);
m.Connect(rohr, diff.In(0)); m.Connect(kopf, diff.In(1)); m.Chain(diff, m.Add("Gain", new { K = 1 / 0.8 }, "durch_T"), kopf, istwert);
Show(m);
var sim = Start(m);
double z = 0, gut = 0;
var zufall = new Random();

Button("Jemand spült", () => z = new[] { -9.0, -7, 8 }[zufall.Next(3)]);
Button("Neu beginnen", () => {
    z = 0; gut = 0;
    sim.Restart();
    temperatur.Clear(); hebel.Clear();
});

Live(dt => {
    z *= Math.Exp(-dt / 12);
    hahn["Wert"] = 10 + 0.5 * mischer;
    stoer["Wert"] = z;
    rohr["Totzeit"] = laufzeit.Value;
    sim.Advance(dt);
    double x = sim["x"], t = sim.Time;
    bool drin = x >= 37 && x <= 39;
    if (drin) gut += dt;
    temperatur.Add(t, 38, x);
    hebel.Add(t, mischer);
    Readout("Temperatur", x, "°C", 1, drin);
    Readout("Regeldifferenz", 38 - x, "K", 1);
    Readout("Zeit im grünen Band", 100 * gut / Math.Max(t, dt), "%", 0);
});
