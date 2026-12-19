// Sechs Grundtypen von Regelstrecken an der Sprungantwort erkennen (Sprung auf 1 bei t = 2 s)
var namen = new[] { "P", "P-T1", "P-Tn", "Totzeit", "I", "I-T1" };
var woran = new[] { "folgt dem Sprung sofort", "volle Steigung am Anfang, dann immer langsamer", "waagrechter Anfang und Wendepunkt",
    "erst nichts, dann der ganze Sprung", "gerade Rampe ohne Ende", "Rampe ohne Ende mit weichem Anlauf" };
var antwort = Choice("Ihre Antwort", new[] { "bitte wählen" }.Concat(namen).ToArray());
var alle = Toggle("Alle sechs zum Vergleich zeigen", false);
var zufall = new Random();
int typ = 2, versuche = 0, serie = 0;
double K = 1.2, T = 1.5;
string letzte = "bitte wählen";
bool erledigt = false;

double[] zeit = null;
double[] Antwort(int art, double k, double tt) {
    var m = new Model(30, 0.02);
    var u = m.Add("Step", new { Zeit = 2, Endwert = 1 }, "u");
    var x = m.Add("ToWorkspace", new { Variable = "x" });
    BlockRef g = art switch {
        0 => m.Add("Gain", new { K = k }),
        1 => m.Add("PT1", new { K = k, T = 2 * tt }),
        2 => m.Add("PTn", new { K = k, Eingabe = 1, n = 4, T = tt }),
        3 => m.Add("TransportDelay", new { Totzeit = 3 * tt }),
        _ => m.Add("Integrator", new { Startwert = 0 }),
    };
    if (art == 3) m.Chain(u, g, m.Add("Gain", new { K = k }), x);
    else if (art == 4) m.Chain(u, m.Add("Gain", new { K = k / 15 }), g, x);
    else if (art == 5) m.Chain(u, m.Add("PT1", new { K = k / 15, T = 2 * tt }), g, x);
    else m.Chain(u, g, x);
    var r = Simulate(m).Out["x"];
    zeit = r.T;
    return r.Y;
}
Button("Neue Strecke", () => {
    if (!erledigt) serie = 0;
    int alt = typ;
    while (typ == alt) typ = zufall.Next(6);
    K = 0.6 + 1.2 * zufall.NextDouble(); T = 0.8 + 1.2 * zufall.NextDouble();
    versuche = 0; erledigt = false;
    antwort.Value = letzte = "bitte wählen";
});

Interact(() => {
    if (antwort != letzte) {
        letzte = antwort;
        if (!erledigt && antwort.Index > 0) {
            versuche++;
            if (antwort.Index - 1 == typ) { erledigt = true; serie = versuche == 1 ? serie + 1 : 0; }
        }
    }
    if (alle) {
        for (int i = 0; i < 6; i++) {
            Subplot(2, 3, i + 1);
            var y = Antwort(i, 1, 1.5);
            Plot(zeit, zeit.Map(t => t >= 2 ? 1 : 0), null, "dash", "#8b969e", 1.2);
            Plot(zeit, y, null, null, "#0082c8");
            Title(namen[i]); Axis(0, 30, -0.1, 2.1);
        }
    } else {
        var y = Antwort(typ, K, T);
        Plot(zeit, zeit.Map(t => t >= 2 ? 1 : 0), "Sprung am Eingang", "dash", "#8b969e", 1.5);
        Plot(zeit, y, "Antwort der Strecke", null, "#0082c8", 2.5);
        Title("Welche Strecke ist das?"); XLabel("t in s"); Axis(0, 30, -0.1, Math.Max(2, y.Max() * 1.1));
    }
    bool stimmt = antwort.Index - 1 == typ;
    if (antwort.Index == 0) Readout("Ergebnis", "noch keine Antwort");
    else Readout("Ergebnis", stimmt ? $"richtig: {woran[typ]}" : $"nein, {namen[antwort.Index - 1]} sähe anders aus: {woran[antwort.Index - 1]}", stimmt);
    Readout("Auf Anhieb erkannt", $"{serie} in Folge", serie >= 5 ? true : null);
});
