// #warning: unsichere Stelle, bitte prüfen. #error: nicht übersetzt, Original steht als Kommentar darunter.
// Sprungantwort eines PT1-Glieds, analytisch und mit tf
double K = 2; // Verstärkung
double T = 0.5; // Zeitkonstante in s
double[] t = Linspace(0, 3, 301);
double[] y = Times(K, Minus(1, Exp(Rdivide(Neg(t), T))));
Tf G = Tf(new double[] { K }, new double[] { T, 1 });
Figure();
#warning MATLAB-Import, Zeile 8: plot: Angaben LineWidth entfallen
Plot(t, y, null, "b-");
Hold(true);
Step(G);
Grid(true);
XLabel("t in s");
YLabel("y");
Title("PT1-Sprungantwort");
Legend("analytisch", "tf");
Fprintf("y(T) = %.4f (63.2 %% von K)\\n", y[50]);
