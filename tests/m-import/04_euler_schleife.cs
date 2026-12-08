// #warning: unsichere Stelle, bitte prüfen. #error: nicht übersetzt, Original steht als Kommentar darunter.
// Explizites Euler-Verfahren für dx/dt = -a x + u
double a = 2;
double u = 1;
double h = 0.01;
double tEnd = 3;
double N = Math.Round(tEnd / h, MidpointRounding.AwayFromZero);
double[] x = Zeros((int)(N + 1));
double[] t = Times(Arange(0, N), h);
double k = 0;
for (k = 1; k <= N; k++)
{
    SetAt(ref x, (int)(k), x[(int)(k) - 1] + (h * (((-a) * x[(int)(k) - 1]) + u)));
}
double xEnd = x[(int)(x.Length) - 1];
Fprintf("x(%g) = %.5f, exakt %.5f\\n", tEnd, xEnd, (1 - Exp((-a) * tEnd)) / a);
#warning MATLAB-Import, Zeile 11: plot mit mehreren Kurven: als einzelne Aufrufe mit Hold
Plot(t, x); Hold(true); Plot(t, Rdivide(Minus(1, Exp(Times((-a), t))), a), null, "--"); Hold(false);
Legend("Euler", "exakt");
