// #warning: unsichere Stelle, bitte prüfen. #error: nicht übersetzt, Original steht als Kommentar darunter.
// Kennwerte einer Messreihe mit lokaler Funktion
double[] messung = new double[] { 0.1, 0.4, 0.62, 0.75, 0.85, 0.9, 0.94, 0.96 };
double[] tm = Arange(0, 3.5, 0.5);
var _r1 = kennwerte(tm, messung);
double tau = _r1.Item1;
double kEnd = _r1.Item2;
Fprintf("Endwert %.2f, 63-%%-Zeit %.2f s\\n", kEnd, tau);
string art = "pt1";
if (art == "pt1")
{
    Print("Modell: PT1");
}
else if (art == "pt2" || art == "pt3")
{
    Print("Modell: höhere Ordnung");
}
else
{
    Print("unbekannt");
}

#warning MATLAB-Import, Zeile 16: Parametertypen von kennwerte geschätzt: t double[], y double[]
static (double, double) kennwerte(double[] t, double[] y)
{
    double tau = 0;
    double kEnd = 0;
    kEnd = y[(int)(y.Length) - 1];
    double ziel = 0.632 * kEnd;
    tau = t[(int)(t.Length) - 1];
    double i = 0;
    for (i = 1; i <= y.Length; i++)
    {
        if (y[(int)(i) - 1] >= ziel)
        {
            tau = t[(int)(i) - 1];
            break;
        }
    }
    return (tau, kEnd);
}
