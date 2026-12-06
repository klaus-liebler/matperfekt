// Das Thermostatventil: ein P-Regler ohne Hilfsenergie. Wo sich Heizleistung und Wärmebedarf schneiden, stellt sich der Raum ein.
double Heizkoerper(double v, double a = 0.2) => v / (a + (1 - a) * v);
const double Verlust = 1000.0 / 30; // W/K: 1000 W halten den Raum bei −10 °C außen auf 20 °C
var soll = Slider("Solltemperatur", 16, 26, 20, "°C", 1);
var ad = Slider("Auslegungsregeldifferenz", 0.3, 3, 1, "K", 1);
var aussen = Slider("Außentemperatur", -15, 20, -10, "°C", 0);
var gaeste = Slider("Wärme durch Personen und Sonne", 0, 1500, 0, "W", 0);
var T = Linspace(14, 30, 400);

Interact(() => {
    double Hub(double t) => Math.Clamp(0.22 * (soll + ad - t), 0, 2);
    double Heizung(double t) => 1000 * Heizkoerper(Hub(t) / (0.22 * ad));
    double Bedarf(double t) => Verlust * (t - aussen) - gaeste;
    double lo = -20, hi = 80;
    for (int i = 0; i < 50; i++) { double m = (lo + hi) / 2; if (Heizung(m) > Bedarf(m)) lo = m; else hi = m; }
    XLine(soll, "Sollwert");
    Plot(T, T.Map(Bedarf), "Wärmebedarf des Raums", null, "#0082c8");
    Plot(T, T.Map(Heizung), "Heizkörper mit Thermostat", null, "#d96a00");
    Point(lo, Heizung(lo), $"{lo:F1} °C".Replace('.', ','), "#1d252c");
    Title("Heizleistung in W"); XLabel("Raumtemperatur in °C"); Axis(14, 30, -50, 1500);
    Readout("Raumtemperatur", lo, "°C", 1);
    Readout("Abweichung vom Sollwert", lo - soll, "K", 1);
    Readout("Ventilhub", $"{Hub(lo):F2} mm von 2 mm".Replace('.', ','));
    Readout("Heizleistung", Heizung(lo), "W", 0);
});
