// Rohwert (12 Bit) in bar umrechnen: REAL richtig, INT mit Ganzzahldivision, INT mit 16-Bit-Überlauf
var roh = Slider("Rohwert", 0, 4095, 2000, "", 0);
var min = Slider("Messbereich von", 0, 4, 0, "bar", 0);
var max = Slider("Messbereich bis", 5, 16, 10, "bar", 0);

// Genau so rechnet die SPS: INT hat 16 Bit und läuft über, die Division schneidet ab
double Real(double x) => min + x / 4095.0 * (max - min);
double DivZuerst(double x) { short r = (short)x, d = (short)(max - min); return (short)min.Value + (short)(r / 4095 * d); }
double MalZuerst(double x) { short r = (short)x, d = (short)(max - min); return (short)min.Value + (short)(unchecked((short)(r * d)) / 4095); }

Interact(() => {
    var x = Linspace(0, 4095, 1366).Map(q => Math.Round(q));
    Plot(x, x.Map(Real), "REAL: Rohwert / 4095,0 · Bereich", null, "#12946a", 2.5);
    Plot(x, x.Map(MalZuerst), "INT: Rohwert · Bereich / 4095", "stairs", "#d96a00");
    Plot(x, x.Map(DivZuerst), "INT: Rohwert / 4095 · Bereich", "stairs", "#b3261e");
    double r = Math.Round(roh), p = Real(r), d = DivZuerst(r), w = MalZuerst(r);
    XLine(r, "Rohwert", "#4a5560");
    Point(r, p, null, "#12946a"); Point(r, w, null, "#d96a00"); Point(r, d, null, "#b3261e");
    XLabel("Rohwert"); YLabel("Ergebnis in bar"); Axis(0, 4095, -10, 17); Legend();
    double produkt = r * Math.Round(max - min);
    Readout("Richtig (REAL)", p, "bar", 3);
    Readout("INT, erst teilen", d, "bar", 0, Math.Abs(d - p) < 0.5);
    Readout("INT, erst malnehmen", w, "bar", 0, Math.Abs(w - p) < 1);
    Readout("Zwischenergebnis Rohwert · Bereich", produkt > 32767 ? $"{produkt:0}, Überlauf" : $"{produkt:0}", produkt <= 32767);
    Readout("Eine Stufe des Rohwerts", 1000 * (max - min) / 4095, "mbar", 1);
});
