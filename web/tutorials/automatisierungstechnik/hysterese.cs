// Grenzwertüberwachung: einfacher Vergleich gegen Hysterese bei verrauschter Temperatur
var ein = Slider("Einschalten über", 53, 57, 55, "°C", 1);
var aus = Slider("Ausschalten unter", 49, 57, 51, "°C", 1);
var rauschen = Slider("Rauschen (Standardabweichung)", 0, 1.5, 0.5, "K", 2);
const double Ende = 180;

var m = new Model(Ende, 0.2);
var T = m.Add("Sum", new { Vorzeichen2 = 1 }, "T_mess");
var wahr = m.Add("Sine", new { Amplitude = 4.5, Frequenz_Hz = 1 / 90.0, Offset = 53 }, "T_wahr");
var n = m.Add("Noise", new { Standardabweichung = 0.5, Abtastzeit = 0.2, Startwert_Zufall = 3 }, "Rauschen");
var v = m.Add("CompareToConstant", new { Operator = 4, Konstante = 55 }, "Vergleich");
var hy = m.Add("Relay", new { Ein_ab = 55, Aus_ab = 51 }, "Hysterese");
m.Connect(wahr, T.In(0)); m.Connect(n, T.In(1)); m.Connect(T, v); m.Connect(T, hy);
foreach (var (name, b) in new[] { ("T", T), ("v", v), ("h", hy) }) m.Connect(b, m.Add("ToWorkspace", new { Variable = name }));
int Schaltspiele(double[] y) => Enumerable.Range(1, y.Length - 1).Count(i => y[i] > 0.5 && y[i - 1] < 0.5);
string Lebensdauer(int k) { double tage = k == 0 ? 0 : 1e6 / k * Ende / 86400; return k == 0 ? "schaltet nicht" : tage < 700 ? $"{tage:0} Tage" : $"{Decimal(tage / 365, 1)} Jahre"; }

Interact(() => {
    double unten = Math.Min(aus, ein);
    n["Standardabweichung"] = rauschen.Value; v["Konstante"] = ein.Value; hy["Ein_ab"] = ein.Value; hy["Aus_ab"] = unten;
    var r = Simulate(m).Out;
    var t = r["T"].T;
    Subplot(4, 1, new[] { 1, 2 });
    Band(unten, ein, "#e9f4ea");
    Plot(t, r["T"].Y, null, null, "#0082c8");
    YLine(ein, "ein", "#b3261e"); YLine(unten, "aus", "#12946a");
    Title("Gemessene Temperatur in °C"); Axis(0, Ende, 45, 62);
    Subplot(4, 1, 3);
    Plot(t, r["v"].Y, null, "stairs", "#b3261e"); Title($"Kühlung bei einfachem Vergleich T > {Decimal(ein, 1)}"); Axis(0, Ende, -0.2, 1.3);
    Subplot(4, 1, 4);
    Plot(t, r["h"].Y, null, "stairs", "#12946a", 2.5); Title("Kühlung mit Hysterese"); XLabel("t in s"); Axis(0, Ende, -0.2, 1.3);
    int a = Schaltspiele(r["v"].Y), b = Schaltspiele(r["h"].Y);
    Readout("Schaltspiele mit Vergleich", a, "", 0, a <= 2);
    Readout("Schaltspiele mit Hysterese", b, "", 0, b <= 2);
    Readout("Schütz hält mit Vergleich", Lebensdauer(a));
    Readout("Schütz hält mit Hysterese", Lebensdauer(b));
    Readout("Breite der Hysterese", ein - unten, "K", 1, ein - unten > 6 * rauschen);
});
