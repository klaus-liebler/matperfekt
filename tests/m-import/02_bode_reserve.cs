// #warning: unsichere Stelle, bitte prüfen. #error: nicht übersetzt, Original steht als Kommentar darunter.
// Offener Kreis, Bode-Diagramm und Reserven
Tf s = Tf("s");
Tf G0 = (Tf)10 / ((s * ((Tf)1 + (0.5 * s))) * ((Tf)1 + (0.1 * s)));
Figure();
Bode(G0);
Grid(true);
var _r1 = Margin(G0);
double Gm = _r1.Gm;
double Pm = _r1.Pm;
double Wcg = _r1.Wcg;
double Wcp = _r1.Wcp;
Fprintf("Amplitudenreserve %.2f dB, Phasenreserve %.1f Grad\\n", 20 * Log10(Gm), Pm);
MarginPlot(G0);
if (Pm < 30)
{
    Print("Phasenreserve zu klein");
}
else
{
    Print("Phasenreserve ausreichend");
}
