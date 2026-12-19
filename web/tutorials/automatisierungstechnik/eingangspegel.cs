// Digitaler 24-V-Eingang nach IEC 61131-2: Spannungsgrenzen, Prellen und Eingangsfilter. Ein Tastendruck von 10 bis 40 ms.
var typ = Choice("Eingang", "Typ 1 (1 ab 15 V)", "Typ 3 (1 ab 11 V)");
var U = Slider("Spannung bei geschlossenem Kontakt", 3, 30, 24, "V", 0);
var filter = Slider("Eingangsfilter", 0, 10, 3, "ms", 1);
var prellen = Toggle("Kontakt prellt", true);
const double Ende = 0.06;

// Kontakt (0/1) als Treppe in ms; beim Schließen und Öffnen springt er mehrmals
var mitPrellen = new[] { 0, 10, 10.6, 11.2, 11.6, 12.2, 40, 40.5, 41 };
var ohnePrellen = new[] { 0.0, 10, 40 };

var m = new Model(Ende, 5e-5);
var kontakt = m.Add("SignalEditor", new { Zeiten = new[] { 0.0, 0.01, 0.04 }, Werte = new[] { 0.0, 24, 0 }, Interpolation = 1 }, "Spannung");
// Im undefinierten Bereich bleibt der letzte Wert stehen: ein Relais mit Hysterese
var pegel = m.Add("Relay", new { Ein_ab = 15, Aus_ab = 5 }, "Pegel");
// Filter: 1 erst nach t_F stabiler 1, 0 erst nach t_F stabiler 0
var ein = m.Add("TON", new { PT = 0.003 }, "stabil_1");
var aus = m.Add("TON", new { PT = 0.003 }, "stabil_0");
var bit = m.Add("RSFlipFlop", new { Vorrang = 0 }, "Eingangsbit");
m.Chain(kontakt, pegel, ein); m.Chain(pegel, m.Add("LogicalOperator", new { Operator = 5 }, "NICHT"), aus);
m.Connect(ein, bit.In(0)); m.Connect(aus, bit.In(1));
foreach (var (n, b) in new[] { ("u", kontakt), ("roh", pegel), ("bit", bit) }) m.Connect(b, m.Add("ToWorkspace", new { Variable = n }));

Interact(() => {
    double grenze = typ.Index == 0 ? 15 : 11;
    var z = prellen ? mitPrellen : ohnePrellen;
    kontakt["Zeiten"] = z.Map(q => q / 1000); kontakt["Werte"] = z.Select((_, i) => i % 2 == 1 ? U.Value : 0).ToArray();
    pegel["Ein_ab"] = grenze; ein["PT"] = filter / 1000; aus["PT"] = filter / 1000;
    var r = Simulate(m).Out;
    var t = r["u"].T.Map(q => 1000 * q); var b = r["bit"].Y;
    int Flanken(double[] y) => Enumerable.Range(1, y.Length - 1).Count(i => y[i] > 0.5 && y[i - 1] < 0.5);
    Subplot(3, 1, new[] { 1, 2 });
    Band(-3, 5, "#dfe9f2"); Band(5, grenze, "#f6e3e1"); Band(grenze, 30, "#e0f1e5");
    Text(48, 2, "sicher 0", "#5f6b76"); Text(48, (5 + grenze) / 2, "undefiniert", "#b3261e"); Text(48, 27, "sicher 1", "#08703a");
    Plot(t, r["u"].Y, "Spannung am Eingang", "stairs", "#0082c8");
    Title("Spannung in V"); Axis(0, 60, -3, 30);
    Subplot(3, 1, 3);
    Plot(t, r["roh"].Y.Map(q => 0.8 * q + 1.2), "ohne Filter", "stairs", "#8b969e");
    Plot(t, b.Map(q => 0.8 * q), "mit Filter: das sieht das Programm", "stairs", "#12946a", 2.5);
    Title("Eingangsbit"); XLabel("t in ms"); Axis(0, 60, -0.2, 2.4);
    int an = Array.FindIndex(b, q => q > 0.5);
    Readout("Spannung", U < 5 ? "sicher 0" : U < grenze ? "undefiniert" : "sicher 1", U >= grenze);
    Readout("Betätigungen ohne Filter", Flanken(r["roh"].Y), "", 0);
    Readout("Betätigungen mit Filter", Flanken(b), "", 0, Flanken(b) == 1);
    if (an >= 0) Readout("Verzögerung", t[an] - 10, "ms", 1); else Readout("Verzögerung", "der Tastendruck wird nicht erkannt");
});
