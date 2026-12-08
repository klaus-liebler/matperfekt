// #warning: unsichere Stelle, bitte prüfen. #error: nicht übersetzt, Original steht als Kommentar darunter.
// Zustandsregler für einen Doppelintegrator
Matrix A = Matrix.FromRows(new double[] { 0, 1 }, new double[] { 0, 0 });
Matrix B = Matrix.Column(0, 1);
double[] C = new double[] { 1, 0 };
double D = 0;
Matrix Co = Ctrb(A, B);
if (Rank(Co) == 2)
{
    Print("steuerbar");
}
double[] p = new double[] { -2, -3 };
Matrix K = Place(A, B, p);
Matrix Ag = A - (B * K);
Ss sys = Ss(Ag, B, ((Matrix)C), ((Matrix)D));
#warning MATLAB-Import, Zeile 14: Matrix mal Vektor: Vektor als Zeile (double[]) bzw. mit Matrix.Column als Spalte; Ausrichtung prüfen
#warning MATLAB-Import, Zeile 14: Matrixergebnis als Zahl verwendet (muss 1×1 sein)
double V = (-1) / Scalar(((((Matrix)C) * Inv(Ag)) * B));
Fprintf("K = [%g %g], V = %g\\n", K[0, 0], K[0, 1], V);
#warning MATLAB-Import, Zeile 16: Rechnen mit ss-Modellen über Übertragungsfunktionen (Zustände gehen verloren)
Step(V * Tf(sys));
