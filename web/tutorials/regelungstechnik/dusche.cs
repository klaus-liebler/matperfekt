// Regelschwingungen unter der Dusche: Sie sind der Regler, das Wasser braucht eine Laufzeit bis zum Duschkopf.
var mischer = Slider("Mischer, kalt bis heiß", 0, 100, 10, "%", 0);
var laufzeit = Slider("Laufzeit im Rohr", 0, 6, 2.5, "s", 1);
var temperatur = Strip("Wassertemperatur in °C", 40, new[] { "Sollwert", "Istwert" }, new[] { "#4a5560", "#0082c8" }, 10, 60, "", styles: new[] { "dash", "" });
temperatur.Band(37, 39, "#cdebd9");
var hebel = Strip("Mischerhebel in %", 40, new[] { "Mischer" }, new[] { "#d96a00" }, 0, 100);

double t = 0, x = 15, z = 0, gut = 0;
var rohr = new List<(double T, double V)> { (0, 15) };
var zufall = new Random();

Button("Jemand spült", () => z = new[] { -9.0, -7, 8 }[zufall.Next(3)]);
Button("Neu beginnen", () => {
    t = 0; x = 15; z = 0; gut = 0;
    rohr = new() { (0, 15) };
    temperatur.Clear(); hebel.Clear();
});

Live(dt => {
    t += dt;
    z *= Math.Exp(-dt / 12);
    rohr.Add((t, 10 + 0.5 * mischer + z));
    while (rohr.Count > 1 && rohr[1].T <= t - laufzeit) rohr.RemoveAt(0);
    x += (rohr[0].V - x) / 0.8 * dt;
    bool drin = x >= 37 && x <= 39;
    if (drin) gut += dt;
    temperatur.Add(t, 38, x);
    hebel.Add(t, mischer);
    Readout("Temperatur", x, "°C", 1, drin);
    Readout("Regeldifferenz", 38 - x, "K", 1);
    Readout("Zeit im grünen Band", 100 * gut / t, "%", 0);
});
