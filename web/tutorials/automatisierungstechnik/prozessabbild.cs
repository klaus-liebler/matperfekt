// SPS-Zyklus mit Prozessabbild: wann eine Signaländerung im Programm und am Ausgang ankommt. Das Programm ist Q := I.
var TZ = Slider("Zykluszeit T_Z", 5, 50, 20, "ms", 0);
var lage = Slider("Signal kommt im ersten Zyklus bei", 1, 99, 30, "%", 0);
var dauer = Slider("Dauer des Signals", 1, 120, 60, "ms", 0);
const double Lesen = 0.15, Schreiben = 0.85; // Anteile des Zyklus

Interact(() => {
    double tz = TZ, t0 = tz * lage / 100, t1 = t0 + dauer;
    int zyklen = (int)Math.Ceiling(t1 / tz) + 2;
    double ende = zyklen * tz;
    bool I(double t) => t >= t0 && t < t1;
    // Wert, den die SPS zu Beginn von Zyklus k liest
    var pae = Enumerable.Range(0, zyklen).Select(k => I(k * tz) ? 1.0 : 0).ToArray();
    void Phasen() {
        for (int k = 0; k < zyklen; k++) {
            XBand(k * tz, (k + Lesen) * tz, "#cfe5f5"); XBand((k + Lesen) * tz, (k + Schreiben) * tz, "#f6f0d8"); XBand((k + Schreiben) * tz, (k + 1) * tz, "#d5efdd");
        }
        Axis(0, ende, -0.2, 1.4);
    }
    Subplot(3, 1, 1);
    Phasen();
    Plot(new[] { 0, t0, t1, ende }, new[] { 0.0, 1, 0, 0 }, null, "stairs", "#0082c8", 2.5);
    Title("Signal an der Klemme (blau: lesen, gelb: rechnen, grün: schreiben)");
    Subplot(3, 1, 2);
    Phasen();
    Plot(Enumerable.Range(0, zyklen + 1).Select(k => (k + (k < zyklen ? Lesen : 0)) * tz).Prepend(0).ToArray(), pae.Prepend(0).Append(pae[^1]).ToArray(), null, "stairs", "#8a4fbf", 2.5);
    Title("Prozessabbild: damit rechnet das Programm");
    Subplot(3, 1, 3);
    Phasen();
    // Der Ausgang steht am Ende der Schreibphase an der Klemme
    Plot(Enumerable.Range(0, zyklen + 1).Select(k => k * tz).ToArray(), pae.Prepend(0).ToArray(), null, "stairs", "#d96a00", 2.5);
    int erster = Array.IndexOf(pae, 1.0);
    if (erster >= 0) { XLine(t0, "Signal", "#0082c8"); XLine((erster + 1) * tz, "Reaktion", "#d96a00"); }
    Title("Ausgang an der Klemme"); XLabel("t in ms");
    if (erster >= 0) Readout("Reaktionszeit", (erster + 1) * tz - t0, "ms", 1); else Readout("Reaktionszeit", "keine, das Signal geht verloren", false);
    Readout("Reaktionszeit in Zykluszeiten", erster >= 0 ? $"{Decimal((erster + 1) * tz / tz - t0 / tz, 2)} T_Z" : "keine");
    Readout("Grenzen", $"{TZ:0} bis {2 * TZ:0} ms");
    Readout("Sicher erkannt ab einer Signaldauer von", TZ, "ms", 0, dauer >= TZ);
});
