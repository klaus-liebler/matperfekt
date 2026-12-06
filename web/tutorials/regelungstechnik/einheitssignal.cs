// Größe und Einheitssignal: Ein Signal von 4 bis 20 mA (0 bis 10 V, 0,2 bis 1 bar) steht für einen Messbereich.
var arten = new Dictionary<string, (double Lo, double Hi, string Einheit)> {
    ["4 bis 20 mA"] = (4, 20, "mA"), ["0 bis 10 V"] = (0, 10, "V"), ["0,2 bis 1 bar"] = (0.2, 1, "bar") };
var art = Choice("Signal", arten.Keys.ToArray());
var s = Slider("Signalwert", 4, 20, 8, "mA");
var lo = Slider("Messbereich von", -50, 100, -20, "°C", 0);
var hi = Slider("Messbereich bis", -40, 300, 80, "°C", 0);
string vorher = art;

Interact(() => {
    var (a0, a1, einheit) = arten[art];
    if (art != vorher) { vorher = art; s.SetRange(a0, a1, einheit); }
    double oben = Math.Max(hi, lo + 1);
    double anteil = (s - a0) / (a1 - a0);
    double wert = lo + anteil * (oben - lo);
    Plot(new[] { a0, a1 }, new[] { lo.Value, oben }, null, null, "#0082c8");
    Plot(new[] { s.Value, s.Value, a0 }, new[] { lo.Value, wert, wert }, null, "dash", "#5f6b76", 1.3);
    Point(s, wert, $"{wert:F1} °C".Replace('.', ','), "#d96a00");
    Title("Temperatur in °C"); XLabel($"Signal in {einheit}");
    Axis(a0, a1);
    Readout("Signal", s, einheit, 2);
    Readout("Anteil der Spanne", 100 * anteil, "%", 2);
    Readout("Temperatur", wert, "°C", 2);
});
